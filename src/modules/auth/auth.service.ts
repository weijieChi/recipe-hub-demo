import { compare, hash } from 'bcryptjs';
import type { User } from '../../generated/prisma/client.js';
import { ApiError } from '../../shared/api/error.dto.js';
import type { usersRepository } from '../users/users.repository.js';
import type { Login, Registration } from './auth.dto.js';
import type { refreshRepository } from './refresh-token.repository.js';
import { digest, issueAccess, newRefresh, verifyAccess } from './tokens.js';

function profile({ id, name, email, role, createdAt }: User) {
  return { id, name, email, role, createdAt: createdAt.toISOString() };
}

export function authService(users: ReturnType<typeof usersRepository>, tokens: ReturnType<typeof refreshRepository>,
  secret: string, rounds: number) {
  return {
    async register({ email, name, password }: Registration) {
      return profile(await users.register({ email, name, passwordHash: await hash(password, rounds) }));
    },
    async login({ email, password }: Login) {
      const user = await users.byEmail(email);
      if (!user?.passwordHash || !await compare(password, user.passwordHash)) {
        throw new ApiError('INVALID_CREDENTIALS');
      }
      const refresh = newRefresh();
      const row = await tokens.create(user.id, user.securityStamp, digest(refresh));
      return { user: profile(user), refresh, remaining: row.remaining,
        access: issueAccess(secret, user.id, row.id, user.securityStamp) };
    },
    async access(raw: string | undefined) {
      if (!raw) throw new ApiError('AUTH_REQUIRED');
      return tokens.access(verifyAccess(raw, secret));
    },
    async requireRefresh(raw: string | undefined) {
      if (!raw || !await tokens.active(digest(raw))) throw new ApiError('INVALID_REFRESH_TOKEN');
      return raw;
    },
    async refresh(raw: string) {
      const row = await tokens.extend(digest(raw));
      return { access: issueAccess(secret, row.userId, row.id, row.stamp),
        remaining: row.extended ? row.remaining : undefined };
    },
    revoke: (raw: string) => tokens.revoke(digest(raw)),
    logoutAll: tokens.revokeAll,
  };
}

export type AuthService = ReturnType<typeof authService>;
