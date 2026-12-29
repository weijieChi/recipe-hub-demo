import { defineConfig } from 'prisma/config';
import { loadEnvironment, parseDatabaseConfig } from './src/config.js';

// postinstall generates the client before runtime credentials are available.
const env = loadEnvironment();
const datasource = process.argv[2] === 'generate' ? undefined : { url: parseDatabaseConfig(env).DATABASE_URL };
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  datasource,
});
