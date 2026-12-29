import { z } from '../../shared/api/zod.js';

const text = (max: number) => z.string().trim().min(1).max(max).refine(s => !s.includes('\0'));
const image = z.url({ protocol: /^https$/ }).max(2048).regex(/^https:\/\//i).nullable();
/** 建立與完整更新共用輸入規則，拒絕由用戶端指定作者或資料來源。 */
export const recipeBody = z.strictObject({
  name: text(160), ingredients: text(10000), instructions: text(10000), imageUrl: image.optional(),
});
export type RecipeInput = z.output<typeof recipeBody>;
export const recipeParams = z.object({ recipeId: z.uuid() });
// 先檢查查詢字串只含數字，再轉成有上下限的整數，避免接受小數或科學記號。
function positive(max: number, fallback: number) {
  return z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(1).max(max)).default(fallback)
    .openapi({ type: 'integer', minimum: 1, maximum: max, default: fallback });
}
export const pageQuery = z.object({
  q: z.string().trim().max(160).refine(s => !s.includes('\0')).optional(),
  page: positive(10000, 1), pageSize: positive(50, 12),
});
/** 隨機推薦每次重新抽樣，因此只接受第一頁。 */
export const listQuery = pageQuery.extend({
  sort: z.enum(['recent', 'random']).default('recent').describe('random 僅支援第一頁'),
}).refine(query => query.sort !== 'random' || query.page === 1);
export type ListQuery = z.output<typeof listQuery>;

export const savedRecipe = z.strictObject({ id: z.uuid(), name: z.string() });
const summary = savedRecipe.extend({ imageUrl: image, creatorName: z.string(), isFavorited: z.boolean() });
export type Summary = z.output<typeof summary>;
export const recipeDetail = summary.extend({
  ingredients: z.string(), instructions: z.string(), canEdit: z.boolean(), canDelete: z.boolean(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}).openapi('RecipeDetailResponse');
export const recipePage = z.strictObject({
  items: z.array(summary), page: z.int(), pageSize: z.int(), total: z.int(), totalPages: z.int(),
}).openapi('RecipePageResponse');
