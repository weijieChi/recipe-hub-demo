import { randomUUID } from 'node:crypto';
import type { PrismaClient, User } from '../../generated/prisma/client.js';
import { ApiError } from '../../shared/api/error.dto.js';

export function usersRepository(db: PrismaClient) {
  return {
    async current(id: string, securityStamp: string) {
      const user = await db.user.findUnique({ where: { id, securityStamp } });
      if (!user) throw new ApiError('INVALID_ACCESS_TOKEN');
      return user;
    },
    async changePassword(id: string, stamp: string, passwordHash: string) {
      await db.$transaction(async tx => {
        // Recheck the version after bcrypt and serialize with concurrent logins.
        const [user] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM users WHERE id = ${id}::uuid AND security_stamp = ${stamp}::uuid FOR UPDATE`;
        if (!user) throw new ApiError('INVALID_ACCESS_TOKEN');
        await tx.user.update({ where: { id }, data: { passwordHash, securityStamp: randomUUID() } });
        await tx.$executeRaw`
          UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ${id}::uuid AND revoked_at IS NULL`;
      });
    },
    async remove(id: string, securityStamp: string) {
      const result = await db.user.deleteMany({ where: { id, securityStamp } });
      if (!result.count) throw new ApiError('INVALID_ACCESS_TOKEN');
    },
    byEmail: (email: string) => db.user.findUnique({ where: { email } }),
    async register(data: Pick<User, 'name' | 'email' | 'passwordHash'>) {
      try {
        return await db.user.create({ data });
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'P2002') {
          throw new ApiError('EMAIL_ALREADY_EXISTS');
        }
        throw error;
      }
    },
  };
}
