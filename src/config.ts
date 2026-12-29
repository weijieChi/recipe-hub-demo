import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { z } from 'zod';

const database = z.url({ protocol: /^postgres(ql)?$/ }).refine(value => {
  const url = URL.parse(value);
  return Boolean(url?.hostname && url.pathname.length > 1);
});

const settings = z.object({
  ORIGIN_MODE: z.enum(['fixed', 'request-host']).default('fixed'),
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.string().regex(/^\d+$/).default('8080').transform(Number).pipe(z.int().min(1).max(65535)),
  APP_ORIGIN: z.url({ protocol: /^https?$/ }).refine(value => URL.parse(value)?.origin === value),
  JWT_SECRET: z.string().refine(value => Buffer.byteLength(value.trim()) >= 32),
  BCRYPT_ROUNDS: z.string().regex(/^\d+$/).default('10').transform(Number).pipe(z.int().min(10).max(31)),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly']).default('info'),
});

/** 依執行模式選擇資料庫，測試模式只接受指定的獨立測試庫。 */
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

/** 驗證應用程式設定並套用預設值，發生錯誤時只列出欄位名稱。 */
export function parseConfig(env: NodeJS.ProcessEnv) {
  const result = settings.safeParse(env);
  if (!result.success) {
    const invalid = result.error.issues.map(issue => issue.path.join('.'));
    throw new Error(`Invalid configuration: ${[...new Set(invalid)].join(', ')}`);
  }
  return { ...result.data, ...parseDatabaseConfig(env) };
}

/** 逐行驗證可選的 .env，拒絕重複鍵，最後讓程序環境變數覆蓋檔案值。 */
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
  return { ...Object.fromEntries(entries), ...env };
}

/** 合併各來源後再驗證，確保啟動時使用的是通過檢查的最終設定。 */
export function loadConfig(env = process.env, file = '.env') {
  return parseConfig(loadEnvironment(env, file));
}
