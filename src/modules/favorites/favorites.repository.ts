import type { PrismaClient } from '../../generated/prisma/client.js';
import { ApiError } from '../../shared/api/error.dto.js';

export function favoritesRepository(db: PrismaClient) {
  return {
    async set(userId: string, recipeId: string, enabled: boolean) {
      await db.$transaction(async tx => {
        const [member] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM users WHERE id = ${userId}::uuid FOR KEY SHARE`;
        if (!member) throw new ApiError('INVALID_ACCESS_TOKEN');
        const [recipe] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM recipes WHERE id = ${recipeId}::uuid FOR KEY SHARE`;
        if (!recipe) throw new ApiError('RECIPE_NOT_FOUND');
        if (enabled) {
          await tx.favorite.createMany({ data: [{ userId, recipeId }], skipDuplicates: true });
        } else {
          await tx.favorite.deleteMany({ where: { userId, recipeId } });
        }
      });
    },
  };
}
