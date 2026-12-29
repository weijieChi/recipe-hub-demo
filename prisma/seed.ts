import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { loadEnvironment, parseDatabaseConfig } from '../src/config.js';
import { checkSchema, createDatabase } from '../src/shared/db/prisma.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { createLogger } from '../src/shared/logging/logger.js';
import { readSnapshot, type Recipe } from './snapshot.js';

type Db = Prisma.TransactionClient;
export type Target = { database: 'recipehub' | 'recipehub_test'; fresh: boolean };
const accounts = ['admin', 'alice', 'bob', 'charlie'];

export async function needsSeed(db: Db, target: Target) {
  const [row] = await db.$queryRaw<{ db: string; schema: string; marker: string | null }[]>`
    SELECT current_database() AS db, current_schema() AS schema,
      obj_description('public'::regnamespace, 'pg_namespace') AS marker`;
  if (row?.db !== target.database || row.schema !== 'public') throw new Error('Unexpected database');
  if (row.marker === 'recipehub.seed.v1.completed') return false;
  if (row.marker !== null && row.marker !== 'standard public schema') throw new Error('Unknown marker');
  if (!target.fresh) throw new Error('Fresh database not confirmed');
  if (await db.user.count() || await db.recipe.count() || await db.favorite.count()
    || await db.refreshToken.count()) throw new Error('Nonempty database');
  return true;
}

// Dedicated UUID namespaces for users, system recipes and each member's copies.
function stableId(namespace: number, id: number) {
  return `00000000-0000-4000-800${String(namespace)}-${id.toString(16).padStart(12, '0')}`;
}

export function selectRecipes(rows: Recipe[]) {
  let seed = 42;
  return accounts.map(() => {
    const pool = [...rows];
    return Array.from({ length: 5 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const [picked] = pool.splice(Math.floor(seed / 2 ** 32 * pool.length), 1);
      if (!picked) throw new Error('Insufficient recipes');
      return picked;
    });
  });
}

export async function prepareSeed() {
  const rows = await readSnapshot();
  const users: Prisma.UserCreateManyInput[] = await Promise.all(accounts.map(async (name, i) => ({
    id: stableId(0, i + 1), name, email: name + '@example.test',
    role: name === 'admin' ? 'ADMIN' as const : 'USER' as const,
    securityStamp: randomUUID(), passwordHash: await hash('12345', 10),
  })));
  const system = rows.map(({ id, ...recipe }) => ({
    ...recipe, id: stableId(1, id), source: 'dummyjson', sourceId: String(id),
  }));
  const member = selectRecipes(rows).flatMap((items, i) => items.map(({ id, ...recipe }) => ({
    ...recipe, id: stableId(i + 2, id), source: 'user', createdById: stableId(0, i + 1),
  })));
  return { users, system, member };
}

export async function writeSeed(tx: Db, target: Target, data: Awaited<ReturnType<typeof prepareSeed>>) {
  if (!await needsSeed(tx, target)) return false;
  await tx.user.createMany({ data: data.users });
  await tx.recipe.createMany({ data: data.system });
  await tx.recipe.createMany({ data: data.member });
  if (await tx.user.count() !== 4 || await tx.recipe.count({ where: { source: 'dummyjson' } }) !== 50
    || await tx.recipe.count({ where: { source: 'user' } }) !== 20 || await tx.recipe.count() !== 70
    || await tx.favorite.count() || await tx.refreshToken.count()) throw new Error('Seed count mismatch');
  await tx.$executeRaw`COMMENT ON SCHEMA public IS 'recipehub.seed.v1.completed'`;
  return true;
}

export async function seed(db: ReturnType<typeof createDatabase>, target: Target) {
  await checkSchema(db);
  if (!await needsSeed(db, target)) return false;
  const data = await prepareSeed();
  return db.$transaction(tx => writeSeed(tx, target, data));
}

export function seedConfig(env: NodeJS.ProcessEnv) {
  const { NODE_ENV, DATABASE_URL: url } = parseDatabaseConfig(env);
  const test = NODE_ENV === 'test';
  const database = test ? 'recipehub_test' : 'recipehub';
  const parsed = new URL(url);
  if (!parsed.hostname || parsed.pathname !== '/' + database || parsed.search || parsed.hash) {
    throw new Error('Unexpected target');
  }
  const target: Target = { database, fresh: env.SEED_FRESH_DATABASE === database };
  return { url, target };
}

if (import.meta.main) {
  const logger = createLogger('info');
  const start = Date.now();
  logger.info('seed.started');
  try {
    const { url, target } = seedConfig(loadEnvironment());
    const db = createDatabase(url);
    try {
      const created = await seed(db, target);
      if (created) logger.info('seed.completed', { users: 4, system: 50, member: 20, durationMs: Date.now() - start });
      else logger.info('seed.skipped');
    } finally {
      await db.$disconnect();
    }
  } catch (error) {
    logger.error('seed.failed', { type: error instanceof Error ? error.name : 'unknown' });
    process.exitCode = 1;
  } finally {
    logger.end();
  }
}
