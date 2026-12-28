import { z } from '../../shared/api/zod.js';

const password = z.string().min(1).refine(value => Buffer.byteLength(value) <= 72)
  .describe('非空，UTF-8 最多 72 bytes，不去除空白');
export const loginBody = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254))
    .openapi({ format: 'email', maxLength: 254, description: '去除前後空白後轉為小寫' }),
  password,
});
export const registerBody = loginBody.extend({ name: z.string().trim().min(1).max(100) });
export type Login = z.infer<typeof loginBody>;
export type Registration = z.infer<typeof registerBody>;

export const currentUser = z.strictObject({
  id: z.uuid(), name: z.string(), email: z.email(), role: z.enum(['USER', 'ADMIN']),
  createdAt: z.iso.datetime(),
}).openapi('CurrentUserResponse');
export const refreshResponse = z.strictObject({ accessTokenExpiresAt: z.iso.datetime() });
export const statusResponse = z.strictObject({
  type: z.literal('JWT'), jti: z.uuid(), issuedAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  valid: z.literal(true), upstreamRefreshTokenValid: z.literal(true), securityStampVerified: z.literal(true),
});
