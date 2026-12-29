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
    // 在同一交易更新雜湊、安全戳記及所有登入紀錄，避免只完成部分變更。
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
    // 刪除會員後由外鍵清除登入與收藏，食譜保留原作者 UUID。
    async remove(id: string, securityStamp: string) {
      const result = await db.user.deleteMany({ where: { id, securityStamp } });
      if (!result.count) throw new ApiError('INVALID_ACCESS_TOKEN');
    },
    byEmail: (email: string) => db.user.findUnique({ where: { email } }),
    // 由資料庫唯一約束處理同時註冊相同 Email 的競態，再轉成業務錯誤。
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
