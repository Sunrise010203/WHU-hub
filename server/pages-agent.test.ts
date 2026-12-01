import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { gameZip } from '../tests/fixtures/pages-zip';
import { accountHttpFixture, accountOrigin } from './account-test-support';
import { DemoAdapter } from './demo';
import { PortalError } from './domain';

const origin = 'http://127.0.0.1:4180', pagesOrigin = 'http://127.0.0.1:4182';
const api = '/api/portal/v1/pages-agent', site = api + '/sites/1';
const cookieOf = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
async function fixture(t: TestContext, demoAdapter?: DemoAdapter) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const env = { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, PAGES_ORIGIN: pagesOrigin, WEB_PAGES_AGENT_ENABLED: 'true', MAINTENANCE_MODE: 'false' };
  const app = await createApp({ staticRoot: false, pagesListen: false, env, demoAdapter });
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

test('existing project publishes the chosen immutable commit without a local upload', async t => {
  const f = await fixture(t), browser = await f.login(), bearer = await f.connect(browser);
  const preview = await f.app.inject({ url: api + '/targets/1/source?ref=main', headers: browser });
  assert.equal(preview.statusCode, 200, preview.body);
  assert.ok(preview.json().directories.includes('site'));
  const payload = { commitSha: preview.json().commitSha, directory: 'site', confirmPublic: true, expectedActiveId: null, expectedSourceRevision: null, allowReplace: false, allowPause: false };
  assert.equal((await f.post('/sites/1/repository', payload, browser)).statusCode, 401);
  assert.equal((await f.post('/sites/2/repository', payload, bearer)).statusCode, 403);
  const published = await f.post('/sites/1/repository', payload, bearer);
  assert.equal(published.statusCode, 201, published.body);
  assert.equal(published.json().deployments[0].commitSha, payload.commitSha);
  assert.equal((await f.post('/sites/1/repository', payload, bearer)).statusCode, 409);
});

test('local project grants create and resume only their named project and publish committed bytes', async t => {
  const adapter = new DemoAdapter(), f = await fixture(t, adapter), browser = await f.login(), projectName = 'agent-local-site';
  const connectNew = async (name: string) => {
    const start = await f.post('/device/start', { projectName: name });
    assert.equal(start.statusCode, 201, start.body);
    const { userCode, deviceCode } = start.json(), preview = await f.post('/device/preview', { userCode }, browser);
    assert.deepEqual(preview.json(), { projectName: name });
    assert.equal((await f.post('/device/bind', { userCode }, browser)).statusCode, 200);
    return { authorization: 'Bearer ' + (await f.post('/device/token', { deviceCode })).json().accessToken };
  };
  const upload = (name: string, headers: Record<string, string>, payload: Buffer, confirmPublic = 'true') => f.app.inject({
    method: 'POST', url: api + '/projects/' + name + '/upload/zip', query: { confirmPublic },
    headers: { ...headers, 'content-type': 'application/octet-stream' }, payload,
  });
  const zip = gameZip([{ name: 'index.html', data: '<h1>Local project</h1>' }, { name: 'app.js', data: 'console.log(1)' }]);
  const bearer = await connectNew(projectName);
  assert.equal((await f.app.inject({ url: site, headers: bearer })).statusCode, 403);
  assert.equal((await upload(projectName, await f.connect(browser), zip)).statusCode, 403);
  assert.equal((await upload('different-name', bearer, zip)).statusCode, 403);
  assert.equal((await upload(projectName, bearer, zip, 'false')).statusCode, 400);
  assert.equal((await upload(projectName, bearer, Buffer.from('not a zip'))).statusCode, 400);
  const repoByName = async (name: string) => (await f.app.inject({ url: '/api/portal/v1/repos?scope=mine&query=' + name, headers: browser })).json().items.find((repo: { name: string }) => repo.name === name);
  assert.equal(await repoByName(projectName), undefined);
  const lookup = adapter.repo.bind(adapter);
  let failPublicCheck = true;
  t.mock.method(adapter, 'repo', async (...args: Parameters<typeof lookup>) => {
    const repo = await lookup(...args);
    if (failPublicCheck && args[0].user.login === 'pages-reader' && repo.name === projectName) {
      failPublicCheck = false;
      throw new PortalError(503, 'PAGES_READER_UNAVAILABLE', 'Publication temporarily unavailable.');
    }
    return repo;
  });
  const interrupted = await upload(projectName, bearer, zip);
  assert.equal(interrupted.statusCode, 503, interrupted.body);
  const repo = await repoByName(projectName);
  assert.ok(repo);
  const branch = await f.app.inject({ url: '/api/portal/v1/repos/' + repo.id + '/tree?ref=main&path=site', headers: browser });
  assert.equal(branch.statusCode, 200, branch.body);
  assert.deepEqual(branch.json().entries.map((entry: { path: string }) => entry.path).sort(), ['site/app.js', 'site/index.html']);
  const created = await upload(projectName, await connectNew(projectName), zip);
  assert.equal(created.statusCode, 201, created.body);
  const { activeId, repositoryId, deployments } = created.json();
  assert.equal(repo.id, repositoryId);
  assert.equal(deployments[0].directory, 'site');
  assert.equal(deployments[0].commitSha, branch.json().commitSha);
  const replay = await upload(projectName, await connectNew(projectName), zip);
  assert.equal(replay.statusCode, 201, replay.body);
  assert.equal(replay.json().activeId, activeId);
  assert.equal((await upload(projectName, bearer, gameZip([{ name: 'index.html', data: '<h1>different</h1>' }]))).statusCode, 409);
  const withdrawn = await f.app.inject({ method: 'POST', url: '/api/portal/v1/sites/' + repositoryId + '/activate', headers: browser,
    payload: { activeId: null, expectedActiveId: activeId, confirmPublic: true } });
  assert.equal(withdrawn.statusCode, 200, withdrawn.body);
  assert.equal((await upload(projectName, bearer, zip)).statusCode, 409);
  const old = await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos', headers: browser, payload: { name: 'existing-not-new', description: 'Existing project', visibility: 'campus' } });
  assert.equal(old.statusCode, 200, old.body);
  assert.equal((await upload('existing-not-new', await connectNew('existing-not-new'), zip)).statusCode, 409);
});
