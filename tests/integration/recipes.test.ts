import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, expect, it } from 'vitest';
import { recipePage, savedRecipe } from '../../src/modules/recipes/recipes.dto.js';
import { app, db, fixture, origin, post } from './auth.fixture.js';

const base = '/api/recipes';
const key = randomUUID();
const input = { name: key + ' Tea', ingredients: '水\n茶', instructions: '煮水\n泡茶' };
const imageUrl = 'https://example.test/tea.jpg';
afterEach(async () => {
  await db.recipe.deleteMany({ where: { name: { startsWith: key } } });
});

it('registers the five operations and rejects ambiguous or invalid queries', async () => {
  const client = request(app());
  const doc = await client.get('/openapi.json').expect(200);
  expect(doc.body).toMatchObject({ paths: {
    [base]: { get: { operationId: 'listRecipes', security: [{}, { Access: [] }] },
      post: { operationId: 'createRecipe', responses: { 201: { headers: { Location: { schema: { type: 'string' } } } } } } },
    [base + '/{recipeId}']: { get: { operationId: 'getRecipe' }, put: { operationId: 'updateRecipe' },
      delete: { operationId: 'deleteRecipe' } },
  } });
  for (const query of ['sort=random&page=2', 'sort=bad', 'page=1&page=2', 'page=', 'page=0', 'page=-1',
    'page=1.5', 'page=1e2', 'page=10001', 'pageSize=51', 'q=' + 'a'.repeat(161)]) {
    await client.get(base + '?' + query).expect(400);
  }
  await client.get(base + '/bad').expect(400);
  await client.get(base + '/' + randomUUID()).expect(404);
});

it('orders ties, searches literally and samples distinct recipes with viewer-specific favorites', async () => {
  const { server, a } = await fixture();
  const client = request(server);
  const ids = Array.from({ length: 14 }, () => randomUUID()).sort().reverse();
  await db.recipe.createMany({ data: ids.map((id, i) => ({
    ...input, id, source: i === 0 ? 'dummyjson' : 'seed', sourceId: i === 0 ? id : null,
    name: input.name + (i === 0 ? '%_' : 'xy'), createdAt: new Date('2026-01-01T00:00:00.000Z'),
  })) });
  await db.favorite.createMany({ data: ids.slice(0, 7).map(recipeId => ({ recipeId, userId: a.claims.sub })) });
  async function list(query: string, cookie = '') {
    const res = await client.get(base).query({ q: ' ' + key + ' tea ', ignored: 'ok' }).query(query)
      .set('Cookie', cookie).expect(200);
    return recipePage.parse(res.body);
  }
  const recent = await list('');
  expect(recent).toMatchObject({ total: 14, totalPages: 2, pageSize: 12, page: 1 });
  expect(recent.items.map(r => r.id)).toEqual(ids.slice(0, 12));
  expect(recent.items.every(r => !r.isFavorited && r.creatorName === '系統提供')).toBe(true);
  expect((await list('page=2')).items.map(r => r.id)).toEqual(ids.slice(12));
  expect(await list('page=3')).toMatchObject({ total: 14, items: [] });
  for (const cookie of ['', 'access_token=invalid', a.cookie]) {
    const sample = await list('sort=random', cookie);
    expect(new Set(sample.items.map(r => r.id)).size).toBe(12);
    for (const item of sample.items) {
      expect(item.isFavorited).toBe(cookie === a.cookie && ids.slice(0, 7).some(id => id === item.id));
    }
  }
  const literal = await client.get(base).query({ q: input.name + '%_' }).set('Cookie', a.cookie).expect(200);
  expect(literal.body).toMatchObject({ total: 1, items: [{ id: ids[0], isFavorited: true }] });
  const empty = await client.get(base).query({ q: key + "' OR true --" }).expect(200);
  expect(empty.body).toMatchObject({ total: 0, totalPages: 0, items: [] });
});

it('validates multiline text, HTTPS and server-owned fields on writes', async () => {
  const { server, a } = await fixture();
  const client = request(server);
  const create = () => client.post(base).set('Origin', origin).set('Cookie', a.cookie);
  await client.post(base).set('Origin', origin).send(input).expect(401);
  await client.post(base).set('Cookie', a.cookie).send(input).expect(403);
  for (const fields of [{ name: ' ' }, { ingredients: [] }, { instructions: 'a'.repeat(10001) },
    { ingredients: '  ' }, { source: 'seed' }, { createdById: a.claims.sub }, { imageUrl: '' },
    { imageUrl: 'http://example.test' }, { imageUrl: imageUrl + 'a'.repeat(2048) }]) {
    await create().send({ ...input, ...fields }).expect(400);
  }
  const result = await create().send(input).expect(201);
  expect(await db.recipe.findUnique({ where: { id: savedRecipe.parse(result.body).id } }))
    .toMatchObject({ imageUrl: null, source: 'user', sourceId: null, createdById: a.claims.sub });
});

