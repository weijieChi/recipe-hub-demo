import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { z } from 'zod';
import { recipeSchema, snapshotPath, snapshotSchema, type Recipe } from '../prisma/snapshot.js';
import { createLogger } from '../src/shared/logging/logger.js';

// 將外部食材和步驟陣列轉成多行純文字，與會員輸入使用相同格式。
const lines = z.array(z.string()).transform(items => items.join('\n'));
const raw = z.object({
  id: z.int().positive(), name: z.string(), ingredients: lines, instructions: lines,
  image: z.string().nullish(),
}).transform(({ image, ...item }) => ({ ...item, imageUrl: image ?? null })).pipe(recipeSchema);
const page = z.object({ recipes: z.array(z.unknown()), total: z.int().nonnegative(), skip: z.int().nonnegative() });

async function fetchPage(skip: number): Promise<unknown> {
  const response = await fetch(`https://dummyjson.com/recipes?limit=50&skip=${String(skip)}`,
    { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('DummyJSON unavailable');
  return response.json();
}

/** 分頁收集通過驗證的食譜，按來源編號去重，集滿後才更新離線快照。 */
export async function importRecipes(getPage = fetchPage, path = snapshotPath) {
  const rows = new Map<number, Recipe>();
  let skip = 0;
  while (rows.size < 50) {
    const data = page.parse(await getPage(skip));
    if (data.skip !== skip || !data.recipes.length) break;
    for (const record of data.recipes) {
      const result = raw.safeParse(record);
      if (result.success) rows.set(result.data.id, result.data);
    }
    skip += data.recipes.length;
    if (skip >= data.total) break;
  }
  const snapshot = snapshotSchema.parse([...rows.values()].sort((a,b) => a.id - b.id).slice(0, 50));
  await mkdir(dirname(path), { recursive: true });
  // 先寫入同目錄暫存檔，成功後再替換，避免中斷時破壞既有快照。
  const temporary = path + '.' + randomUUID();
  try {
    await writeFile(temporary, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

if (import.meta.main) {
  const logger = createLogger('info');
  try {
    await importRecipes();
    logger.info('import.completed', { count: 50 });
  } catch (error) {
    logger.error('import.failed', { type: error instanceof Error ? error.name : 'unknown' });
    process.exitCode = 1;
  } finally {
    logger.end();
  }
}
