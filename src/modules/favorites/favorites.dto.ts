import { z } from '../../shared/api/zod.js';
import { pageQuery } from '../recipes/recipes.dto.js';

export const favoriteQuery = pageQuery.loose().refine(query => query.sort === undefined);
export type FavoriteQuery = z.output<typeof pageQuery>;
export const favoriteState = z.strictObject({ recipeId: z.uuid(), isFavorited: z.boolean() })
  .openapi('FavoriteStateResponse');
