import type { recipesRepository } from '../recipes/recipes.repository.js';
import type { FavoriteQuery } from './favorites.dto.js';
import type { favoritesRepository } from './favorites.repository.js';

export function favoritesService(favorites: ReturnType<typeof favoritesRepository>,
  recipes: ReturnType<typeof recipesRepository>) {
  return {
    async list(userId: string, { q, page, pageSize }: FavoriteQuery, favorited: boolean) {
      const { items, total } = await recipes.list({ q, page, pageSize, sort: 'recent' }, userId, favorited);
      return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    },
    async set(userId: string, recipeId: string, isFavorited: boolean) {
      await favorites.set(userId, recipeId, isFavorited);
      return { recipeId, isFavorited };
    },
  };
}
