import type { recipesRepository } from '../recipes/recipes.repository.js';
import type { FavoriteQuery } from './favorites.dto.js';
import type { favoritesRepository } from './favorites.repository.js';

export function favoritesService(favorites: ReturnType<typeof favoritesRepository>,
  recipes: ReturnType<typeof recipesRepository>) {
  return {
    // 沿用食譜查詢與分頁格式，依登入會員篩選收藏狀態。
    async list(userId: string, { q, page, pageSize }: FavoriteQuery, favorited: boolean) {
      const { items, total } = await recipes.list({ q, page, pageSize, sort: 'recent' }, userId, favorited);
      return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    },
    // 寫入成功後回傳目標狀態，讓前端直接更新該道食譜的收藏按鈕。
    async set(userId: string, recipeId: string, isFavorited: boolean) {
      await favorites.set(userId, recipeId, isFavorited);
      return { recipeId, isFavorited };
    },
  };
}
