import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { loadEnvironment, parseDatabaseConfig } from '../src/config.js';
import { checkSchema, createDatabase } from '../src/shared/db/prisma.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { createLogger } from '../src/shared/logging/logger.js';
import { readSnapshot, type Recipe } from './snapshot.js';

type Db = Prisma.TransactionClient;
export type Target = { database: 'recipehub' | 'recipehub_test' };
const reasons = new Map([
  ['Unexpected target', '連線網址與預期的資料庫不符，請檢查環境設定'],
  ['Unexpected database', '實際連線的資料庫或 schema 不符，預期使用 public'],
  ['Unknown marker', 'public schema 有未知的初始化標記，已停止以避免覆寫'],
  ['Nonempty database', '尚無完成標記，但業務表已有資料，已停止以避免覆寫'],
  ['Database schema unavailable', '資料表或 migration 尚未就緒，請先執行 npm run db:migrate'],
  ['Seed count mismatch', '初始化筆數不符，交易已回滾'],
  ['Insufficient recipes', '食譜快照筆數不足'],
]);

/** 只輸出可公開的失敗原因，避免把原始連線或資料庫例外寫入日誌。 */
export function seedFailureReason(error: unknown) {
  if (error instanceof Error) {
    const reason = reasons.get(error.message);
    if (reason) return reason;
    if (error.name === 'ZodError' || error instanceof SyntaxError || ('code' in error && error.code === 'ENOENT')) {
      return '無法讀取食譜快照或快照格式錯誤，請檢查 prisma/seed-data/recipes.json';
    }
    if (/^Invalid (configuration: |\.env format)|^Unexpected target for TEST_DATABASE_URL/.test(error.message)) {
      return '環境設定錯誤，請檢查 .env、NODE_ENV 和資料庫網址';
    }
  }
  return '初始化失敗，請檢查 PostgreSQL 連線、資料庫權限與交易狀態';
}
const accounts = ['admin', 'alice', 'bob', 'charlie'];

/** 先核對資料庫與完成標記，僅允許未初始化且四張表都空白的資料庫寫入。 */
export async function needsSeed(db: Db, target: Target) {
  const [row] = await db.$queryRaw<{ db: string; schema: string; marker: string | null }[]>`
    SELECT current_database() AS db, current_schema() AS schema,
      obj_description('public'::regnamespace, 'pg_namespace') AS marker`;
  if (row?.db !== target.database || row.schema !== 'public') throw new Error('Unexpected database');
  if (row.marker === 'recipehub.seed.v1.completed') return false;
  if (row.marker !== null && row.marker !== 'standard public schema') throw new Error('Unknown marker');
  if (await db.user.count() || await db.recipe.count() || await db.favorite.count()
    || await db.refreshToken.count()) throw new Error('Nonempty database');
  return true;
}

// Dedicated UUID namespaces for users, system recipes and each member's copies.
function stableId(namespace: number, id: number) {
  return `00000000-0000-4000-800${String(namespace)}-${id.toString(16).padStart(12, '0')}`;
}

/** 以固定亂數種子重現展示資料，每個會員各自做不重複抽樣。 */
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

/** 在交易外讀取快照並計算密碼雜湊，縮短資料庫交易持續時間。 */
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

/** 在交易內再次確認狀態，驗證筆數後才寫入完成標記，任何一步失敗都會回滾。 */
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

/** 依模式核對允許的資料庫名稱，拒絕可能改變連線目標的額外參數。 */
export function seedConfig(env: NodeJS.ProcessEnv) {
  const { NODE_ENV, DATABASE_URL: url } = parseDatabaseConfig(env);
  const test = NODE_ENV === 'test';
  const database = test ? 'recipehub_test' : 'recipehub';
  const parsed = new URL(url);
  if (!parsed.hostname || parsed.pathname !== '/' + database || parsed.search || parsed.hash) {
    throw new Error('Unexpected target');
  }
  const target: Target = { database };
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
      else logger.info('seed.skipped', { reason: '已有初始化完成標記，保留現有資料' });
    } finally {
      await db.$disconnect();
    }
  } catch (error) {
    logger.error('seed.failed', { reason: seedFailureReason(error) });
    process.exitCode = 1;
  } finally {
    logger.end();
  }
}
