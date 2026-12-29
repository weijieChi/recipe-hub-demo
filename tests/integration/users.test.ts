import { compare } from 'bcryptjs';
import request from 'supertest';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { refreshRepository } from '../../src/modules/auth/refresh-token.repository.js';
import { digest, newRefresh } from '../../src/modules/auth/tokens.js';
import { app, cookieValues, db, fixture, origin, post } from './auth.fixture.js';

const me = '/api/users/me';
const password = me + '/password';
type Server = ReturnType<typeof app>;

function patch(server: Server, cookie: string) {
  return request(server).patch(password).set('Origin', origin).set('Cookie', cookie);
}

function cleared(response: request.Response) {
  expect(response.text).toBe('');
  const cookies = cookieValues(response);
  expect(cookies.access === '' && cookies.refresh === '').toBe(true);
  expect(cookies.headers.every(h => h.includes('Expires=Thu, 01 Jan 1970'))).toBe(true);
}

async function makeRefreshExtendable(id: string) {
  await db.$executeRaw`UPDATE refresh_tokens SET expires_at = NOW() + INTERVAL '5 minutes'
    WHERE id = ${id}::uuid`;
}

async function rejected(server: Server, cookie: string, refresh: request.Response) {
  await request(server).get(me).set('Cookie', cookie).expect(401);
  await post(server, 'refresh', cookie).expect(401);
  expect([200, 401]).toContain(refresh.status);
  if (refresh.status === 200) {
    const { access } = cookieValues(refresh);
    await request(server).get(me).set('Cookie', 'access_token=' + access).expect(401);
  }
}

it('documents the three access-only Users operations and password errors', async () => {
  const result = await request(app()).get('/openapi.json').expect(200);
  const { paths } = z.object({ paths: z.record(z.string(), z.unknown()) }).parse(result.body);
  const security = [{ Access: [] }];
  expect(paths[me]).toMatchObject({ get: { operationId: 'getCurrentUser', security },
    delete: { operationId: 'deleteCurrentUser', security } });
  expect(paths[password]).toMatchObject({ patch: { operationId: 'changePassword', security } });
  const { patch: operation } = z.object({ patch: z.object({ responses: z.record(z.string(), z.unknown()) }) })
    .parse(paths[password]);
  expect(Object.keys(operation.responses)).toEqual(['204', '400', '401', '403', '413', '415', '429', '500']);
  expect(operation.responses['204']).toHaveProperty('headers.Set-Cookie');
});

it('returns only the authenticated profile and enforces access and origin', async () => {
  const { server, a, credentials } = await fixture();
  const other = await fixture();
  await request(server).get(me).expect(401);
  await request(server).delete(me).set('Origin', origin).expect(401);
  await patch(server, '').send({ currentPassword: 'a', newPassword: 'b' }).expect(401);
  await request(server).delete(me).set('Cookie', a.cookie).expect(403);
  await request(server).patch(password).set('Cookie', a.cookie).send({}).expect(403);
  const user = await db.user.findUniqueOrThrow({ where: { id: a.claims.sub } });
  const result = await request(server).get(me).query({ id: other.a.claims.sub }).set('Cookie', a.cookie).expect(200);
  expect(result.body).toEqual({ id: user.id, name: 'tester', email: credentials.email,
    role: 'USER', createdAt: user.createdAt.toISOString() });
});

it('validates both passwords without trimming, rejects extra fields and limits attempts', async () => {
  const { server, a, credentials } = await fixture();
  const change = { currentPassword: credentials.password, newPassword: 'new' };
  const invalid = [{ newPassword: undefined }, { currentPassword: undefined },
    { currentPassword: '' }, { newPassword: '' }, { userId: a.claims.sub },
    { currentPassword: '測'.repeat(25) }, { newPassword: '測'.repeat(25) }];
  for (const fields of invalid) {
    const result = await patch(server, a.cookie).send({ ...change, ...fields }).expect(400);
    expect(result.body).toMatchObject({ code: 'VALIDATION_ERROR' });
  }
  for (let i = invalid.length; i < 10; i++) await patch(server, a.cookie).send({}).expect(400);
  await patch(server, a.cookie).send(change).expect(429);
  await request(server).get(me).set('Cookie', a.cookie).expect(200);
});

