import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { gameZip } from '../tests/fixtures/pages-zip';
import { accountHttpFixture, accountOrigin } from './account-test-support';

const origin = 'http://127.0.0.1:4180', pagesOrigin = 'http://127.0.0.1:4182';
const api = '/api/portal/v1/pages-agent', site = api + '/sites/1';
const cookieOf = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
async function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const env = { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, PAGES_ORIGIN: pagesOrigin, WEB_PAGES_AGENT_ENABLED: 'true', MAINTENANCE_MODE: 'false' };
  const app = await createApp({ staticRoot: false, pagesListen: false, env });
  t.after(() => app.close());
  async function login(login = 'lin') {
    const before = await app.inject('/api/portal/v1/me');
    const after = await app.inject({ method: 'POST', url: '/auth/demo', headers: { origin, cookie: cookieOf(before), 'x-csrf-token': before.json().csrfToken }, payload: { login } });
    assert.equal(after.statusCode, 200, after.body);
    return { origin, cookie: cookieOf(after), 'x-csrf-token': after.json().csrfToken };
  }
  const post = (path: string, payload: Record<string, unknown>, headers = {}) => app.inject({ method: 'POST', url: api + path, headers, payload });
  const start = async (repositoryId = 1) => {
    const r = await post('/device/start', { repositoryId });
    assert.equal(r.statusCode, 201, r.body); assert.equal(r.headers['set-cookie'], undefined);
    return r.json();
  };
  async function connect(headers: Awaited<ReturnType<typeof login>>) {
    const { userCode, deviceCode } = await start();
    const bound = await post('/device/bind', { userCode }, headers);
    assert.equal(bound.statusCode, 200, bound.body);
    const redeemed = await post('/device/token', { deviceCode });
    assert.equal(redeemed.statusCode, 200, redeemed.body);
    return { authorization: `Bearer ${redeemed.json().accessToken}` };
  }
  const upload = (headers: Record<string, string>, body: Buffer, query: Record<string, string> = {}, format = 'html') => app.inject({ method: 'POST', url: site + '/upload/' + format,
    headers: { ...headers, 'content-type': 'application/octet-stream' }, query: { confirmPublic: 'true', expectedActiveId: 'none', expectedSourceRevision: 'none', ...query }, payload: body });
  return { app, env, login, post, start, connect, upload };
}

test('pairing separates browser confirmation and device redemption, with one-time use and session revocation', async t => {
  const f = await fixture(t), browser = await f.login(), { userCode, deviceCode, verificationUri } = await f.start();
  assert.equal(verificationUri, origin + '/sites/agent-connect');
  assert.equal((await f.post('/device/token', { deviceCode: userCode })).statusCode, 400);
  assert.equal((await f.post('/device/token', { deviceCode })).json().status, 'pending');
  assert.equal((await f.post('/device/token', { deviceCode })).statusCode, 429);
  assert.equal((await f.post('/device/bind', { userCode })).statusCode, 403);
  assert.equal((await f.post('/device/preview', { userCode }, browser)).json().repositoryName, 'luojia-lab/luojia-campus-guide');
  const bound = await f.post('/device/bind', { userCode }, browser);
  assert.equal(bound.statusCode, 200, bound.body); assert.doesNotMatch(bound.body, /deviceCode|accessToken/);
  assert.notEqual((await f.post('/device/bind', { userCode }, browser)).statusCode, 200);
  t.mock.timers.tick(5_000);
  const redeemed = await f.post('/device/token', { deviceCode });
  assert.equal(redeemed.statusCode, 200, redeemed.body);
  assert.notEqual((await f.post('/device/token', { deviceCode })).statusCode, 200);
  const bearer = { authorization: `Bearer ${redeemed.json().accessToken}` };
  assert.equal((await f.app.inject({ url: site, headers: bearer })).statusCode, 200);
  assert.equal((await f.app.inject({ url: api + '/sites/2', headers: bearer })).statusCode, 403);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repos', headers: bearer })).statusCode, 401);
  assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: browser })).statusCode, 200);
  assert.equal((await f.app.inject({ url: site, headers: bearer })).statusCode, 401);
});

