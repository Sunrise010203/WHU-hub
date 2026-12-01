import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';

const origin = 'https://forge.example.edu', root = '/api/portal/v1/vsix-signals';
const A = 'a'.repeat(40), B = 'b'.repeat(40);
const user = { id: 1, login: 'student' }, peer = { id: 2, login: 'peer' };

async function fixture(t: TestContext, enabled = true) {
  let readable = true, allowPush = true, targetSha = A, changed = false, drift = false, partial = false;
  function pull(number: number, author = peer, headRepoId = 42) {
    return { number, user: author, title: `Review ${number}`, body: 'should never be returned by radar', state: 'open', merged: false,
      base: { ref: 'main', sha: A, repo_id: 42 }, head: { ref: 'feature', sha: changed && number === 7 ? A : B, repo_id: headRepoId } };
  }
  const app = await createApp({ staticRoot: false, pagesListen: false, env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin,
    GITEA_URL: 'https://git.example.edu', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', WEB_VSIX_SIGNALS_ENABLED: enabled ? 'true' : 'false' },
  fetch: async (url, init) => {
    const address = new URL(String(url)), path = address.pathname;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: 'fixture', token_type: 'Bearer', expires_in: 3600, scope: OAUTH_SCOPE_STRING });
    assert.equal(init?.method || 'GET', 'GET');
    if (path === '/api/v1/user') return Response.json(user);
    if (path === '/api/v1/repositories/42' && readable) return Response.json({ id: 42, owner: user, name: 'project', private: true, default_branch: 'main', permissions: { pull: true, push: true }, has_pull_requests: true });
    if (path === '/api/v1/repos/student/project/pulls') return Response.json([pull(7), pull(8, user), pull(9, peer, 43)], partial ? { headers: { link: '<https://git.example.edu/api/v1/repos/student/project/pulls?page=2>; rel="next"' } } : {});
    if (path === '/api/v1/repos/student/project/pulls/7') return Response.json(pull(7));
    if (path === '/api/v1/repos/student/project/pulls/7/files') { if (drift) changed = true; return Response.json([{ filename: 'src/New.ts', previous_filename: 'src/Old.ts', status: 'renamed', patch: 'not included' }]); }
    if (path === '/api/v1/repos/student/project/branches/main') return Response.json({ name: 'main', commit: { id: targetSha }, protected: true, user_can_push: allowPush });
    return new Response(null, { status: 404 });
  } });
  t.after(() => app.close());
  const cookieOf = (headers: { 'set-cookie'?: unknown }) => String(headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login?destination=vsix-signals');
  const login = await app.inject({ url: '/auth/callback?code=fixture&state=' + new URL(String(start.headers.location)).searchParams.get('state'), headers: { cookie: cookieOf(start.headers) } });
  assert.equal(login.statusCode, 302, login.body);
  assert.equal(login.headers.location, enabled ? '/workbench/connect' : '/');
  const cookie = cookieOf(login.headers), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  const web = { origin, cookie, 'x-csrf-token': me.json().csrfToken };
  const post = (path: string, payload: object, headers = {}) => app.inject({ method: 'POST', url: root + path, headers, payload });
  const read = (path: string, token: string, headers = {}) => app.inject({ url: root + path, headers: { authorization: 'Bearer ' + token, ...headers } });
  async function pair() {
    const start = await post('/device/start', { repositoryId: 42 });
    assert.equal(start.statusCode, 201, start.body);
    assert.equal(start.headers['set-cookie'], undefined);
    const device = start.json(); assert.equal(device.verificationUri, origin + '/workbench/connect');
    const preview = await post('/device/preview', { userCode: device.userCode }, web);
    assert.equal(preview.statusCode, 200, preview.body); assert.equal(preview.json().repositoryName, 'student/project');
    assert.equal((await post('/device/bind', { userCode: device.userCode }, { ...web, 'x-csrf-token': 'wrong' })).statusCode, 403);
    assert.equal((await post('/device/bind', { userCode: device.userCode }, web)).statusCode, 200);
    const request = () => post('/device/token', { deviceCode: device.deviceCode });
    const grant = await request(); assert.equal(grant.statusCode, 200, grant.body);
    assert.notEqual((await request()).statusCode, 200);
    return grant.json().accessToken as string;
  }
  return { app, web, post, read, pair, deny: () => { readable = false; }, blockPush: () => { allowPush = false; }, moveTarget: () => { targetSha = B; }, partial: () => { partial = true; }, drift: () => { drift = true; } };
}