it('leaves credentials and cookies untouched for wrong or missing local passwords', async () => {
  const { server, a, credentials } = await fixture();
  const where = { id: a.claims.sub };
  for (const nullable of [false, true]) {
    if (nullable) await db.user.update({ where, data: { passwordHash: null } });
    const before = await db.user.findUniqueOrThrow({ where });
    const result = await patch(server, a.cookie).send({ currentPassword: credentials.password.trim(), newPassword: 'next' })
      .expect(nullable ? 401 : 400);
    expect(result.body).toMatchObject(nullable ? { code: 'INVALID_CREDENTIALS', message: '帳號或密碼錯誤' }
      : { code: 'INVALID_CURRENT_PASSWORD' });
    expect(result.headers['set-cookie']).toBeUndefined();
    const after = await db.user.findUniqueOrThrow({ where });
    expect(before.securityStamp === after.securityStamp && before.passwordHash === after.passwordHash).toBe(true);
    await request(server).get(me).set('Cookie', a.cookie).expect(200);
    await post(server, 'refresh', a.cookie).expect(200);
  }
});

it('allows one password change, revokes both sessions and rejects concurrent refresh credentials', async () => {
  const { server, a, credentials, login } = await fixture();
  const b = await login();
  const other = await fixture();
  const where = { id: a.claims.sub };
  const before = await db.user.findUniqueOrThrow({ where });
  const change = (cookie: string, newPassword: string) => patch(server, cookie)
    .send({ currentPassword: credentials.password, newPassword });
  await makeRefreshExtendable(b.claims.rtid);
  const [first, second, refresh] = await Promise.all([
    change(a.cookie, ' new '), change(b.cookie, ' next '), post(server, 'refresh', b.cookie),
  ]);
  expect([first.status, second.status].sort()).toEqual([204, 401]);
  cleared(first.status === 204 ? first : second);
  const winner = first.status === 204 ? ' new ' : ' next ';
  const after = await db.user.findUniqueOrThrow({ where });
  expect(after.securityStamp !== before.securityStamp && after.passwordHash !== before.passwordHash).toBe(true);
  expect(await compare(winner, after.passwordHash ?? '')).toBe(true);
  // A login that compared the old hash before the transaction cannot issue a new session.
  await expect(refreshRepository(db).create(where.id, before.securityStamp, digest(newRefresh())))
    .rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  expect(await db.refreshToken.count({ where: { userId: where.id, revokedAt: { not: null } } })).toBe(2);
  await rejected(server, b.cookie, refresh);
  await request(server).get(me).set('Cookie', a.cookie).expect(401);
  await post(server, 'refresh', a.cookie).expect(401);
  await request(server).get(me).set('Cookie', other.a.cookie).expect(200);
  await post(server, 'login').send(credentials).expect(401);
  await post(server, 'login').send({ ...credentials, password: winner }).expect(200);
});

it('deletes only the owner, keeping the recipe and another member’s favorite across re-registration', async () => {
  const { server, a, credentials, login } = await fixture();
  const b = await login();
  const other = await fixture();
  const userId = a.claims.sub;
  const item = await db.recipe.create({ data: { name: 'fixture', ingredients: 'a', instructions: 'b',
    source: 'user', createdById: userId } });
  try {
    await db.favorite.createMany({ data: [userId, other.a.claims.sub].map(id => ({ userId: id, recipeId: item.id })) });
    await makeRefreshExtendable(b.claims.rtid);
    const [removed, refresh] = await Promise.all([
      request(server).delete(me).set('Cookie', a.cookie).set('Origin', origin).expect(204),
      post(server, 'refresh', b.cookie),
    ]);
    cleared(removed);
    await rejected(server, b.cookie, refresh);
    expect(await db.user.count({ where: { id: userId } })).toBe(0);
    expect(await db.refreshToken.count({ where: { userId } })).toBe(0);
    expect(await db.favorite.findMany({ where: { recipeId: item.id }, select: { userId: true } }))
      .toEqual([{ userId: other.a.claims.sub }]);
    await request(server).get(me).set('Cookie', other.a.cookie).expect(200);
    const result = await post(server, 'register').send({ name: 'again', ...credentials }).expect(201);
    expect(z.object({ id: z.uuid() }).parse(result.body).id).not.toBe(userId);
    expect(await db.recipe.findUnique({ where: { id: item.id } })).toEqual(item);
    await request(server).get(me).set('Cookie', a.cookie).expect(401);
  } finally {
    await db.recipe.delete({ where: { id: item.id } });
  }
});
