import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { accountHttpFixture, accountOrigin, deferred } from './account-test-support';

const demoEnv = { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: 'http://127.0.0.1:4180' };
const cookieOf = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];

test('untrusted API/auth traffic does not allocate stored sessions or cookies', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close());
  for (const headers of [{}, { cookie: 'luojia_session_4781=forged' }]) {
    for (const [url, status] of [['/api/missing', 404], ['/auth/missing', 404], ['/api/portal/v1/repos', 401], ['/auth/callback?state=wrong&code=fake', 400]] as const) {
      const r = await f.app.inject({ url, headers });
      assert.equal(r.statusCode, status, r.body); assert.equal(r.headers['set-cookie'], undefined, url);
      assert.equal(r.headers['cache-control'], 'no-store, private');
    }
    const r = await f.app.inject({ method: 'POST', url: '/auth/logout', headers: { ...headers, origin: accountOrigin, 'x-csrf-token': '' } });
    assert.equal(r.statusCode, 403); assert.equal(r.headers['set-cookie'], undefined);
  }
  assert.equal(f.calls.length, 0);
});

test('more than the original session capacity of invalid requests cannot block bootstrap', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close());
  let cookies = 0, unexpected = 0;
  for (let n = 0; n < 20_001; n++) {
    const r = await f.app.inject('/api/missing');
    if (r.headers['set-cookie']) cookies++;
    if (r.statusCode !== 404) unexpected++;
  }
  const begin = await f.app.inject('/auth/login');
  assert.equal(cookies, 0); assert.equal(unexpected, 0); assert.equal(begin.statusCode, 302, begin.body);
  assert.equal(f.calls.length, 0);
});

test('anonymous bootstrap has a short cookie lifetime; authenticated sessions retain eight hours', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close());
  for (const request of [{ url: '/api/portal/v1/me' }, { method: 'HEAD' as const, url: '/api/portal/v1/me' }, { url: '/auth/login' }]) {
    const r = await f.app.inject(request); assert.match(String(r.headers['set-cookie']), /Max-Age=600(?:;|$)/);
  }
  const actor = await f.login();
  const me = await f.app.inject({ url: '/api/portal/v1/me', headers: actor });
  assert.equal(me.statusCode, 200); assert.equal(me.json().user.login, 'alice');
  const sessions = await f.app.inject({ url: '/api/portal/v1/account/sessions', headers: actor });
  const current = sessions.json().items.find((s: any) => s.current);
  assert.equal(Date.parse(current.expiresAt) - Date.parse(current.createdAt), 8 * 60 * 60 * 1000);
});

test('anonymous allocation is rate bounded, ignores forwarded headers and leaves authenticated access/logout usable', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const f = await accountHttpFixture(); t.after(() => f.app.close()); const actor = await f.login();
  for (let n = 0; n < 59; n++) assert.equal((await f.app.inject('/api/portal/v1/me')).statusCode, 200);
  for (const headers of [{}, { 'x-forwarded-for': '192.0.2.55' }, { 'x-forwarded-for': '198.51.100.66' }]) {
    const r = await f.app.inject({ url: '/auth/login', headers });
    assert.equal(r.statusCode, 429); assert.match(String(r.headers['retry-after']), /^[1-9]\d*$/); assert.equal(r.headers['set-cookie'], undefined);
  }
  assert.equal((await f.app.inject({ url: '/api/portal/v1/me', headers: actor })).json().user.login, 'alice');
  const logout = await f.app.inject({ method: 'POST', url: '/auth/logout', headers: actor });
  assert.equal(logout.statusCode, 200, logout.body); assert.equal(logout.json().user, null);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/account/profile', headers: actor })).statusCode, 401);
  t.mock.timers.tick(100);
  assert.equal((await f.app.inject('/auth/login')).statusCode, 302);
});

test('anonymous quota cannot consume all slots and expired anonymous cookies are not reusable', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const app = await createApp({ env: demoEnv, staticRoot: false }); t.after(() => app.close());
  const first = await app.inject('/api/portal/v1/me'), oldCookie = cookieOf(first);
  for (let n = 1; n < 2000; n++) {
    t.mock.timers.tick(100);
    assert.equal((await app.inject('/api/portal/v1/me')).statusCode, 200);
  }
  t.mock.timers.tick(100);
  const full = await app.inject('/api/portal/v1/me'); assert.equal(full.statusCode, 429); assert.equal(full.headers['set-cookie'], undefined);
  t.mock.timers.tick(600_000);
  const renewed = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: oldCookie } });
  assert.equal(renewed.statusCode, 200); assert.notEqual(cookieOf(renewed), oldCookie); assert.match(String(renewed.headers['set-cookie']), /Max-Age=600(?:;|$)/);
});

