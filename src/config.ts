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

export function parseConfig(env: NodeJS.ProcessEnv) {
  const key = env.NODE_ENV === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  const result = settings.safeParse(env);
  const db = database.safeParse(env[key]);
  if (!result.success || !db.success) {
    const invalid = result.error?.issues.map(issue => issue.path.join('.')) ?? [];
    if (!db.success) invalid.push(key);
    throw new Error(`Invalid configuration: ${[...new Set(invalid)].join(', ')}`);
  }
  return { ...result.data, DATABASE_URL: db.data };
}

export function loadConfig(env = process.env, file = '.env') {
  if (!existsSync(file)) return parseConfig(env);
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
  return parseConfig({ ...Object.fromEntries(entries), ...env });
}
