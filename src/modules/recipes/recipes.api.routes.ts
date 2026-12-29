import { ApiError } from '../../shared/api/error.dto.js';
import { registerApiRoute, type Api } from '../../shared/api/register-api-route.js';
import { accessContext, authenticated } from '../auth/auth.api.routes.js';
import { listQuery, recipeBody, recipeDetail, recipePage, recipeParams, savedRecipe } from './recipes.dto.js';
import type { recipesService } from './recipes.service.js';

/** 公開列表與詳情可依登入者顯示收藏狀態，新增、修改與刪除則要求有效身分。 */
export function registerRecipes(api: Api, service: ReturnType<typeof recipesService>) {
  const base = '/api/recipes';
  const item = base + '/:recipeId';
  const tags = ['Recipes'];
  const missing = { description: '找不到食譜' };
  registerApiRoute(api, {
    tags, method: 'get', path: base, operationId: 'listRecipes', summary: '搜尋與隨機推薦食譜',
    auth: 'optional-access', request: { query: listQuery },
    responses: { 200: { description: '食譜列表', schema: recipePage } },
  }, ({ query, res }) => {
    if (!query) throw new ApiError('VALIDATION_ERROR');
    return service.list(query, accessContext(res)?.userId);
  });
  registerApiRoute(api, {
    tags, method: 'get', path: item, operationId: 'getRecipe', summary: '查詢食譜',
    auth: 'optional-access', request: { params: recipeParams },
    responses: { 200: { description: '食譜詳情', schema: recipeDetail }, 404: missing },
  }, ({ params, res }) => {
    if (!params) throw new ApiError('VALIDATION_ERROR');
    return service.detail(params.recipeId, accessContext(res)?.userId);
  });
  registerApiRoute(api, {
    tags, method: 'post', path: base, operationId: 'createRecipe', summary: '建立食譜',
    auth: 'access', request: { body: recipeBody },
    responses: { 201: { description: '建立成功', schema: savedRecipe, headers: {
      Location: { description: '新食譜路徑', schema: { type: 'string' } },
    } } },
  }, async ({ body, res }) => {
    if (!body) throw new ApiError('VALIDATION_ERROR');
    const saved = await service.create(authenticated(res).userId, body);
    // 建立成功時透過 Location 標頭提供新食譜的 API 路徑。
    res.location(base + '/' + saved.id);
    return saved;
  });
  registerApiRoute(api, {
    tags, method: 'put', path: item, operationId: 'updateRecipe', summary: '完整更新本人食譜',
    auth: 'access', request: { params: recipeParams, body: recipeBody },
    responses: { 200: { description: '修改成功', schema: savedRecipe }, 404: missing },
  }, ({ params, body, res }) => {
    if (!params || !body) throw new ApiError('VALIDATION_ERROR');
    return service.update(params.recipeId, authenticated(res).userId, body);
  });
  registerApiRoute(api, {
    tags, method: 'delete', path: item, operationId: 'deleteRecipe', summary: '刪除本人食譜',
    auth: 'access', request: { params: recipeParams },
    responses: { 204: { description: '刪除成功' }, 404: missing },
  }, ({ params, res }) => {
    if (!params) throw new ApiError('VALIDATION_ERROR');
    return service.remove(params.recipeId, authenticated(res).userId);
  });
}
