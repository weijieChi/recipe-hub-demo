import { z } from '../../shared/api/zod.js';
import { pageQuery } from '../recipes/recipes.dto.js';

/** 收藏清單使用固定排序，明確拒絕 sort；服務層只取搜尋及分頁欄位。 */
export const favoriteQuery = pageQuery.loose().refine(query => query.sort === undefined);
export type FavoriteQuery = z.output<typeof pageQuery>;
export const favoriteState = z.strictObject({ recipeId: z.uuid(), isFavorited: z.boolean() })
  .openapi('FavoriteStateResponse');
