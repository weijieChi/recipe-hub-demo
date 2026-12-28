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

export function issueAccess(secret: string, sub: string, rtid: string, securityStamp: string) {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + accessSeconds;
  const token = jwt.sign({ sub, rtid, securityStamp, iat, exp, jti: randomUUID() }, secret,
    { algorithm: 'HS256', issuer, audience });
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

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

export function newRefresh() {
  return randomBytes(32).toString('base64url');
}

export function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
