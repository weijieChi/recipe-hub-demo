import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ApiError } from '../../shared/api/error.dto.js';

export const accessSeconds = 600;
export const refreshSeconds = 3600;
export const extensionThreshold = 1200;
const issuer = 'recipehub';
const audience = 'recipehub-web';
const claims = z.strictObject({
  sub: z.uuid(), jti: z.uuid(), rtid: z.uuid(), securityStamp: z.uuid(),
  iss: z.literal(issuer), aud: z.literal(audience), iat: z.int().positive(), exp: z.int().positive(),
});
export type Claims = z.infer<typeof claims>;

/** 將會員、上游登入紀錄與憑證版本寫入 JWT，另產生本次簽發專用的識別碼。 */
export function issueAccess(secret: string, sub: string, rtid: string, securityStamp: string) {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + accessSeconds;
  const token = jwt.sign({ sub, rtid, securityStamp, iat, exp, jti: randomUUID() }, secret,
    { algorithm: 'HS256', issuer, audience });
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

/** 同時檢查簽章、發行者、接收者、欄位格式與有效期間。 */
export function verifyAccess(token: string, secret: string): Claims {
  try {
    const value = jwt.verify(token, secret, { algorithms: ['HS256'], issuer, audience });
    const data = claims.parse(value);
    if (data.exp - data.iat !== accessSeconds || data.iat > Math.floor(Date.now() / 1000)) {
      throw new Error('Invalid lifetime');
    }
    return data;
  } catch (error) {
    throw new ApiError(error instanceof jwt.TokenExpiredError ? 'ACCESS_TOKEN_EXPIRED' : 'INVALID_ACCESS_TOKEN');
  }
}

/** 用 32 個安全隨機位元組產生可放入 Cookie 的不透明憑證。 */
export function newRefresh() {
  return randomBytes(32).toString('base64url');
}

/** 以雜湊值查詢及儲存 Refresh Token，避免資料庫保留可直接登入的原文。 */
export function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