test('VSIX project pairing uses a dedicated, repository-bound capability; logout and revoke stop reads', async t => {
  const f = await fixture(t), token = await f.pair();
  assert.match(token, /^vsa_[\w-]{43}$/);
  assert.equal((await f.post('/device/start', { projectName: 'pages-only' })).statusCode, 400);
  assert.equal((await f.post('/device/start', { repositoryId: 42, projectName: 'pages-only' })).statusCode, 400);
  assert.equal((await f.read('/repos/42/radar', token)).statusCode, 200);
  assert.equal((await f.read('/repos/43/radar', token)).statusCode, 403);
  assert.equal((await f.read('/repos/42/radar', token, { cookie: f.web.cookie })).statusCode, 401);
  assert.equal((await f.read('/repos/42/radar', token.replace('vsa_', 'pga_'))).statusCode, 401);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repos/42', headers: { authorization: 'Bearer ' + token } })).statusCode, 401);
  assert.equal((await f.post('/device/revoke', { repositoryId: 42 }, f.web)).statusCode, 200);
  assert.equal((await f.read('/repos/42/radar', token)).statusCode, 401);
  const next = await f.pair();
  assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.web })).statusCode, 200);
  assert.equal((await f.read('/repos/42/radar', next)).statusCode, 401);
});

test('radar exposes only safe renamed/current paths from visible peers; unavailable source yields partial', async t => {
  const f = await fixture(t), token = await f.pair();
  f.partial();
  const r = await f.read('/repos/42/radar', token);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().complete, false);
  assert.deepEqual(r.json().pulls, [{ number: 7, headSha: B, paths: ['src/New.ts', 'src/Old.ts'] }]);
  assert.doesNotMatch(r.body, /not included|should never|student|Review/);
  f.drift();
  assert.deepEqual((await f.read('/repos/42/radar', token)).json().pulls, []);
  f.deny();
  assert.equal((await f.read('/repos/42/radar', token)).statusCode, 404);
});

test('preflight distinguishes confirmed branch blockers and unavailable candidate checks', async t => {
  const f = await fixture(t), token = await f.pair();
  const check = (payload: object) => f.post('/repos/42/preflight', payload, { authorization: 'Bearer ' + token });
  const data = { branch: 'feature', candidate: B, base: 'main', expectedBase: A };
  const first = await check(data); assert.equal(first.statusCode, 200, first.body);
  assert.equal(first.json().checks.find((x: { id: string }) => x.id === 'candidate-policy').state, 'unknown');
  assert.equal(first.json().checks.find((x: { id: string }) => x.id === 'target-sha').state, 'verified');
  f.moveTarget();
  assert.equal((await check(data)).json().checks.find((x: { id: string }) => x.id === 'target-sha').state, 'blocked');
  f.blockPush();
  assert.equal((await check({ branch: 'main', candidate: B })).json().checks.find((x: { id: string }) => x.id === 'branch-push').state, 'blocked');
  assert.equal((await check({ ...data, paths: ['private.ts'] })).statusCode, 400);
});

test('when the feature flag is off, the server does not allocate a workbench device', async t => {
  const f = await fixture(t, false);
  assert.notEqual((await f.post('/device/start', { repositoryId: 42 })).statusCode, 201);
});
