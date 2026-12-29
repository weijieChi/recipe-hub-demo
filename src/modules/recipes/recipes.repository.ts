import { Prisma, type PrismaClient, type Recipe } from '../../generated/prisma/client.js';
import type { ListQuery, RecipeInput, Summary } from './recipes.dto.js';

type Detail = Summary & Pick<Recipe, 'ingredients' | 'instructions' | 'createdAt' | 'updatedAt' | 'createdById' | 'source'>;

function fields(viewer?: string) {
  return Prisma.sql`r.id, r.name, r.image_url AS "imageUrl",
    CASE WHEN r.created_by_id IS NULL THEN '系統提供'
         ELSE COALESCE(u.name, '建立食譜的帳號已刪除') END AS "creatorName",
    EXISTS (SELECT 1 FROM favorites f WHERE f.recipe_id = r.id AND f.user_id = ${viewer ?? null}::uuid)
      AS "isFavorited"`;
}
const select = { id: true, name: true };

export function recipesRepository(db: PrismaClient) {
  return {
    async list({ page, pageSize, q, sort }: ListQuery, viewer?: string, favorited?: boolean, author?: string) {
      const join = favorited ? Prisma.sql`JOIN favorites fav ON fav.recipe_id = r.id AND fav.user_id = ${viewer}::uuid`
        : Prisma.empty;
      const search = q ? Prisma.sql`strpos(lower(r.name), lower(${q})) > 0` : Prisma.sql`TRUE`;
      const exclude = favorited === false ? Prisma.sql`AND NOT EXISTS (
        SELECT 1 FROM favorites f WHERE f.recipe_id = r.id AND f.user_id = ${viewer}::uuid)` : Prisma.empty;
      const owned = author ? Prisma.sql`AND r.created_by_id = ${author}::uuid AND r.source = 'user'` : Prisma.empty;
      const filter = Prisma.sql`WHERE ${search} ${exclude} ${owned}`;
      const order = favorited ? Prisma.sql`fav.created_at DESC, fav.id DESC`
        : sort === 'random' ? Prisma.sql`random()` : Prisma.sql`r.created_at DESC, r.id DESC`;
      const [counts, items] = await db.$transaction([
        db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM recipes r ${join} ${filter}`,
        db.$queryRaw<Summary[]>`SELECT ${fields(viewer)}
          FROM recipes r ${join} LEFT JOIN users u ON u.id = r.created_by_id ${filter}
          ORDER BY ${order} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      ], { isolationLevel: 'RepeatableRead' });
      return { items, total: counts[0]?.total ?? 0 };
    },
    async detail(id: string, viewer?: string) {
      const [row] = await db.$queryRaw<Detail[]>`SELECT ${fields(viewer)}, r.ingredients, r.instructions,
        r.created_at AS "createdAt", r.updated_at AS "updatedAt", r.created_by_id AS "createdById", r.source
        FROM recipes r LEFT JOIN users u ON u.id = r.created_by_id WHERE r.id = ${id}::uuid`;
      return row;
    },
    create(createdById: string, input: RecipeInput) {
      return db.$transaction(async tx => {
        // There is deliberately no author FK. Serialize creation with account deletion.
        const [author] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM users WHERE id = ${createdById}::uuid FOR KEY SHARE`;
        if (!author) return;
        return tx.recipe.create({ data: { ...input, source: 'user', createdById }, select });
      });
    },
    async update(id: string, createdById: string, input: RecipeInput) {
      const [row] = await db.recipe.updateManyAndReturn({
        where: { id, createdById, source: 'user' }, data: { ...input, imageUrl: input.imageUrl ?? null }, select,
      });
      return row;
    },
    remove(id: string, createdById: string) {
      return db.recipe.deleteMany({ where: { id, createdById, source: 'user' } });
    },
  };
}
