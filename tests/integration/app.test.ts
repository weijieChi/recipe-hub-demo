import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerApiRoute } from '../../src/shared/api/register-api-route.js';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/shared/logging/logger.js';

it('correlates HTTP errors and rotates JSON logs at UTC midnight without logging secrets', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'recipe-logs-'));
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-01T23:59:59Z'));
  const logger = createLogger('info', dir);
  const origin = 'http://localhost';
  const app = createApp({ logger, origin, register(api) {
    registerApiRoute(api, {
      method: 'post', path: '/api/failure', operationId: 'failure', summary: 'Failure',
      tags: ['Test'], auth: 'none', responses: { 204: { description: 'No content' } },
    }, () => { throw new Error('private-marker'); });
  } });
  const read = (day: string) => readFileSync(join(dir, `application-2026-01-${day}.log`), 'utf8');
  try {
    const response = await request(app).post('/api/failure?q=private-marker').set('Origin', origin)
      .set('Cookie', 'access_token=private-marker').set('Authorization', 'private-marker')
      .set('X-Request-Id', 'private-marker').send({ password: 'private-marker' }).expect(500);
    const id: unknown = response.headers['x-request-id'];
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    expect(response.body).toMatchObject({ requestId: id, code: 'INTERNAL_SERVER_ERROR' });
    expect(response.text).not.toContain('private-marker');
    await vi.waitFor(() => { expect(read('01')).toContain('http.request'); });
    const lines = read('01').trim().split(/\r?\n/);
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(JSON.parse(line)).toMatchObject({ requestId: id, timestamp: '2026-01-01T23:59:59.000Z' });
      expect(output).toHaveBeenCalledWith(line);
      expect(line).not.toContain('private-marker');
    }
    expect(JSON.parse(lines.at(-1) ?? '')).toMatchObject({
      method: 'POST', path: '/api/failure', status: 500,
    });
    expect(JSON.parse(lines.at(-1) ?? '')).toHaveProperty('durationMs', expect.any(Number));
    vi.setSystemTime(new Date('2026-01-02T00:00:00Z'));
    const missing = await request(app).get('/api/missing').expect(404).expect('Content-Type', /json/);
    const secondId: unknown = missing.headers['x-request-id'];
    expect(secondId).not.toBe(id);
    expect(missing.body).toMatchObject({ code: 'ROUTE_NOT_FOUND', requestId: secondId });
    await request(app).get('/missing').expect(404).expect('Content-Type', /text/);
    await vi.waitFor(() => { expect(read('02').trim().split(/\r?\n/)).toHaveLength(2); });
    const files = readdirSync(dir);
    expect(files.filter(name => name.endsWith('.log'))).toHaveLength(2);
    const audit = files.find(name => name.endsWith('audit.json'));
    expect(JSON.parse(readFileSync(join(dir, audit ?? ''), 'utf8')))
      .toMatchObject({ keep: { days: true, amount: 14 } });
  } finally {
    logger.close();
    vi.useRealTimers();
    output.mockRestore();
    rmSync(dir, { recursive: true, maxRetries: 5 });
  }
});
