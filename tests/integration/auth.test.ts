import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { compare } from 'bcryptjs';
import request from 'supertest';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { createAuth } from '../../src/composition.js';
import { parseConfig } from '../../src/config.js';
import { extendRefresh } from '../../src/modules/auth/refresh-token.repository.js';
import { digest, issueAccess, verifyAccess } from '../../src/modules/auth/tokens.js';
import { migrateTestDatabase } from '../db.js';

let db: Awaited<ReturnType<typeof migrateTestDatabase>>;
const origin = 'http://localhost:8080';
const secret = randomUUID();
const logger = { info: vi.fn(), error: vi.fn() };
const emails: string[] = [];
beforeAll(async () => {
  if (existsSync('.env')) loadEnvFile();
  db = await migrateTestDatabase();
  return () => db.$disconnect();
}, 75000);
afterEach(async () => {
  await db.user.deleteMany({ where: { email: { in: emails.splice(0) } } });
});

function app(url = origin) {
  const config = parseConfig({ NODE_ENV: 'test', TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
    JWT_SECRET: secret, APP_ORIGIN: url });
  return createApp({ logger, origin: url, ...createAuth(db, config, logger) });
}

function account() {
  const email = randomUUID() + '@example.test';
  emails.push(email);
  return { name: 'tester', email, password: ' 測'.repeat(18) };
}
const status = '/api/auth/status';
function post(server: ReturnType<typeof app>, action: string, cookie = '') {
  return request(server).post('/api/auth/' + action).set('Origin', origin).set('Cookie', cookie);
}
function cookieValues(response: request.Response) {
  const headers = z.array(z.string()).parse(response.headers['set-cookie']);
  function value(name: string) {
    const line = headers.find(h => h.startsWith(name + '='));
    if (!line) throw new Error('Missing cookie');
    return line.slice(name.length + 1).split(';')[0] ?? '';
  }
  return { headers, access: value('access_token'), refresh: value('refresh_token') };
}

async function fixture() {
  const server = app();
  const data = account();
  await post(server, 'register').send(data).expect(201);
  const credentials = { email: data.email, password: data.password };
  const login = async () => {
    const result = await post(server, 'login').send(credentials).expect(200);
    const { headers, access, refresh } = cookieValues(result);
    const claims = verifyAccess(access, secret);
    return { headers, access, refresh, claims, cookie: 'access_token=' + access + '; refresh_token=' + refresh };
  };
  return { server, credentials, login, a: await login() };
}

it('normalizes registration, rejects forged fields, and resolves a unique-email race', async () => {
  const server = app();
  const data = account();
  for (const extra of [{ role: 'ADMIN' }, { password: '' }, { password: data.password + 'x' }]) {
    await post(server, 'register').send({ ...data, ...extra }).expect(400);
  }
  const results = await Promise.all([data.email, ' ' + data.email.toUpperCase() + ' '].map(email =>
    post(server, 'register').send({ ...data, email })));
  expect(results.map(r => r.status).sort()).toEqual([201, 409]);
  for (const result of results) {
    expect(result.headers['set-cookie']).toBeUndefined();
    if (result.status === 201) {
      expect(Object.keys(z.record(z.string(), z.unknown()).parse(result.body)).sort()).toEqual(['createdAt', 'email', 'id', 'name', 'role']);
      expect(result.body).toMatchObject({ role: 'USER', email: data.email });
    } else expect(result.body).toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });
  }
  const user = await db.user.findUniqueOrThrow({ where: { email: data.email } });
  expect(await compare(data.password, user.passwordHash ?? '')).toBe(true);
});

it('returns identical errors for unknown, wrong and absent local credentials', async () => {
  const server = app();
  const data = account();
  const other = account();
  await post(server, 'register').send(data).expect(201);
  await db.user.create({ data: { email: other.email, name: other.name } });
  for (const email of [data.email, other.email, account().email]) {
    const result = await post(server, 'login').send({ email, password: 'wrong' }).expect(401);
    expect(result.body).toMatchObject({ code: 'INVALID_CREDENTIALS', message: '帳號或密碼錯誤' });
    expect(result.headers['set-cookie']).toBeUndefined();
  }
  expect(await db.refreshToken.count({ where: { user: { email: { in: emails } } } })).toBe(0);
});

