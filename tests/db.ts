import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createDatabase } from '../src/shared/db/prisma.js';

export function testUrl(env: NodeJS.ProcessEnv) {
  const value = env.TEST_DATABASE_URL;
  const url = value && URL.parse(value);
  if (env.NODE_ENV !== 'test' || !value || !url || !/^postgres(ql)?:$/.test(url.protocol)
    || url.pathname !== '/recipehub_test' || url.search || url.hash || !url.hostname) {
    throw new Error('Expected isolated recipehub_test database');
  }
  return value;
}

export function verifyDatabase(name: string | undefined) {
  if (name !== 'recipehub_test') throw new Error('Unexpected connected database');
}

export async function migrateTestDatabase() {
  const url = testUrl(process.env);
  const db = createDatabase(url);
  try {
    const [row] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    verifyDatabase(row?.name);
    const manifest = createRequire(import.meta.url).resolve('prisma/package.json');
    const cli = join(dirname(manifest), 'build/index.js');
    execFileSync(process.execPath, [cli, 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: url, TEST_DATABASE_URL: url },
      stdio: 'ignore', timeout: 60_000,
    });
    return db;
  } catch {
    await db.$disconnect();
    throw new Error('Test database verification or migration failed');
  }
}
