import { compare, hash } from 'bcryptjs';
import { ApiError } from '../../shared/api/error.dto.js';
import { profile, type ChangePassword } from './users.dto.js';
import type { usersRepository } from './users.repository.js';

export function usersService(users: ReturnType<typeof usersRepository>, rounds: number) {
  return {
    async getCurrentUser(id: string, stamp: string) {
      return profile(await users.current(id, stamp));
    },
    async changePassword(id: string, stamp: string, { currentPassword, newPassword }: ChangePassword) {
      const { passwordHash } = await users.current(id, stamp);
      if (!passwordHash) throw new ApiError('INVALID_CREDENTIALS');
      if (!await compare(currentPassword, passwordHash)) throw new ApiError('INVALID_CURRENT_PASSWORD');
      await users.changePassword(id, stamp, await hash(newPassword, rounds));
    },
    deleteCurrentUser: (id: string, stamp: string) => users.remove(id, stamp),
  };
}
