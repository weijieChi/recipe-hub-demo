import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const snapshotPath = fileURLToPath(new URL('./seed-data/recipes.json', import.meta.url));
const text = z.string().trim().min(1).max(10000);
export const recipeSchema = z.strictObject({
  id: z.int().positive().max(0xffffffffffff),
  name: z.string().trim().min(1).max(160),
  ingredients: text,
  instructions: text,
  imageUrl: z.url({ protocol: /^https$/ }).max(2048).regex(/^https:\/\//i).nullable(),
});
export const snapshotSchema = z.array(recipeSchema).length(50).refine(rows =>
  rows.every((row, i) => row.id > (rows[i - 1]?.id ?? 0)));
export type Recipe = z.infer<typeof recipeSchema>;

export async function readSnapshot() {
  return snapshotSchema.parse(JSON.parse(await readFile(snapshotPath, 'utf8')));
}
