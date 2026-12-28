import { expect, it, vi } from 'vitest';
import { waitForDatabase } from '../../src/server.js';
import { testUrl, verifyDatabase } from '../db.js';

vi.mock('node:timers/promises', async importOriginal => ({
  ...await importOriginal<typeof import('node:timers/promises')>(),
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

const test = { NODE_ENV: 'test', TEST_DATABASE_URL: 'postgresql://localhost/recipehub_test' };

it('rejects missing, ambiguous or non-test database targets before migrations', () => {
  expect(testUrl(test)).toBe(test.TEST_DATABASE_URL);
  expect(() => testUrl({ ...test, NODE_ENV: 'development' })).toThrow();
  expect(() => testUrl({ NODE_ENV: 'test', DATABASE_URL: test.TEST_DATABASE_URL })).toThrow();
  for (const path of ['recipehub', 'recipehub_test?database=recipehub', 'recipehub_test_extra']) {
    expect(() => testUrl({ ...test, TEST_DATABASE_URL: 'postgresql://localhost/' + path })).toThrow();
  }
  expect(() => { verifyDatabase('recipehub'); }).toThrow();
  expect(() => { verifyDatabase(undefined); }).toThrow();
});

it('retries transient failures but stops after ten attempts', async () => {
  const logger = { info: vi.fn(), error: vi.fn() };
  const signal = new AbortController().signal;
  const check = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('offline'));
  await expect(waitForDatabase(check, logger, signal)).rejects.toThrow('Database not ready');
  expect(check).toHaveBeenCalledTimes(10);
  expect(logger.info).toHaveBeenCalledTimes(9);
  check.mockClear().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  await waitForDatabase(check, logger, signal);
  expect(check).toHaveBeenCalledTimes(2);
});
