import { ApiError } from '../../shared/api/error.dto.js';
import { registerApiRoute, type Api } from '../../shared/api/register-api-route.js';
import { authenticated } from '../auth/auth.api.routes.js';
import { recipePage, recipeParams } from '../recipes/recipes.dto.js';
import { favoriteQuery, favoriteState } from './favorites.dto.js';
import type { favoritesService } from './favorites.service.js';

/** 註冊已收藏、未收藏兩種清單與收藏狀態的新增及移除操作。 */
export function registerFavorites(api: Api, service: ReturnType<typeof favoritesService>) {
  for (const favorited of [true, false]) {
    registerApiRoute(api, {
      method: 'get', auth: 'access', tags: [favorited ? 'Favorites' : 'Recipes'],
      path: favorited ? '/api/favorites' : '/api/recipes/unfavorited',
      operationId: favorited ? 'listFavorites' : 'listUnfavoritedRecipes',
      summary: favorited ? '查詢已收藏食譜' : '查詢未收藏食譜',
      request: { query: favoriteQuery },
      responses: { 200: { description: '食譜列表', schema: recipePage } },
    }, ({ query, res }) => {
      if (!query) throw new ApiError('VALIDATION_ERROR');
      return service.list(authenticated(res).userId, query, favorited);
    });
  }
  for (const method of ['put', 'delete'] as const) {
    const add = method === 'put';
    registerApiRoute(api, {
      method, auth: 'access', tags: ['Favorites'], path: '/api/favorites/:recipeId',
      operationId: add ? 'addFavorite' : 'removeFavorite', summary: add ? '收藏食譜' : '取消收藏',
      request: { params: recipeParams },
      responses: { 200: { description: '收藏狀態', schema: favoriteState }, 404: { description: '找不到食譜' } },
    }, ({ params, res }) => {
      if (!params) throw new ApiError('VALIDATION_ERROR');
      return service.set(authenticated(res).userId, params.recipeId, add);
    });
  }
}
