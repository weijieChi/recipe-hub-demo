import { ApiError } from '../../shared/api/error.dto.js';
import type { ListQuery, RecipeInput } from './recipes.dto.js';
import type { recipesRepository } from './recipes.repository.js';

export function recipesService(repo: ReturnType<typeof recipesRepository>) {
  return {
    // 本人清單由伺服器指定作者及排序，查詢者身分也用於計算收藏狀態。
    async mine(query: Omit<ListQuery, 'sort'>, viewer: string) {
      const { items, total } = await repo.list({ ...query, sort: 'recent' }, viewer, undefined, viewer);
      return { items, total, totalPages: Math.ceil(total / query.pageSize) };
    },
    async list(query: ListQuery, viewer?: string) {
      const { items, total } = await repo.list(query, viewer);
      const { page, pageSize } = query;
      return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    },
    // 依作者與來源決定編輯權限，回應只提供操作旗標，不公開作者 UUID。
    async detail(id: string, viewer?: string) {
      const row = await repo.detail(id, viewer);
      if (!row) throw new ApiError('RECIPE_NOT_FOUND');
      const { createdById, source, createdAt, updatedAt, ...data } = row;
      const owner = source === 'user' && createdById === viewer;
      return { ...data, canEdit: owner, canDelete: owner,
        createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString() };
    },
    async create(author: string, input: RecipeInput) {
      const result = await repo.create(author, input);
      if (!result) throw new ApiError('INVALID_ACCESS_TOKEN');
      return result;
    },
    // 未知食譜和無權修改都回傳 404，避免透過寫入結果探查其他會員的資料。
    async update(id: string, author: string, input: RecipeInput) {
      const result = await repo.update(id, author, input);
      if (!result) throw new ApiError('RECIPE_NOT_FOUND');
      return result;
    },
    async remove(id: string, author: string) {
      if (!(await repo.remove(id, author)).count) throw new ApiError('RECIPE_NOT_FOUND');
    },
  };
}
