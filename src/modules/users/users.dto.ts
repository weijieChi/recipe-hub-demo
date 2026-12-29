import type { User } from '../../generated/prisma/client.js';
import { z } from '../../shared/api/zod.js';

/** bcrypt 的長度上限以 UTF-8 位元組計算，避免多位元組文字在雜湊時被截斷。 */
export const password = z.string().min(1).refine(value => Buffer.byteLength(value) <= 72)
  .describe('非空，UTF-8 最多 72 bytes，不去除空白');
export const changePasswordBody = z.strictObject({ currentPassword: password, newPassword: password });
export type ChangePassword = z.infer<typeof changePasswordBody>;

export const currentUser = z.strictObject({
  id: z.uuid(), name: z.string(), email: z.email(), role: z.enum(['USER', 'ADMIN']),
  createdAt: z.iso.datetime(),
}).openapi('CurrentUserResponse');

/** 以白名單挑選可公開欄位，並將建立時間轉成 UTC ISO 8601 字串。 */
export function profile({ id, name, email, role, createdAt }: User) {
  return { id, name, email, role, createdAt: createdAt.toISOString() };
}
