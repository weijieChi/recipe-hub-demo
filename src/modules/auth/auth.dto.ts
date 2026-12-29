import { z } from '../../shared/api/zod.js';
import { password } from '../users/users.dto.js';

/** 正規化 Email，密碼則保留原始空白，以免改變實際比對內容。 */
export const loginBody = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254))
    .openapi({ format: 'email', maxLength: 254, description: '去除前後空白後轉為小寫' }),
  password,
});
export const registerBody = loginBody.extend({ name: z.string().trim().min(1).max(100) });
export type Login = z.infer<typeof loginBody>;
export type Registration = z.infer<typeof registerBody>;

export const refreshResponse = z.strictObject({ accessTokenExpiresAt: z.iso.datetime() });
/** 限定可對外顯示的憑證資訊，排除 Token 原文與會員安全戳記。 */
export const statusResponse = z.strictObject({
  type: z.literal('JWT'), jti: z.uuid(), issuedAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  valid: z.literal(true), upstreamRefreshTokenValid: z.literal(true), securityStampVerified: z.literal(true),
});
