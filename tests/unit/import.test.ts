import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { importRecipes } from '../../scripts/import-recipes.js';
import { readSnapshot, snapshotSchema } from '../../prisma/snapshot.js';
import { seedConfig, seedFailureReason, selectRecipes } from '../../prisma/seed.js';

it('explains seed failures without printing raw database errors', () => {
  expect(seedFailureReason(new Error('Nonempty database'))).toContain('已有資料');
  expect(seedFailureReason(new Error('Unknown marker'))).toContain('未知');
  expect(seedFailureReason(new Error('Database schema unavailable'))).toContain('db:migrate');
  expect(seedFailureReason(new Error('private-marker'))).not.toContain('private-marker');
});

it('accepts the PostgreSQL target only in the matching environment', () => {
  const env = { NODE_ENV: 'development', DATABASE_URL: 'postgresql://localhost/recipehub' };
  expect(seedConfig(env).target).toEqual({ database: 'recipehub' });
  const test = { ...env, NODE_ENV: 'test' };
  expect(() => seedConfig(test)).toThrow();
  expect(() => seedConfig({ ...test, TEST_DATABASE_URL: env.DATABASE_URL })).toThrow('Unexpected target');
  expect(seedConfig({ ...test, TEST_DATABASE_URL: env.DATABASE_URL + '_test' }).target)
    .toEqual({ database: 'recipehub_test' });
});

const records = Array.from({ length: 50 }, (_, i) => ({
  id: 50 - i, name: ' test ', ingredients: ['A', 'B'], instructions: ['1', '2'], userId: 12,
}));

it('validates the offline snapshot and reproducible sampling without replacement', async () => {
  const rows = await readSnapshot();
  expect(rows).toHaveLength(50);
  expect(snapshotSchema.safeParse([...rows.slice(1), rows[1]]).success).toBe(false);
  const selections = selectRecipes(rows);
  expect(selectRecipes(rows)).toEqual(selections);
  expect(selections).toHaveLength(4);
  for (const items of selections) expect(new Set(items.map(item => item.id)).size).toBe(5);
});

it('paginates, deduplicates, sorts and only replaces a valid snapshot after validation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'recipes-'));
  const path = join(dir, 'recipes.json');
  try {
    await writeFile(path, 'old');
    const invalid = [...records.slice(1), { ...records[0], image: 'http://example.test' }];
    const page = (recipes: unknown[]) => () => Promise.resolve({ skip: 0, total: recipes.length, recipes });
    for (const fetchPage of [page(invalid), page(records.slice(1)), () => Promise.reject(new Error('offline'))]) {
      await expect(importRecipes(fetchPage, path)).rejects.toThrow();
      expect(await readFile(path, 'utf8')).toBe('old');
    }
    const all = [records[0], ...records];
    await importRecipes(skip => Promise.resolve({ skip, total: all.length, recipes: all.slice(skip, skip + 25) }), path);
    const result = snapshotSchema.parse(JSON.parse(await readFile(path, 'utf8')));
    expect(result[0]).toEqual({ id: 1, name: 'test', ingredients: 'A\nB', instructions: '1\n2', imageUrl: null });
  } finally {
    await rm(dir, { recursive: true });
  }
});
