import { Router } from 'express';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { app, db, fixture, origin } from './auth.fixture.js';

it('renders guest navigation, validated queries, protected redirects and safe HTML errors', async () => {
  const client = request(app());
  const home = await client.get('/').expect(200);
  expect(home.text).toContain('隨機推薦');
  expect(home.text).toContain('href="/auth/login"');
  expect(home.text).not.toContain('href="/users/me"');
  await client.get('/?sort=random&page=2').expect(400);
  await client.get('/recipes/not-an-id').expect(400);
  await client.get('/recipes/new').expect(302).expect('Location', '/auth/login');
  await client.get('/missing').expect(404).expect('Content-Type', /html/);
  const pages = Router();
  pages.get('/failure', () => { throw new Error('private-marker'); });
  const failed = await request(createApp({ origin, pages, logger: { info: vi.fn(), error: vi.fn() } }))
    .get('/failure').expect(500);
  expect(failed.text).toContain('500');
  expect(failed.text).not.toContain('private-marker');
});

it('renders only owned recipes, escapes multiline text and forbids edits by other members', async () => {
  const { server, a } = await fixture();
  const other = await fixture();
  const client = request(server);
  const recipe = await db.recipe.create({ data: { source: 'user', createdById: a.claims.sub,
    name: '<script>alert(1)</script>', ingredients: 'a\nb', instructions: '</textarea><script>bad()</script>' } });
  const path = '/recipes/' + recipe.id;
  try {
    const detail = await client.get(path).expect(200);
    expect(detail.text).toContain('&lt;script&gt;');
    expect(detail.text).toContain('a\nb');
    expect(detail.text).toContain('沒有圖片');
    const edit = await client.get(path + '/edit').set('Cookie', a.cookie).expect(200);
    expect(edit.text).not.toContain('<script>bad()');
    await client.get(path + '/edit').set('Cookie', other.a.cookie).expect(404);
    const mine = await client.get('/recipes/mine').set('Cookie', a.cookie).expect(200);
    expect(mine.text).toContain(path + '/edit');
    const theirs = await client.get('/recipes/mine').set('Cookie', other.a.cookie).expect(200);
    expect(theirs.text).not.toContain(recipe.id);
    await client.get('/auth/login').set('Cookie', a.cookie).expect(302).expect('Location', '/');
  } finally {
    await db.recipe.delete({ where: { id: recipe.id } });
  }
});

it('renders status without secrets and requests client-side recovery without extending sessions on GET', async () => {
  const { server, a } = await fixture();
  const client = request(server);
  const where = { id: a.claims.rtid };
  await db.$executeRaw`UPDATE refresh_tokens SET expires_at = NOW() + INTERVAL '5 minutes'
    WHERE id = ${where.id}::uuid`;
  const before = await db.refreshToken.findUniqueOrThrow({ where });
  const status = await client.get('/auth/status').set('Cookie', a.cookie).expect(200);
  expect(status.text).toContain(a.claims.jti);
  for (const secret of [a.access, a.refresh, a.claims.securityStamp, before.tokenHash]) {
    expect(status.text.includes(secret)).toBe(false);
  }
  const cookie = 'access_token=invalid; refresh_token=' + a.refresh;
  for (const path of ['/', '/users/me']) {
    const response = await client.get(path).set('Cookie', cookie).expect(200);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.text).toContain(path === '/' ? 'data-restore="public"' : 'data-restore="private"');
    expect(response.text.includes(a.refresh)).toBe(false);
  }
  const after = await db.refreshToken.findUniqueOrThrow({ where });
  expect(after.expiresAt).toEqual(before.expiresAt);
});
