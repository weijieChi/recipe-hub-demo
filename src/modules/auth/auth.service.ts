import { compare, hash } from 'bcryptjs';
import { profile } from '../users/users.dto.js';
import { ApiError } from '../../shared/api/error.dto.js';
import type { usersRepository } from '../users/users.repository.js';
import type { Login, Registration } from './auth.dto.js';
import type { refreshRepository } from './refresh-token.repository.js';
import { digest, issueAccess, newRefresh, verifyAccess } from './tokens.js';

/** 協調會員查詢、密碼比對與憑證管理，讓 HTTP 層只負責收送 Cookie。 */
export function authService(users: ReturnType<typeof usersRepository>, tokens: ReturnType<typeof refreshRepository>,
  secret: string, rounds: number) {
  return {
    // 產生含獨立鹽值的密碼雜湊，註冊成功後只回傳會員資料。
    async register({ email, name, password }: Registration) {
      return profile(await users.register({ email, name, passwordHash: await hash(password, rounds) }));
    },
    // 帳號不存在、未設定密碼及密碼錯誤都回傳相同錯誤，避免揭露帳號狀態。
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
    // 先驗證 JWT，再核對資料庫中的登入紀錄，讓登出或改密碼能立即撤銷權限。
    async access(raw: string | undefined) {
      if (!raw) throw new ApiError('AUTH_REQUIRED');
      return tokens.access(verifyAccess(raw, secret));
    },
    async requireRefresh(raw: string | undefined) {
      if (!raw || !await tokens.active(digest(raw))) throw new ApiError('INVALID_REFRESH_TOKEN');
      return raw;
    },
    // 依原有登入紀錄簽發新 JWT，保留原本的 Refresh Token 字串。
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