it('issues host-only cookies, reads status without writes, rejects upstream changes', async () => {
  const { server, a } = await fixture();
  expect(a.claims.exp - a.claims.iat).toBe(600);
  expect(a.refresh.length).toBe(43);
  for (const line of a.headers) {
    expect(/Path=\/;.*HttpOnly; SameSite=Lax/.test(line)).toBe(true);
    expect(/Domain=|Secure/.test(line)).toBe(false);
  }
  expect(a.headers.some(line => line.includes('Max-Age=600;'))).toBe(true);
  expect(a.headers.some(line => /Max-Age=(359\d|3600);/.test(line))).toBe(true);
  const where = { id: a.claims.rtid };
  const row = await db.refreshToken.findUniqueOrThrow({ where });
  expect(row.tokenHash === digest(a.refresh)).toBe(true);
  expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(3600000);
  const get = () => request(server).get(status).set('Cookie', 'access_token=' + a.access);
  const result = await get().expect(200);
  expect(result.headers['set-cookie']).toBeUndefined();
  expect(result.body).toEqual({ type: 'JWT', jti: a.claims.jti,
    issuedAt: new Date(a.claims.iat * 1000).toISOString(), expiresAt: new Date(a.claims.exp * 1000).toISOString(),
    valid: true, upstreamRefreshTokenValid: true, securityStampVerified: true });
  expect((await db.refreshToken.findUniqueOrThrow({ where })).expiresAt).toEqual(row.expiresAt);
  await request(server).get(status).set('Cookie', 'refresh_token=' + a.refresh).expect(401);
  await db.user.update({ where: { id: a.claims.sub }, data: { securityStamp: randomUUID() } });
  await get().expect(401);
});

it('checks expiry boundaries against the same database clock', async () => {
  const { a } = await fixture();
  await db.$transaction(async tx => {
    for (const seconds of [1201, 1200, 1199, 0, -1]) {
      await tx.$executeRaw`UPDATE refresh_tokens SET created_at = NOW() - INTERVAL '1 hour',
        expires_at = CURRENT_TIMESTAMP(3) + ${seconds} * INTERVAL '1 second'
        WHERE id = ${a.claims.rtid}::uuid`;
      const result = extendRefresh(tx, digest(a.refresh)).then(row => row.extended);
      if (seconds <= 0) await expect(result).rejects.toMatchObject({ code: 'INVALID_REFRESH_TOKEN' });
      else expect(await result).toBe(seconds === 1199);
    }
  });
});

it('refreshes concurrently without rotation, keeps old JWT valid, then rejects revoked credentials', async () => {
  const { a, server } = await fixture();
  const where = { id: a.claims.rtid };
  const refresh = () => post(server, 'refresh', 'refresh_token=' + a.refresh);
  const first = await refresh().expect(200);
  expect(z.array(z.string()).parse(first.headers['set-cookie']).length).toBe(1);
  await db.$executeRaw`UPDATE refresh_tokens SET expires_at = NOW() + INTERVAL '10 minutes'
    WHERE id = ${a.claims.rtid}::uuid`;
  const before = await db.refreshToken.findUniqueOrThrow({ where });
  const results = await Promise.all([refresh().expect(200), refresh().expect(200)]);
  const issued = results.flatMap(r => z.array(z.string()).parse(r.headers['set-cookie']));
  expect(issued.some(line => line.startsWith('refresh_token=' + a.refresh + ';'))).toBe(true);
  const refreshed = issued.filter(line => line.startsWith('access_token=')).map(line =>
    verifyAccess(line.slice('access_token='.length, line.indexOf(';')), secret));
  expect(new Set([a.claims.jti, ...refreshed.map(c => c.jti)]).size).toBe(3);
  expect(refreshed.every(c => c.rtid === a.claims.rtid)).toBe(true);
  const after = await db.refreshToken.findUniqueOrThrow({ where });
  expect(after.tokenHash === before.tokenHash).toBe(true);
  expect(after.createdAt).toEqual(before.createdAt);
  expect(after.expiresAt.getTime()).toBeGreaterThan(before.expiresAt.getTime());
  expect(await db.refreshToken.count({ where: { userId: a.claims.sub } })).toBe(1);
  await request(server).get(status).set('Cookie', a.cookie).expect(200);
  await db.$executeRaw`UPDATE refresh_tokens SET expires_at = NOW() + INTERVAL '5 minutes'
    WHERE id = ${a.claims.rtid}::uuid`;
  await Promise.all([refresh(), post(server, 'logout', a.cookie).expect(204, '')]);
  await request(server).get(status).set('Cookie', a.cookie).expect(401);
  expect((await refresh().expect(401)).headers['set-cookie']).toBeUndefined();
  const invalid = await post(server, 'logout', a.cookie).expect(401);
  expect(cookieValues(invalid).headers.every(line => line.includes('Expires=Thu, 01 Jan 1970'))).toBe(true);
});

