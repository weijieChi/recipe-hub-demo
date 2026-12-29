import type { PrismaClient } from '../../generated/prisma/client.js';
import { ApiError } from '../../shared/api/error.dto.js';

export function favoritesRepository(db: PrismaClient) {
  return {
    // 先鎖定會員與食譜，避免操作期間目標被刪除；依會員和食譜的組合限定寫入範圍。
    async set(userId: string, recipeId: string, enabled: boolean) {
      await db.$transaction(async tx => {
        const [member] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM users WHERE id = ${userId}::uuid FOR KEY SHARE`;
        if (!member) throw new ApiError('INVALID_ACCESS_TOKEN');
        const [recipe] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM recipes WHERE id = ${recipeId}::uuid FOR KEY SHARE`;
        if (!recipe) throw new ApiError('RECIPE_NOT_FOUND');
        // 利用唯一約束忽略重複收藏，保留首次收藏時間。取消時允許原本就沒有紀錄。
        if (enabled) {
          await tx.favorite.createMany({ data: [{ userId, recipeId }], skipDuplicates: true });
        } else {
          await tx.favorite.deleteMany({ where: { userId, recipeId } });
        }
      });
    },
  };
}