test('anonymous limits are independent per application, not a claimed distributed limiter', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const a = await accountHttpFixture(), b = await accountHttpFixture(); t.after(async () => { await a.app.close(); await b.app.close(); });
  for (let n = 0; n < 60; n++) assert.equal((await a.app.inject('/auth/login')).statusCode, 302);
  assert.equal((await a.app.inject('/auth/login')).statusCode, 429);
  assert.equal((await b.app.inject('/auth/login')).statusCode, 302);
});

test('bad OAuth state does not consume the legitimate pending login', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close());
  const start = await f.app.inject('/auth/login'), cookie = cookieOf(start), state = new URL(String(start.headers.location)).searchParams.get('state');
  const bad = await f.app.inject({ url: '/auth/callback?code=alice-probe&state=wrong', headers: { cookie } });
  assert.equal(bad.statusCode, 400); assert.equal(f.calls.length, 0);
  const good = await f.app.inject({ url: '/auth/callback?code=alice-probe&state=' + state, headers: { cookie } });
  assert.equal(good.statusCode, 302, good.body);
});

test('failed browser OAuth returns to the portal login screen without echoing callback data', async t => {
  const f = await accountHttpFixture();
  t.after(() => f.app.close());
  const result = await f.app.inject({
    url: '/auth/callback?code=private-callback-code&state=wrong&error=access_denied',
    headers: { accept: 'text/html,application/xhtml+xml', 'sec-fetch-mode': 'navigate' },
  });
  assert.equal(result.statusCode, 302);
  assert.equal(result.headers.location, '/login?auth=interrupted');
  assert.equal(result.headers['cache-control'], 'no-store, private');
  assert.equal(result.headers['set-cookie'], undefined);
  assert.equal(result.body.includes('private-callback-code'), false);
  assert.equal(f.calls.length, 0);
});

test('a newer OAuth login invalidates a previously started exchange before cookie delivery', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close());
  const start = await f.app.inject('/auth/login'), cookie = cookieOf(start), state = new URL(String(start.headers.location)).searchParams.get('state');
  const entered = deferred(), resume = deferred(); t.after(() => resume.resolve());
  let paused = false; f.controls.userRead = async () => { if (!paused) { paused = true; entered.resolve(); await resume.promise; } };
  const old = f.app.inject({ url: '/auth/callback?code=alice-probe&state=' + state, headers: { cookie } }).then(r => r);
  await entered.promise;
  const newer = await f.app.inject({ url: '/auth/login', headers: { cookie } }); assert.equal(newer.statusCode, 302);
  resume.resolve(); const result = await old;
  assert.equal(result.statusCode, 401, result.body); assert.equal(result.headers['set-cookie'], undefined);
  const current = await f.app.inject({ url: '/auth/callback?code=bob-probe&state=' + new URL(String(newer.headers.location)).searchParams.get('state'), headers: { cookie } });
  assert.equal(current.statusCode, 302, current.body);
  const me = await f.app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookieOf(current) } }); assert.equal(me.json().user.login, 'bob');
});

test('duplicate OAuth callbacks exchange at most once and cannot issue a second cookie', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close());
  const start = await f.app.inject('/auth/login'), cookie = cookieOf(start), state = new URL(String(start.headers.location)).searchParams.get('state');
  const entered = deferred(), resume = deferred(); t.after(() => resume.resolve());
  f.controls.userRead = async () => { entered.resolve(); await resume.promise; };
  const url = '/auth/callback?code=alice-once&state=' + state;
  const first = f.app.inject({ url, headers: { cookie } }).then(r => r); await entered.promise;
  const duplicate = await f.app.inject({ url, headers: { cookie } });
  resume.resolve(); const result = await first;
  assert.equal(duplicate.statusCode, 400); assert.equal(duplicate.headers['set-cookie'], undefined);
  assert.equal(result.statusCode, 302, result.body);
  assert.equal(f.calls.filter(c => c === 'POST /login/oauth/access_token').length, 1);
  const replay = await f.app.inject({ url, headers: { cookie } }); assert.equal(replay.statusCode, 400); assert.equal(replay.headers['set-cookie'], undefined);
});

test('malformed callbacks never dispatch or consume valid state, and errors do not expose credentials', async t => {
  const f = await accountHttpFixture(); t.after(() => f.app.close());
  const start = await f.app.inject('/auth/login'), cookie = cookieOf(start), state = new URL(String(start.headers.location)).searchParams.get('state');
  for (const suffix of ['state=wrong&code=alice-private-code', 'state=' + state, 'state=' + state + '&code=a&code=b', 'state=' + state + '&state=wrong&code=a', 'state=' + state + '&code=a&error=private-error']) {
    const r = await f.app.inject({ url: '/auth/callback?' + suffix, headers: { cookie } });
    assert.equal(r.statusCode, 400); assert.equal(r.headers['set-cookie'], undefined);
    for (const secret of [state!, 'alice-private-code', 'private-error', 'fixture']) assert.equal(r.body.includes(secret), false);
  }
  assert.equal(f.calls.length, 0);
  const r = await f.app.inject({ url: '/auth/callback?state=' + state + '&code=alice-valid', headers: { cookie } }); assert.equal(r.statusCode, 302, r.body);
});

