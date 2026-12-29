import { defineConfig } from 'prisma/config';
import { loadEnvironment, parseDatabaseConfig } from './src/config.js';

// postinstall generates the client before runtime credentials are available.
const env = loadEnvironment();
const datasource = process.argv[2] === 'generate' ? undefined : { url: parseDatabaseConfig(env).DATABASE_URL };
/** 指定 Prisma 結構、遷移目錄與離線資料初始化指令。 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  datasource,
});
