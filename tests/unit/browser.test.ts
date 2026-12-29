import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const source = readFileSync('public/site.js', 'utf8');

function browser(handler: (url: string) => Response | Promise<Response>, restore?: string, restored = false) {
  const notice = { textContent: '', hidden: true };
  const location = { replace: vi.fn(), reload: vi.fn(), assign: vi.fn() };
  const history = { state: { restored }, replaceState: vi.fn() };
  const alert = vi.fn();
  const fetch = vi.fn((url: string) => Promise.resolve(handler(url)));
  const document = {
    body: { dataset: { restore } }, addEventListener: vi.fn(),
    querySelectorAll: () => [], querySelector: (name: string) => name === '#notice' ? notice : {},
  };
  const context = { document, location, history, alert, fetch };
  runInNewContext(source, context);
  function execute(code: string): Promise<unknown> {
    const value: unknown = runInNewContext(code, context);
    return Promise.resolve(value);
  }
  return { location, alert, fetch, history, execute };
}

const expired = () => Response.json({ code: 'ACCESS_TOKEN_EXPIRED', message: 'expired' }, { status: 401 });

it('shares one refresh and retries each protected request at most once', async () => {
  let refreshed = false;
  const client = browser(async url => {
    if (url === '/api/auth/refresh') {
      await new Promise(resolve => setTimeout(resolve, 10));
      refreshed = true;
      return Response.json({});
    }
    return refreshed ? Response.json({ ok: true }) : expired();
  });
  await Promise.all([client.execute("api('/one', 'PUT')"), client.execute("api('/two', 'DELETE')")]);
  expect(client.fetch.mock.calls.map(([url]) => url)).toEqual(['/api/one', '/api/two', '/api/auth/refresh',
    '/api/one', '/api/two']);
  const invalid = browser(url => url === '/api/auth/refresh' ? Response.json({}) : expired());
  await expect(invalid.execute("api('/one','PUT')")).rejects.toThrow('expired');
  expect(invalid.fetch).toHaveBeenCalledTimes(3);
  expect(invalid.location.replace).toHaveBeenCalledWith('/auth/login');
});

it('does not refresh invalid credentials and distinguishes conflict from duplicate email', async () => {
  for (const code of ['INVALID_CREDENTIALS', 'EMAIL_ALREADY_EXISTS', 'RELOGIN_REQUIRED']) {
    const client = browser(() => Response.json({ code, message: 'failed' }, { status: code === 'INVALID_CREDENTIALS' ? 401 : 409 }));
    await expect(client.execute(code === 'INVALID_CREDENTIALS' ? "finish('/users/me/password','PATCH',{})"
      : "api('/auth/register','POST',{},false)")).rejects.toThrow('failed');
    expect(client.fetch).toHaveBeenCalledTimes(1);
    if (code === 'RELOGIN_REQUIRED') {
      expect(client.alert).toHaveBeenCalledWith('操作衝突，即將登出該裝置');
      expect(client.location.replace).toHaveBeenCalledWith('/auth/login');
    } else expect(client.location.replace).not.toHaveBeenCalled();
  }
});

it('keeps public visitors on refresh failure and avoids reload loops', async () => {
  const guest = browser(expired, 'public');
  await guest.execute('refreshing');
  expect(guest.location.reload).not.toHaveBeenCalled();
  expect(guest.location.replace).not.toHaveBeenCalled();
  const protectedPage = browser(expired, 'private');
  await protectedPage.execute('refreshing');
  expect(protectedPage.location.replace).toHaveBeenCalledWith('/auth/login');
  const retry = browser(expired, 'private', true);
  expect(retry.fetch).not.toHaveBeenCalled();
  expect(retry.location.replace).toHaveBeenCalledWith('/auth/login');
});

it('waits for an active refresh before logout and blocks further refreshes', async () => {
  const client = browser(() => new Response(null, { status: 204 }));
  await client.execute("Promise.all([refresh(), finish('/auth/logout','POST')])");
  await client.execute('refresh()');
  expect(client.fetch.mock.calls.map(([url]) => url)).toEqual(['/api/auth/refresh', '/api/auth/logout']);
});