test('agent uploads use Pages safety and compare-and-swap without weakening browser routes', async t => {
  const f = await fixture(t), browser = await f.login(), bearer = await f.connect(browser);
  const html = Buffer.from('<!doctype html><h1>Agent release</h1>');
  assert.equal((await f.upload(browser, html)).statusCode, 401);
  assert.equal((await f.upload({ ...bearer, cookie: browser.cookie }, html)).statusCode, 401);
  assert.equal((await f.app.inject({ method: 'POST', url: '/api/portal/v1/sites/1/quick/upload/html', headers: { ...bearer, 'content-type': 'application/octet-stream' }, payload: html })).statusCode, 403);
  assert.equal((await f.upload(bearer, html, { confirmPublic: 'false' })).statusCode, 400);
  const uploaded = await f.upload(bearer, html);
  assert.equal(uploaded.statusCode, 201, uploaded.body);
  const { activeId, url } = uploaded.json();
  assert.equal(url, pagesOrigin + '/s/1/');
  assert.equal((await f.upload(bearer, html)).statusCode, 409);
  assert.equal((await f.upload(bearer, html, { expectedActiveId: activeId })).statusCode, 409);
  f.env.MAINTENANCE_MODE = 'true';
  assert.equal((await f.upload(bearer, html, { expectedActiveId: activeId, allowReplace: 'true' })).statusCode, 503);
  f.env.MAINTENANCE_MODE = 'false';
  const zip = await f.upload(bearer, gameZip([{ name: 'index.html', data: '<!doctype html><h1>ZIP release</h1>' }]), { expectedActiveId: activeId, allowReplace: 'true' }, 'zip');
  assert.equal(zip.statusCode, 201, zip.body); assert.notEqual(zip.json().activeId, activeId);
});

test('a signed-out browser returns to the fixed pairing page after the existing OAuth login', async t => {
  const f = await accountHttpFixture({ WEB_PAGES_AGENT_ENABLED: 'true', PAGES_ORIGIN: pagesOrigin });
  t.after(() => f.app.close());
  for (const [destination, expected] of [['pages-agent', '/sites/agent-connect'], ['https://elsewhere.invalid', '/']] as const) {
    const start = await f.app.inject('/auth/login?destination=' + encodeURIComponent(destination));
    assert.equal(start.statusCode, 302);
    const state = new URL(String(start.headers.location)).searchParams.get('state');
    const callback = await f.app.inject({ url: `/auth/callback?code=alice-fixture&state=${state}`, headers: { cookie: cookieOf(start) } });
    assert.equal(callback.statusCode, 302, callback.body);
    assert.equal(callback.headers.location, expected);
    assert.equal((await f.app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookieOf(callback), origin: accountOrigin } })).json().user.login, 'alice');
  }
});

test('disabled deployments do not allocate a pairing; device creation is bounded and codes expire', async t => {
  const f = await fixture(t), browser = await f.login();
  const first = await f.start();
  for (let n = 1; n < 30; n++) await f.start();
  assert.equal((await f.post('/device/start', { repositoryId: 1 })).statusCode, 429);
  t.mock.timers.tick(600_001);
  assert.equal((await f.post('/device/bind', { userCode: first.userCode }, browser)).statusCode, 400);
  assert.equal((await f.post('/device/token', { deviceCode: first.deviceCode })).statusCode, 400);
  const app = await createApp({ staticRoot: false, pagesListen: false, env: { ...f.env, WEB_PAGES_AGENT_ENABLED: 'false' } });
  t.after(() => app.close());
  const result = await app.inject({ method: 'POST', url: api + '/device/start', payload: { repositoryId: 1 } });
  assert.notEqual(result.statusCode, 201); assert.equal(result.headers['set-cookie'], undefined);
});
