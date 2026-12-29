import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { z } from 'zod';

const database = z.url({ protocol: /^postgres(ql)?$/ }).refine(value => {
  const url = URL.parse(value);
  return Boolean(url?.hostname && url.pathname.length > 1);
});

const settings = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.string().regex(/^\d+$/).default('8080').transform(Number).pipe(z.int().min(1).max(65535)),
  APP_ORIGIN: z.url({ protocol: /^https?$/ }).refine(value => URL.parse(value)?.origin === value),
  JWT_SECRET: z.string().refine(value => Buffer.byteLength(value.trim()) >= 32),
  BCRYPT_ROUNDS: z.string().regex(/^\d+$/).default('10').transform(Number).pipe(z.int().min(10).max(31)),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly']).default('info'),
});

export function parseDatabaseConfig(env: NodeJS.ProcessEnv) {
  const mode = settings.shape.NODE_ENV.safeParse(env.NODE_ENV);
  if (!mode.success) throw new Error('Invalid configuration: NODE_ENV');
  const test = mode.data === 'test';
  const key = test ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  const db = database.safeParse(env[key]);
  if (!db.success) throw new Error(`Invalid configuration: ${key}`);
  const url = new URL(db.data);
  if (test && (url.pathname !== '/recipehub_test' || url.search || url.hash)) {
    throw new Error('Unexpected target for TEST_DATABASE_URL');
  }
  return { NODE_ENV: mode.data, DATABASE_URL: db.data };
}

export function parseConfig(env: NodeJS.ProcessEnv) {
  const result = settings.safeParse(env);
  if (!result.success) {
    const invalid = result.error.issues.map(issue => issue.path.join('.'));
    throw new Error(`Invalid configuration: ${[...new Set(invalid)].join(', ')}`);
  }
  return { ...result.data, ...parseDatabaseConfig(env) };
}

export function loadEnvironment(env = process.env, file = '.env'): NodeJS.ProcessEnv {
  if (!existsSync(file)) return { ...env };
  const entries = new Map<string, string>();
  for (const [i, line] of readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const key = /^\s*([A-Za-z_]\w*)\s*=\s*(?:"[^"]*"|'[^']*'|[^'"#]*)\s*(?:#.*)?$/.exec(line)?.[1];
    const value = key && parseEnv(line)[key];
    if (!key || value === undefined || entries.has(key)) {
      throw new Error(`Invalid .env format at line ${String(i + 1)}`);
    }
    entries.set(key, value);
  }
  // Fresh seed authorization must be supplied for the current command only.
  entries.delete('SEED_FRESH_DATABASE');
  return { ...Object.fromEntries(entries), ...env };
}

export function loadConfig(env = process.env, file = '.env') {
  return parseConfig(loadEnvironment(env, file));
}
