import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { startServer } from '../../src/server.js';
import { createLogger } from '../../src/shared/logging/logger.js';
import { createDatabase } from '../../src/shared/db/prisma.js';
import { beforeAll, expect, it, vi } from 'vitest';
import { checkSchema } from '../../src/shared/db/prisma.js';
import { migrateTestDatabase } from '../db.js';

let db: Awaited<ReturnType<typeof migrateTestDatabase>>;
beforeAll(async () => {
  db = await migrateTestDatabase();
  return () => db.$disconnect();
}, 75_000);
it('recognizes the applied schema', async () => {
  await checkSchema(db);
});

it('opens PostgreSQL sessions in UTC', async () => {
  const rows = await db.$queryRaw`SELECT current_setting('TimeZone') AS zone`;
  expect(rows).toEqual([{ zone: 'UTC' }]);
});

// A Date round trip alone can hide opposite offsets on write and read.
const instant = '2026-12-31T23:59:59.123Z';
it('binds a Date to the same instant as explicit ISO UTC in PostgreSQL', async () => {
  const rows = await db.$queryRaw`
    SELECT ${new Date(instant)}::timestamptz(3) = ${instant}::timestamptz(3) AS matches`;
  expect(rows).toEqual([{ matches: true }]);
});

it('reads a PostgreSQL timestamp with an explicit +08 offset as UTC ISO', async () => {
  const [row] = await db.$queryRaw<{ value: Date }[]>`
    SELECT TIMESTAMPTZ '2027-01-01T07:59:59.123+08:00' AS value`;
  expect(row?.value.toISOString()).toBe(instant);
});

it('serves health only after readiness and drains on SIGTERM', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'recipe-server-'));
  const logger = createLogger('info', dir);
  const info = vi.spyOn(logger, 'info');
  const config = loadConfig({
    ...process.env, NODE_ENV: 'test',
    APP_ORIGIN: 'http://localhost', JWT_SECRET: randomUUID(),
  });
  config.PORT = 0;
  const state = { ready: false };
  const app = createApp({ logger, origin: config.APP_ORIGIN, ready: () => state.ready });
  const signals = new EventEmitter();
  const client = createDatabase(config.DATABASE_URL);
  const finished = once(logger, 'finish');
  try {
    await request(app).get('/healthz').expect(503);
    const running = await startServer({ app, config, state, db: client, logger }, signals);
    if (!running) throw new Error('Startup failed');
    const address = running.server.address();
    if (!address || typeof address === 'string') throw new Error('Missing TCP address');
    const base = 'http://localhost:' + String(address.port);
    expect(info).toHaveBeenCalledWith('server.listening', {
      port: address.port, homeUrl: base + '/', swaggerUrl: base + '/docs/', openApiUrl: base + '/openapi.json', healthUrl: base + '/healthz',
    });
    await request(running.server).get('/healthz').expect(200);
    signals.emit('SIGTERM');
    await finished;
    expect(state.ready).toBe(false);
    expect(running.server.listening).toBe(false);
    expect(signals.listenerCount('SIGTERM')).toBe(0);
  } finally {
    signals.emit('SIGINT');
    await finished;
    rmSync(dir, { recursive: true, maxRetries: 5 });
  }
});

const recipe = { name: 'fixture', ingredients: 'a\nb', instructions: 'cook', source: 'seed' };
const member = () => ({ name: 'fixture', email: randomUUID() + '@example.test' });

it('preserves recipes and other favorites after deletion and cascades dependent rows', async () => {
  const rollback = new Error('rollback fixtures');
  await expect(db.$transaction(async tx => {
    const a = await tx.user.create({ data: member() });
    const b = await tx.user.create({ data: member() });
    expect(a.passwordHash).toBeNull();
    const item = await tx.recipe.create({ data: { ...recipe, source: 'user', createdById: a.id } });
    const token = await tx.refreshToken.create({ data: {
      userId: a.id, tokenHash: randomUUID(), expiresAt: new Date('2099-01-01'),
    } });
    await tx.favorite.createMany({ data: [a,b].map(user => ({ userId: user.id, recipeId: item.id })) });
    await tx.user.delete({ where: { id: a.id } });
    expect(await tx.refreshToken.findUnique({ where: { id: token.id } })).toBeNull();
    expect(await tx.recipe.findUnique({ where: { id: item.id } })).toMatchObject({ createdById: a.id });
    const where = { recipeId: item.id };
    expect(await tx.favorite.findMany({ where })).toMatchObject([{ userId: b.id }]);
    await tx.recipe.delete({ where: { id: item.id } });
    expect(await tx.favorite.count({ where })).toBe(0);
    throw rollback;
  })).rejects.toBe(rollback);
});

it('has the author and referencing indexes', async () => {
  const rows = await db.$queryRaw<{ indexname: string }[]>`
    SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`;
  expect(rows.map(row => row.indexname)).toEqual(expect.arrayContaining([
    'recipes_created_by_id_idx', 'favorites_recipe_id_idx', 'refresh_tokens_user_id_idx',
    'favorites_user_id_recipe_id_key', 'refresh_tokens_token_hash_key', 'recipes_source_source_id_key',
  ]));
});

it.each([
  { source: 'user' }, { source: 'dummyjson' }, { source: 'other' },
  { sourceId: 'wrong' }, { ingredients: ' \n' }, { instructions: '\t' },
])('rejects inconsistent recipe %o', async fields => {
  await expect(db.$transaction(async tx => {
    await tx.recipe.create({ data: { ...recipe, ...fields } });
    throw new Error('Constraint missing');
  })).rejects.toMatchObject({ meta: { driverAdapterError: { cause: { originalCode: '23514' } } } });
});

it('rejects duplicate email', async () => {
  const data = member();
  await expect(db.$transaction(async tx => {
    await tx.user.create({ data });
    await tx.user.create({ data });
    throw new Error('Constraint missing');
  })).rejects.toMatchObject({ code: 'P2002' });
});

it('rejects orphan favorites', async () => {
  await expect(db.$transaction(async tx => {
    await tx.favorite.create({ data: { userId: randomUUID(), recipeId: randomUUID() } });
    throw new Error('Constraint missing');
  })).rejects.toMatchObject({ code: 'P2003' });
});

it('rejects expiry before creation', async () => {
  await expect(db.$transaction(async tx => {
    const user = await tx.user.create({ data: member() });
    await tx.refreshToken.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: new Date(0) } });
    throw new Error('Constraint missing');
  })).rejects.toMatchObject({ meta: { driverAdapterError: { cause: { originalCode: '23514' } } } });
});
