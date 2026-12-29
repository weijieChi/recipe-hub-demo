import { expect, it, vi } from 'vitest';
import request from 'supertest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { ApiError } from '../../src/shared/api/error.dto.js';
import { createApi, registerApiRoute } from '../../src/shared/api/register-api-route.js';

const origin = 'http://localhost:8080';
const logger = { info: vi.fn(), error: vi.fn() };
const base = {
  method: 'post', path: '/api/items/:id', operationId: 'createItem', tags: ['Test'],
  summary: 'Test contract', auth: 'none',
  request: {
    params: z.object({ id: z.uuid() }),
    query: z.object({ q: z.string().trim().optional() }),
    body: z.strictObject({ name: z.string().trim().min(1) }),
  },
  responses: { 201: { description: 'Created', schema: z.object({ name: z.string() }),
    headers: { Location: { description: 'Item', schema: { type: 'string' } } } } },
} as const;
const id = '550e8400-e29b-41d4-a716-446655440000';
const path = '/api/items/' + id;
const noContent = { 204: { description: 'Empty' } };

function fixture(origin = 'http://localhost:8080') {
  return createApp({ logger, origin,
    auth: {
      access: () => { throw new ApiError('AUTH_REQUIRED'); },
      refresh: () => { throw new ApiError('INVALID_REFRESH_TOKEN'); },
      'optional-access': (_req, _res, next) => { next(); },
    },
    register(api) {
      registerApiRoute(api, base, ({ params, query, body, res }) => {
        expect(params?.id).toBe(id);
        expect(query).not.toHaveProperty('extra');
        res.location(path);
        return { name: body?.name, privateValue: 'hidden' };
      });
      for (const auth of ['none', 'access', 'optional-access', 'refresh'] as const) {
        registerApiRoute(api, { ...base, auth, operationId: auth, path: '/api/' + auth,
          request: {}, responses: noContent }, () => undefined);
      }
      registerApiRoute(api, { ...base, method: 'get', request: {}, operationId: 'invalid',
        path: '/api/invalid' }, () => ({ name: 42 }));
    },
  });
}

it('matches the actual demo host without allowing cross-origin writes or trusting forwarded headers', async () => {
  const client = request(fixture('request-host'));
  for (const host of ['localhost:8080', '127.0.0.1:8080', '192.168.1.20:18080', 'recipe.local', '[::1]:8080']) {
    await client.post('/api/none').set('Host', host).set('Origin', 'http://' + host).expect(204);
    await client.post('/api/none').set('Host', host).set('Referer', 'http://' + host + '/recipes').expect(204);
  }
  for (const source of ['null', 'http://other.test', 'http://recipe.local:8081', 'https://recipe.local']) {
    await client.post('/api/none').set('Host', 'recipe.local').set('Origin', source)
      .set('X-Forwarded-Host', 'other.test').set('Referer', 'http://recipe.local/').expect(403);
  }
  await client.post('/api/none').set('Host', 'recipe.local').expect(403);
  await request(fixture()).post('/api/none').set('Host', 'recipe.local').set('Origin', 'http://recipe.local').expect(403);
});