it('restricts writes to the owner, preserves favorites on replacement and cascades on delete', async () => {
  const { server, a } = await fixture();
  const other = await fixture();
  const client = request(server);
  const userId = other.a.claims.sub;
  await db.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
  const result = await client.post(base).set('Origin', origin).set('Cookie', a.cookie)
    .send({ ...input, imageUrl, ingredients: '  ' + input.ingredients + '  ' }).expect(201);
  const { id } = savedRecipe.parse(result.body);
  const path = base + '/' + id;
  expect(result.headers.location).toBe(path);
  const before = await db.recipe.findUniqueOrThrow({ where: { id } });
  await db.favorite.create({ data: { userId, recipeId: id } });
  const guest = await client.get(path).expect(200);
  expect(guest.body).toEqual({ ...input, id, imageUrl, creatorName: 'tester', canEdit: false, canDelete: false,
    isFavorited: false, createdAt: before.createdAt.toISOString(), updatedAt: before.updatedAt.toISOString() });
  const owner = await client.get(path).set('Cookie', a.cookie).expect(200);
  expect(owner.body).toMatchObject({ canEdit: true, canDelete: true });
  const admin = await client.get(path).set('Cookie', other.a.cookie).expect(200);
  expect(admin.body).toMatchObject({ canEdit: false, canDelete: false, isFavorited: true });
  const system = await db.recipe.create({ data: { ...input, source: 'seed' } });
  for (const target of [path, base + '/' + system.id, base + '/' + randomUUID()]) {
    await client.put(target).set('Origin', origin).set('Cookie', other.a.cookie).send(input).expect(404);
    await client.delete(target).set('Origin', origin).set('Cookie', other.a.cookie).expect(404);
  }
  const update = () => client.put(path).set('Origin', origin).set('Cookie', a.cookie);
  await update().send({ ...input, source: 'user' }).expect(400);
  await update().send({ name: input.name }).expect(400);
  await client.put(path).set('Origin', origin).send(input).expect(401);
  const changed = { name: key + ' new', ingredients: 'milk', instructions: 'mix' };
  const saved = await update().send(changed).expect(200);
  expect(saved.body).toEqual({ id, name: changed.name });
  const after = await db.recipe.findUniqueOrThrow({ where: { id } });
  expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  expect(after).toEqual({ ...before, ...changed, imageUrl: null, updatedAt: after.updatedAt });
  await update().send({ ...input, imageUrl }).expect(200);
  await update().send({ ...input, imageUrl: null }).expect(200);
  expect(await db.favorite.count({ where: { recipeId: id } })).toBe(1);
  await client.delete(path).set('Origin', origin).set('Cookie', a.cookie).expect(204, '');
  expect(await db.favorite.count({ where: { recipeId: id } })).toBe(0);
  await client.get(path).expect(404);
  await client.get(base + '/' + system.id).expect(200);
});

it('keeps deleted authors visible and prevents re-registration from inheriting ownership', async () => {
  const { server, a, credentials, login } = await fixture();
  const client = request(server);
  const item = await db.recipe.create({ data: { ...input, source: 'user', createdById: a.claims.sub } });
  await client.delete('/api/users/me').set('Origin', origin).set('Cookie', a.cookie).expect(204);
  await post(server, 'register').send({ ...credentials, name: 'again' }).expect(201);
  const next = await login();
  const path = base + '/' + item.id;
  const detail = await client.get(path).set('Cookie', next.cookie).expect(200);
  expect(detail.body).toMatchObject({ creatorName: '建立食譜的帳號已刪除', canEdit: false, canDelete: false });
  await client.put(path).set('Origin', origin).set('Cookie', next.cookie).send(input).expect(404);
  await client.delete(path).set('Origin', origin).set('Cookie', next.cookie).expect(404);
});

it('rejects creation when deletion wins after access authentication', async () => {
  const { server, a } = await fixture();
  const pending = await db.$transaction(async tx => {
    await tx.user.delete({ where: { id: a.claims.sub } });
    const attempt = request(server).post(base).set('Origin', origin).set('Cookie', a.cookie).send(input).then(r => r.status);
    for (let i = 0; i < 100; i++) {
      const [row] = await tx.$queryRaw<{ waiting: boolean }[]>`
        SELECT EXISTS (SELECT FROM pg_locks WHERE NOT granted
          AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS waiting`;
      if (row?.waiting) return { attempt, waited: true };
      await tx.$executeRaw`SELECT pg_sleep(0.01)`;
    }
    return { attempt, waited: false };
  });
  expect(await pending.attempt).toBe(401);
  expect(pending.waited).toBe(true);
  expect(await db.recipe.count({ where: { name: input.name } })).toBe(0);
});