it('requires a matching upstream user and rejects missing or expired rows', async () => {
  const { a, server } = await fixture();
  const { a: other } = await fixture();
  const mismatch = issueAccess(secret, a.claims.sub, other.claims.rtid, a.claims.securityStamp);
  await request(server).get(status).set('Cookie', 'access_token=' + mismatch.token).expect(401);
  await db.$executeRaw`UPDATE refresh_tokens SET created_at = NOW() - INTERVAL '2 hours',
    expires_at = NOW() - INTERVAL '1 minute' WHERE id = ${a.claims.rtid}::uuid`;
  await request(server).get(status).set('Cookie', a.cookie).expect(401);
  await post(server, 'refresh', a.cookie).expect(401);
  await db.refreshToken.delete({ where: { id: other.claims.rtid } });
  await request(server).get(status).set('Cookie', other.cookie).expect(401);
});

it('documents exactly six auth operations and issues Secure cookies on HTTPS', async () => {
  const url = 'https://example.test';
  const server = app(url);
  const result = await request(server).get('/openapi.json').expect(200);
  const doc = z.object({ paths: z.record(z.string(), z.unknown()) }).parse(result.body);
  expect(Object.keys(doc.paths).sort()).toEqual(['login', 'logout', 'logout-all', 'refresh', 'register', 'status']
    .map(action => '/api/auth/' + action));
  expect(doc.paths[status]).toHaveProperty('get.security', [{ Access: [] }]);
  expect(doc.paths['/api/auth/login']).toMatchObject({ post: { requestBody: { content: {
    'application/json': { schema: { properties: { email: { format: 'email', maxLength: 254 } } } },
  } } } });
  expect(doc.paths['/api/auth/logout']).toHaveProperty('post.security', [{ Refresh: [] }]);
  const data = account();
  await request(server).post('/api/auth/register').set('Origin', url).send(data).expect(201);
  const response = await request(server).post('/api/auth/login').set('Origin', url)
    .send({ email: data.email.toUpperCase(), password: data.password }).expect(200);
  expect(cookieValues(response).headers.every(line => line.includes('; Secure;'))).toBe(true);
});

it.each(['login', 'register'])('conflicting %s revokes only the submitting browser', async action => {
  const { a, login, server, credentials } = await fixture();
  const b = await login();
  const next = account();
  const body = action === 'register' ? next : credentials;
  await request(server).get('/api/auth/' + action).set('Cookie', a.cookie).expect(404);
  await request(server).post('/api/auth/' + action).set('Cookie', a.cookie).send(body).expect(403);
  await request(server).get(status).set('Cookie', a.cookie).expect(200);
  const result = await post(server, action, a.cookie).send(body).expect(409);
  expect(result.body).toMatchObject({ code: 'RELOGIN_REQUIRED' });
  expect(cookieValues(result).headers.every(line => line.includes('Expires=Thu, 01 Jan 1970'))).toBe(true);
  await request(server).get(status).set('Cookie', a.cookie).expect(401);
  await request(server).get(status).set('Cookie', b.cookie).expect(200);
  expect(await db.user.count({ where: { email: next.email } })).toBe(0);
  expect(await db.refreshToken.count({ where: { userId: a.claims.sub } })).toBe(2);
});

it('isolates logout and logout-all across independent agents and members', async () => {
  const { server, a, credentials } = await fixture();
  const other = await fixture();
  const b = request.agent(server);
  await b.post('/api/auth/login').set('Origin', origin).send(credentials).expect(200);
  await post(server, 'logout', a.cookie).expect(204);
  await b.get(status).expect(200);
  const c = request.agent(server);
  await c.post('/api/auth/login').set('Origin', origin).send(credentials).expect(200);
  await b.post('/api/auth/logout-all').set('Origin', origin).expect(204, '');
  await c.get(status).expect(401);
  await c.post('/api/auth/refresh').set('Origin', origin).expect(401);
  await request(server).get(status).set('Cookie', other.a.cookie).expect(200);
});