test('an exchange completing at the anonymous expiry boundary cannot authenticate', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const f = await accountHttpFixture(); t.after(() => f.app.close());
  const start = await f.app.inject('/auth/login'), cookie = cookieOf(start), state = new URL(String(start.headers.location)).searchParams.get('state');
  const entered = deferred(), resume = deferred(); t.after(() => resume.resolve());
  f.controls.userRead = async () => { entered.resolve(); await resume.promise; };
  const pending = f.app.inject({ url: '/auth/callback?code=alice-expired&state=' + state, headers: { cookie } }).then(r => r); await entered.promise;
  t.mock.timers.tick(600_000); resume.resolve(); const r = await pending;
  assert.equal(r.statusCode, 401); assert.equal(r.headers['set-cookie'], undefined);
});

test('full anonymous quota does not prevent logout or evict another authenticated user', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const f = await accountHttpFixture(); t.after(() => f.app.close()); const actor = await f.login(), other = await f.login('bob');
  for (let n = 0; n < 2000; n++) { t.mock.timers.tick(100); assert.equal((await f.app.inject('/api/portal/v1/me')).statusCode, 200); }
  assert.equal((await f.app.inject('/api/portal/v1/me')).statusCode, 429);
  const r = await f.app.inject({ method: 'POST', url: '/auth/logout', headers: actor });
  assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().user, null); assert.match(String(r.headers['set-cookie']), /Max-Age=600(?:;|$)/);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/account/profile', headers: actor })).statusCode, 401);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/account/profile', headers: other })).statusCode, 200);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookieOf(r) } })).statusCode, 200);
});

test('OAuth upstream failures keep error bodies private and do not permit consumed state replay', async t => {
  const secrets = ['private-client-secret', 'private-upstream-token', 'private-code', 'C:/private/session.sqlite', 'private-verifier'];
  let calls = 0;
  const app = await createApp({ staticRoot: false, env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: accountOrigin, GITEA_URL: 'http://localhost:4780', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: secrets[0] }, fetch: async () => { calls++; throw Error(secrets.join(' ')); } });
  t.after(() => app.close());
  const start = await app.inject('/auth/login'), cookie = cookieOf(start), state = new URL(String(start.headers.location)).searchParams.get('state');
  const url = '/auth/callback?state=' + state + '&code=private-code';
  const failure = await app.inject({ url, headers: { cookie } });
  assert.equal(failure.statusCode, 502, failure.body); assert.equal(failure.headers['set-cookie'], undefined); assert.equal(failure.headers['cache-control'], 'no-store, private');
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } }); assert.equal(me.json().user, null);
  for (const secret of [...secrets, state!]) { assert.equal(failure.body.includes(secret), false); assert.equal(me.body.includes(secret), false); }
  const replay = await app.inject({ url, headers: { cookie } }); assert.equal(replay.statusCode, 400); assert.equal(calls, 1);
});

test('HTTPS bootstrap retains secure cookie attributes without granting access through that cookie', async t => {
  const f = await accountHttpFixture({ PORTAL_ORIGIN: 'https://portal.example.invalid' }); t.after(() => f.app.close());
  const r = await f.app.inject('/api/portal/v1/me'), header = String(r.headers['set-cookie']);
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(header.includes(attribute));
  assert.doesNotMatch(header, /Domain=/i);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/account/profile', headers: { cookie: cookieOf(r) } })).statusCode, 401);
});

test('private downloads retain authentication/path validation and authenticated binary delivery', async t => {
  const app = await createApp({ env: demoEnv, staticRoot: false }); t.after(() => app.close());
  const anonymous = await app.inject('/api/portal/v1/me');
  const actor = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookieOf(anonymous), origin: demoEnv.PORTAL_ORIGIN, 'x-csrf-token': anonymous.json().csrfToken }, payload: { login: 'lin' } });
  const headers = { cookie: cookieOf(actor) }, tree = (await app.inject({ url: '/api/portal/v1/repos/1/tree?ref=main', headers })).json();
  const url = '/api/portal/v1/repos/1/download?commit=' + tree.commitSha + '&path=docs/sample.bin';
  const denied = await app.inject(url); assert.equal(denied.statusCode, 401); assert.equal(denied.headers['set-cookie'], undefined);
  const file = await app.inject({ url, headers }); assert.equal(file.statusCode, 200); assert.equal(file.headers['content-type'], 'application/octet-stream'); assert.equal(file.headers['cache-control'], 'no-store, private');
  const traversal = await app.inject({ url: '/api/portal/v1/repos/1/download?commit=' + tree.commitSha + '&path=..%2F.env', headers }); assert.equal(traversal.statusCode, 400);
});
