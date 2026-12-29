import assert from 'node:assert/strict';
import { argv, env } from 'node:process';

const [, , phase, key] = argv;
const origin = env.APP_ORIGIN;
const host = 'http://127.0.0.1:8080';
let cookie = '';
async function http(path, method = 'GET', body, expected = 200) {
  const response = await globalThis.fetch(host + path, { method,
    headers: { origin, cookie, ...(body && { 'content-type': 'application/json' }) },
    body: JSON.stringify(body) });
  assert.equal(response.status, expected, method + ' ' + path);
  if (path === '/api/auth/login') {
    cookie = response.headers.getSetCookie().map(line => line.split(';')[0]).join('; ');
    assert.ok(cookie.includes('access_token=') && cookie.includes('refresh_token='));
  }
  if (response.status === 204) return;
  if (response.headers.get('content-type')?.includes('application/json')) return response.json();
  return response.text();
}
await http('/healthz');
assert.match(await http('/'), /RecipeHub/);
assert.match(await http('/docs/'), /Swagger UI/);
const spec = await http('/openapi.json');
assert.equal(Object.values(spec.paths).flatMap(ops => Object.keys(ops)).length, 18);
const credentials = { email: key + '@example.test', password: key };
if (phase === 'create') await http('/api/auth/register', 'POST', { name: 'Smoke', ...credentials }, 201);
await http('/api/auth/login', 'POST', credentials);
if (phase === 'create') {
  const input = { name: key, ingredients: 'water', instructions: 'boil' };
  const saved = await http('/api/recipes', 'POST', input, 201);
  await http('/api/recipes/' + saved.id, 'PUT', { ...input, name: key + ' edited' });
  await http('/api/favorites/' + saved.id, 'PUT');
  const removed = await http('/api/recipes', 'POST', input, 201);
  await http('/api/recipes/' + removed.id, 'DELETE', undefined, 204);
}
const list = await http('/api/recipes?q=' + key);
assert.equal(list.total, 1);
assert.equal(list.items[0].name, key + ' edited');
assert.equal(list.items[0].isFavorited, true);
assert.equal((await http('/api/favorites?q=' + key)).total, 1);
assert.match(await http('/recipes/mine'), /edited/);
await http('/api/auth/logout', 'POST', undefined, 204);
