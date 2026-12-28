import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadConfig, parseConfig } from '../../src/config.js';

const env = {
  NODE_ENV: 'development',
  APP_ORIGIN: 'http://localhost:8080',
  DATABASE_URL: 'postgresql://localhost/recipehub',
  JWT_SECRET: 'x'.repeat(32),
};

it('uses defaults and never falls back to the development DB in tests', () => {
  expect(parseConfig(env)).toMatchObject({ PORT: 8080, BCRYPT_ROUNDS: 10, LOG_LEVEL: 'info' });
  const test = { ...env, NODE_ENV: 'test' };
  expect(() => parseConfig(test)).toThrow('TEST_DATABASE_URL');
  const url = 'postgresql://localhost/recipehub_test';
  expect(parseConfig({ ...test, TEST_DATABASE_URL: url }).DATABASE_URL).toBe(url);
});

it.each(['JWT_SECRET', 'DATABASE_URL', 'APP_ORIGIN', 'PORT', 'NODE_ENV', 'BCRYPT_ROUNDS', 'LOG_LEVEL'])(
  'reports only the invalid key %s', key => {
    expect(() => parseConfig({ ...env, [key]: 'private-value' }))
      .toThrow(new Error(`Invalid configuration: ${key}`));
  },
);

it('checks an optional local file before applying environment overrides', () => {
  const dir = mkdtempSync(join(tmpdir(), 'recipe-config-'));
  try {
    const file = join(dir, '.env');
    expect(loadConfig(env, file).PORT).toBe(8080);
    writeFileSync(file, '# local\nPORT="9000"\n');
    expect(loadConfig(env, file).PORT).toBe(9000);
    expect(loadConfig({ ...env, PORT: '8000' }, file).PORT).toBe(8000);
    for (const line of ['bad line', 'PORT=1\nPORT=2', 'PORT="123']) {
      writeFileSync(file, line);
      expect(() => loadConfig(env, file)).toThrow('Invalid .env format');
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});
