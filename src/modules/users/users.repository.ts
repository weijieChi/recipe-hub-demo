import type { PrismaClient, User } from '../../generated/prisma/client.js';
import { ApiError } from '../../shared/api/error.dto.js';

export function usersRepository(db: PrismaClient) {
  return {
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
