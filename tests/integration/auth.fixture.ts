import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeAll, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { createApiModules } from '../../src/composition.js';
import { loadConfig } from '../../src/config.js';
import { verifyAccess } from '../../src/modules/auth/tokens.js';
import { migrateTestDatabase } from '../db.js';

export let db: Awaited<ReturnType<typeof migrateTestDatabase>>;
export const origin = 'http://localhost:8080';
export const secret = randomUUID();
const logger = { info: vi.fn(), error: vi.fn() };
export const emails: string[] = [];
beforeAll(async () => {
  db = await migrateTestDatabase();
  return () => db.$disconnect();
}, 75000);
afterEach(async () => {
  await db.user.deleteMany({ where: { email: { in: emails.splice(0) } } });
});

export function app(url = origin) {
  const config = loadConfig({ ...process.env, NODE_ENV: 'test', BCRYPT_ROUNDS: '10',
    JWT_SECRET: secret, APP_ORIGIN: url });
  return createApp({ logger, origin: url, ...createApiModules(db, config, logger) });
}

export function account() {
  const email = randomUUID() + '@example.test';
  emails.push(email);
  return { name: 'tester', email, password: ' 測'.repeat(18) };
}
export const status = '/api/auth/status';
export function post(server: ReturnType<typeof app>, action: string, cookie = '') {
  return request(server).post('/api/auth/' + action).set('Origin', origin).set('Cookie', cookie);
}
export function cookieValues(response: request.Response) {
  const headers = z.array(z.string()).parse(response.headers['set-cookie']);
  function value(name: string) {
    const line = headers.find(h => h.startsWith(name + '='));
    if (!line) throw new Error('Missing cookie');
    return line.slice(name.length + 1).split(';')[0] ?? '';
  }
  return { headers, access: value('access_token'), refresh: value('refresh_token') };
}

export async function fixture() {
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