it('validates body, params and known query fields and returns only whitelisted data', async () => {
  const client = request(fixture());
  const post = (url = path) => client.post(url).set('Origin', origin);
  await post(path + '?extra=1&q=a').send({ name: ' Alice ' }).expect(201)
    .expect('Location', path).expect('Cache-Control', 'no-store').expect({ name: 'Alice' });
  await post().send({ name: 'A', role: 'ADMIN' }).expect(400);
  await post(path + '?q=a&q=b').send({ name: 'A' }).expect(400);
  await post('/api/items/bad').send({ name: 'A' }).expect(400);
  await post().send('plain').expect(415);
  await post().type('json').send('{').expect(400);
  await post().send({ name: 'a'.repeat(256 * 1024) }).expect(413);
  const failure = await client.get('/api/invalid').expect(500);
  expect(failure.body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
  expect(failure.text).not.toContain('Zod');
});

it('requires exact origin, only falls back to Referer if absent, and handles empty responses', async () => {
  const client = request(fixture());
  const post = () => client.post('/api/none');
  for (const value of ['null', origin + '.invalid', 'https://localhost:8080', 'http://localhost']) {
    const result = await post().set('Origin', value).set('Referer', origin + '/').expect(403);
    expect(result.body).toMatchObject({ code: 'CSRF_FAILED' });
    expect(result.body).toHaveProperty('requestId', result.headers['x-request-id']);
  }
  await post().expect(403);
  await post().set('Referer', 'broken').expect(403);
  await post().set('Referer', origin + '/docs').expect(204, '');
  await client.post('/api/access').set('Origin', origin).expect(401);
  await client.post('/api/refresh').set('Origin', origin).expect(401);
  await client.post('/api/optional-access').set('Origin', origin).expect(204, '');
});

it('documents only the registered routes with matching security, errors and headers', async () => {
  const client = request(fixture());
  await client.get('/docs/').expect(200).expect('Content-Type', /html/);
  await client.get('/docs/swagger-ui-init.js').expect(200).expect(/createItem/);
  const doc: unknown = (await client.get('/openapi.json').expect(200)).body;
  expect(doc).toMatchObject({
    openapi: '3.1.0', servers: [{ url: '/' }],
    components: { securitySchemes: {
      Access: { in: 'cookie', name: 'access_token' }, Refresh: { in: 'cookie', name: 'refresh_token' },
    } },
    paths: {
      '/api/items/{id}': { post: { operationId: 'createItem', security: [],
        requestBody: { required: true }, responses: {
          201: { headers: { Location: { description: 'Item' } } },
          400: {}, 403: {}, 413: {}, 415: {}, 500: {},
        } } },
      '/api/access': { post: { security: [{ Access: [] }], responses: { 401: {} } } },
      '/api/refresh': { post: { security: [{ Refresh: [] }], responses: { 429: {} } } },
      '/api/optional-access': { post: { security: [{}, { Access: [] }] } },
    },
  });
  const paths = z.object({ paths: z.record(z.string(), z.unknown()) }).parse(doc).paths;
  expect(Object.keys(paths)).toHaveLength(6);
  expect(paths['/api/items/{id}']).toHaveProperty('post.parameters',
    expect.arrayContaining([expect.objectContaining({ in: 'path', name: 'id', required: true })]));
  expect(paths['/api/none']).not.toHaveProperty('post.responses.204.content');
  const clean = request(createApp({ logger, origin }));
  expect((await clean.get('/openapi.json')).body).toHaveProperty('paths', {});
  await clean.get('/docs/swagger-ui-init.js').expect(result => {
    expect(result.text).not.toContain('createItem');
  });
  await clean.post(path).expect(404);
});

it('limits by IP and operation per app', async () => {
  const app = () => request(createApp({ logger, origin, register(api) {
    registerApiRoute(api, { ...base, operationId: 'login', path: '/api/limit',
      request: {}, responses: noContent }, () => undefined);
  } }));
  const client = app();
  for (let i = 0; i < 10; i++) await client.post('/api/limit').set('Origin', origin).expect(204);
  const result = await client.post('/api/limit').set('Origin', origin).expect(429);
  expect(result.body).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
  await app().post('/api/limit').set('Origin', origin).expect(204);
});

it('rejects duplicate paths, operation IDs, invalid parameters and absent auth middleware', () => {
  const api = createApi(origin);
  const handler = () => undefined;
  registerApiRoute(api, base, handler);
  for (const patch of [
    { operationId: 'other' }, { path: '/api/new/:id' },
    { path: '/api/new/:wrong', operationId: 'new' }, { path: '/outside/:id', operationId: 'bad' },
  ]) {
    expect(() => { registerApiRoute(api, { ...base, ...patch }, handler); }).toThrow();
  }
  expect(() => { registerApiRoute(createApi(origin), { ...base, auth: 'access' }, handler); })
    .toThrow('Missing authentication');
  expect(() => {
    registerApiRoute(createApi(origin), { ...base, request: { params: z.object({ id: z.uuid().optional() }) } }, handler);
  }).toThrow('required');
});

it('matches fixed paths before UUID routes even if registered later', async () => {
  const app = createApp({ origin, logger, register(api) {
    registerApiRoute(api, base, () => ({ name: 'dynamic' }));
    registerApiRoute(api, { ...base, operationId: 'fixed', path: '/api/items/fixed',
      request: {}, responses: noContent }, () => undefined);
  } });
  await request(app).post('/api/items/fixed').set('Origin', origin).expect(204);
});
