import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { compare, getRounds } from 'bcryptjs';
import { expect, it } from 'vitest';
import { migrateTestDatabase } from '../db.js';
import { needsSeed, prepareSeed, writeSeed, type Target } from '../../prisma/seed.js';
import { checkSchema } from '../../src/shared/db/prisma.js';

it('initializes once, rolls back failures and preserves subsequent edits', async () => {
  if (existsSync('.env')) loadEnvFile();
  const db = await migrateTestDatabase();
  const target: Target = { database: 'recipehub_test', fresh: true };
  const rollback = new Error('rollback test fixtures');
  try {
    await checkSchema(db);
    const data = await prepareSeed();
    const second = await prepareSeed();
    expect(second.users.map(u => u.id)).toEqual(data.users.map(u => u.id));
    expect(second.member).toEqual(data.member);
    expect(new Set(data.users.map(u => u.securityStamp)).size).toBe(4);
    expect(new Set(data.users.map(u => u.passwordHash)).size).toBe(4);
    for (const user of data.users) {
      const hash = user.passwordHash ?? '';
      expect(getRounds(hash)).toBe(10);
      expect(await compare('12345', hash)).toBe(true);
    }
    await expect(db.$transaction(async tx => {
      // Never clear existing data. All changes including the schema comment roll back.
      expect(await needsSeed(tx, target)).toBe(true);
      await expect(needsSeed(tx, { ...target, fresh: false })).rejects.toThrow('not confirmed');
      await expect(needsSeed(tx, { ...target, database: 'recipehub' })).rejects.toThrow('Unexpected');
      await tx.$executeRaw`SAVEPOINT initial`;
      await tx.$executeRaw`COMMENT ON SCHEMA public IS 'unrecognized'`;
      await expect(needsSeed(tx, target)).rejects.toThrow('Unknown marker');
      await tx.$executeRaw`ROLLBACK TO initial`;
      await tx.user.create({ data: { email: 'fixture@example.test', name: 'fixture' } });
      await expect(needsSeed(tx, target)).rejects.toThrow('Nonempty');
      await tx.$executeRaw`ROLLBACK TO initial`;
      await expect(writeSeed(tx, target, { ...data, member: data.member.slice(1) })).rejects.toThrow('count mismatch');
      await tx.$executeRaw`ROLLBACK TO initial`;
      expect(await needsSeed(tx, target)).toBe(true);
      expect(await writeSeed(tx, target, data)).toBe(true);
      await tx.$executeRaw`ROLLBACK TO initial`;
      expect(await needsSeed(tx, target)).toBe(true);
      expect(await writeSeed(tx, target, data)).toBe(true);
      const users = await tx.user.findMany({ orderBy: { name: 'asc' } });
      expect(users.map(u => u.name)).toEqual(['admin', 'alice', 'bob', 'charlie']);
      expect(users.map(u => u.role)).toEqual(['ADMIN', 'USER', 'USER', 'USER']);
      for (const user of users) {
        expect(user.email).toBe(user.name + '@example.test');
        expect(await tx.recipe.count({ where: { createdById: user.id, source: 'user', sourceId: null } })).toBe(5);
      }
      const [admin, alice] = users;
      if (!admin || !alice) throw new Error('Missing users');
      const item = await tx.recipe.findFirstOrThrow({ where: { createdById: admin.id } });
      await tx.favorite.create({ data: { recipeId: item.id, userId: admin.id } });
      await tx.recipe.update({ where: { id: item.id }, data: { name: 'Edited' } });
      await tx.user.delete({ where: { id: alice.id } });
      await tx.recipe.deleteMany({ where: { createdById: alice.id } });
      expect(await writeSeed(tx, target, second)).toBe(false);
      expect(await tx.user.count()).toBe(3);
      expect(await tx.recipe.count()).toBe(65);
      expect(await tx.favorite.count()).toBe(1);
      expect((await tx.recipe.findUniqueOrThrow({ where: { id: item.id } })).name).toBe('Edited');
      const current = await tx.user.findUniqueOrThrow({ where: { id: admin.id } });
      expect(current.passwordHash === admin.passwordHash && current.securityStamp === admin.securityStamp).toBe(true);
      await tx.$executeRaw`ROLLBACK TO initial`;
      await tx.$executeRaw`COMMENT ON SCHEMA public IS 'recipehub.seed.v1.completed'`;
      expect(await needsSeed(tx, target)).toBe(false);
      throw rollback;
    }, { timeout: 20000 })).rejects.toBe(rollback);
    expect(await needsSeed(db, target)).toBe(true);
  } finally {
    await db.$disconnect();
  }
}, 90000);
