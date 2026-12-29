import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, expect, it } from 'vitest';
import { db, fixture, origin } from './auth.fixture.js';

const base = '/api/favorites';
const missing = '/api/recipes/unfavorited';
const key = randomUUID();

async function recipe(index: number) {
  return db.recipe.create({ data: {
    source: 'seed', name: key + ' Tea ' + String(index), ingredients: 'water', instructions: 'boil',
    createdAt: new Date(Date.UTC(2026, 0, index)),
  } });
}
afterEach(async () => {
  await db.recipe.deleteMany({ where: { name: { startsWith: key } } });
});

it('keeps one favorite under concurrent PUT and removes only the caller’s entry', async () => {
  const { server, a } = await fixture();
  const other = await fixture();
  const client = request(server);
  const { id } = await recipe(1);
  const path = base + '/' + id;
  const add = (cookie: string) => client.put(path).set('Origin', origin).set('Cookie', cookie).expect(200);
  const results = await Promise.all(Array.from({ length: 5 }, () => add(a.cookie)));
  for (const result of results) expect(result.body).toEqual({ recipeId: id, isFavorited: true });
  const where = { recipeId: id };
  const before = await db.favorite.findMany({ where });
  expect(before).toHaveLength(1);
  await add(a.cookie);
  expect(await db.favorite.findMany({ where })).toEqual(before);
  await add(other.a.cookie);
  for (let i = 0; i < 2; i++) {
    const result = await client.delete(path).set('Origin', origin).set('Cookie', a.cookie).expect(200);
    expect(result.body).toEqual({ recipeId: id, isFavorited: false });
  }
  expect(await db.favorite.findMany({ where, select: { userId: true } })).toEqual([{ userId: other.a.claims.sub }]);
  const detail = await client.get('/api/recipes/' + id).set('Cookie', a.cookie).expect(200);
  expect(detail.body).toMatchObject({ isFavorited: false });
});

it('filters and paginates both lists for the viewer using the correct timestamps', async () => {
  const { server, a } = await fixture();
  const other = await fixture();
  const client = request(server);
  const [first, second, third, fourth] = await Promise.all([recipe(1), recipe(2), recipe(3), recipe(4)]);
  await db.favorite.createMany({ data: [
    { userId: a.claims.sub, recipeId: first.id, createdAt: new Date('2026-02-02T00:00:00Z') },
    { userId: a.claims.sub, recipeId: second.id, createdAt: new Date('2026-02-01T00:00:00Z') },
    { userId: other.a.claims.sub, recipeId: fourth.id },
  ] });
  for (const path of [base, missing]) {
    const list = () => client.get(path).set('Cookie', a.cookie);
    await client.get(path).expect(401);
    await list().query({ sort: 'recent' }).expect(400);
    await list().query({ page: 0 }).expect(400);
    const expected = path === base ? [first, second] : [fourth, third];
    for (const [i, item] of expected.entries()) {
      const response = await list().query({ q: ' ' + key + ' TEA ', pageSize: 1, page: i + 1,
        userId: other.a.claims.sub }).expect(200);
      expect(response.body).toMatchObject({ total: 2, totalPages: 2, page: i + 1, pageSize: 1,
        items: [{ id: item.id, isFavorited: path === base }] });
    }
    const empty = await list().query({ q: key + ' absent' }).expect(200);
    expect(empty.body).toEqual({ page: 1, pageSize: 12, total: 0, totalPages: 0, items: [] });
  }
});

it('requires access and origin and distinguishes invalid IDs from missing recipes', async () => {
  const { server, a } = await fixture();
  const client = request(server);
  const path = base + '/' + randomUUID();
  for (const method of ['put', 'delete'] as const) {
    await client[method](path).set('Origin', origin).expect(401);
    await client[method](path).set('Cookie', a.cookie).expect(403);
    await client[method](base + '/invalid').set('Cookie', a.cookie).set('Origin', origin).expect(400);
    const res = await client[method](path).set('Cookie', a.cookie).set('Origin', origin).expect(404);
    expect(res.body).toMatchObject({ code: 'RECIPE_NOT_FOUND', requestId: res.headers['x-request-id'] });
  }
});
