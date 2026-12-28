import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { ApiError } from '../../shared/api/error.dto.js';
import { extensionThreshold, refreshSeconds, type Claims } from './tokens.js';

type Active = { id: string; userId: string; stamp: string; remaining: number };

export async function activeRefresh(db: Prisma.TransactionClient, hash: string) {
  const [row] = await db.$queryRaw<Active[]>`
    SELECT t.id, t.user_id AS "userId", u.security_stamp AS stamp,
      FLOOR(EXTRACT(EPOCH FROM t.expires_at - clock_timestamp()))::int AS remaining
    FROM refresh_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash = ${hash} AND t.revoked_at IS NULL AND t.expires_at > CURRENT_TIMESTAMP(3)`;
  return row;
}

export async function extendRefresh(tx: Prisma.TransactionClient, hash: string) {
  const updated = await tx.$executeRaw`
    UPDATE refresh_tokens SET expires_at = CURRENT_TIMESTAMP(3) + ${refreshSeconds} * INTERVAL '1 second'
    WHERE token_hash = ${hash} AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)
      AND expires_at < CURRENT_TIMESTAMP(3) + ${extensionThreshold} * INTERVAL '1 second'`;
  const row = await activeRefresh(tx, hash);
  if (!row) throw new ApiError('INVALID_REFRESH_TOKEN');
  return { ...row, extended: updated === 1 };
}

export function refreshRepository(db: PrismaClient) {
  return {
    async create(userId: string, stamp: string, hash: string) {
      return db.$transaction(async tx => {
        const [user] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM users WHERE id = ${userId}::uuid AND security_stamp = ${stamp}::uuid FOR UPDATE`;
        if (!user) throw new ApiError('INVALID_CREDENTIALS');
        const [row] = await tx.$queryRaw<{ id: string; remaining: number }[]>`
          INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at)
          VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${hash}, CURRENT_TIMESTAMP(3) + ${refreshSeconds} * INTERVAL '1 second')
          RETURNING id, FLOOR(EXTRACT(EPOCH FROM expires_at - clock_timestamp()))::int AS remaining`;
        if (!row) throw new Error('Refresh insert failed');
        return row;
      });
    },
    async access(claims: Claims) {
      const [user] = await db.$queryRaw<{ role: 'ADMIN' | 'USER' }[]>`
        SELECT u.role::text AS role FROM users u JOIN refresh_tokens t ON t.user_id = u.id
        WHERE t.id = ${claims.rtid}::uuid AND u.id = ${claims.sub}::uuid
          AND u.security_stamp = ${claims.securityStamp}::uuid AND t.revoked_at IS NULL AND t.expires_at > CURRENT_TIMESTAMP(3)`;
      if (!user) throw new ApiError('INVALID_ACCESS_TOKEN');
      return { userId: claims.sub, role: user.role, rtid: claims.rtid, claims };
    },
    active: (hash: string) => activeRefresh(db, hash),
    extend: (hash: string) => db.$transaction(tx => extendRefresh(tx, hash)),
    revoke: (hash: string) => db.$executeRaw`
      UPDATE refresh_tokens SET revoked_at = NOW()
      WHERE token_hash = ${hash} AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)`,
    revokeAll: (id: string) => db.$executeRaw`
      UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ${id}::uuid AND revoked_at IS NULL`,
  };
}
