import { loadConfig } from './config.js';
import { waitForDatabase } from './server.js';
import { createDatabase } from './shared/db/prisma.js';
import { createLogger } from './shared/logging/logger.js';

/** 在展示容器執行 Migration 前核對資料庫目標並測試連線，防止誤用外部開發庫。 */
export async function checkDemo() {
  const config = loadConfig();
  const url = new URL(config.DATABASE_URL);
  if (config.NODE_ENV !== 'production' || url.hostname !== 'db' || url.port !== '5432'
    || url.pathname !== '/recipehub' || url.username !== 'recipehub_app' || url.search || url.hash
    || !/^[a-f0-9]{64}$/.test(url.password)) throw new Error('Invalid configuration: DATABASE_URL');
  const logger = createLogger(config.LOG_LEVEL);
  const db = createDatabase(config.DATABASE_URL);
  try {
    await waitForDatabase(async () => {
      await db.$queryRaw`SELECT 1`;
    }, logger, new AbortController().signal);
  } finally {
    await db.$disconnect();
    logger.end();
  }
}

if (import.meta.main) {
  try {
    await checkDemo();
  } catch (error) {
    const message = error instanceof Error && /^Invalid (configuration: |\.env format at line )/.test(error.message)
      ? error.message : 'Demo database not ready. Check db health and the credentials volume.';
    console.error(JSON.stringify({ level: 'error', message, timestamp: new Date().toISOString() }));
    process.exitCode = 1;
  }
}
