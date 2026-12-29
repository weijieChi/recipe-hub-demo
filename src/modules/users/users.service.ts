import { compare, hash } from 'bcryptjs';
import { ApiError } from '../../shared/api/error.dto.js';
import { profile, type ChangePassword } from './users.dto.js';
import type { usersRepository } from './users.repository.js';

/** 處理本人資料及帳號異動，使用登入時的安全戳記辨識憑證版本。 */
export function usersService(users: ReturnType<typeof usersRepository>, rounds: number) {
  return {
    async getCurrentUser(id: string, stamp: string) {
      return profile(await users.current(id, stamp));
    },
    // 未設定本機密碼的帳號不能透過此流程設定第一組密碼；已有密碼時必須驗證舊密碼。
    async changePassword(id: string, stamp: string, { currentPassword, newPassword }: ChangePassword) {
      const { passwordHash } = await users.current(id, stamp);
      if (!passwordHash) throw new ApiError('INVALID_CREDENTIALS');
      if (!await compare(currentPassword, passwordHash)) throw new ApiError('INVALID_CURRENT_PASSWORD');
      await users.changePassword(id, stamp, await hash(newPassword, rounds));
    },
    deleteCurrentUser: (id: string, stamp: string) => users.remove(id, stamp),
  };
}
