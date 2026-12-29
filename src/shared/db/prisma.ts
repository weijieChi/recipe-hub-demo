import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';

/** 建立使用 PostgreSQL 連線池的 Prisma Client，統一時區並限制連線與查詢等待時間。 */
export function createDatabase(connectionString: string) {
  const adapter = new PrismaPg({
    connectionString,
    // Keep every pooled session in UTC to avoid adapter-pg timestamp offsets.
    options: '-c timezone=UTC',
    connectionTimeoutMillis: 2000,
    statement_timeout: 3000,
    query_timeout: 4000,
  });
  return new PrismaClient({ adapter });
}

/** 核對初始 Migration、未完成的遷移與四張業務表，避免在結構不完整時提供服務。 */
export async function checkSchema(db: PrismaClient) {
  const [result] = await db.$queryRaw<{ ready: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM public._prisma_migrations
      WHERE migration_name = '20261227000000_init'
        AND finished_at IS NOT NULL AND rolled_back_at IS NULL
    ) AND NOT EXISTS (
      SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL
    ) AND to_regclass('public.users') IS NOT NULL
      AND to_regclass('public.recipes') IS NOT NULL
      AND to_regclass('public.favorites') IS NOT NULL
      AND to_regclass('public.refresh_tokens') IS NOT NULL AS ready
  `;
  if (!result?.ready) throw new Error('Database schema unavailable');
}
