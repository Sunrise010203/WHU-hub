import test from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { createApp, loadConfig } from './app';
import { DemoAdapter } from './demo';
import { fileResponse, MAX_FILE_BYTES, validPath } from './domain';
import { GiteaAdapter, OAUTH_SCOPE_STRING, validateScopes } from './gitea';

const origin = 'http://127.0.0.1:4180';
const demoEnv = { MODE: 'demo', PORTAL_ORIGIN: origin, NODE_ENV: 'test' };
const cookieOf = (response: { headers: Record<string, unknown> }) => {
  const header = response.headers['set-cookie'];
  return String(Array.isArray(header) ? header[0] : header).split(';')[0];
};
async function login(app: FastifyInstance, user = 'lin') {
  const anonymous = await app.inject('/api/portal/v1/me');
  const response = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookieOf(anonymous), origin, 'x-csrf-token': anonymous.json().csrfToken }, payload: { login: user } });
  assert.equal(response.statusCode, 200, response.body);
  return { cookie: cookieOf(response), csrf: response.json().csrfToken };
}
test('anonymous metadata is safe; repositories and files require a session', async t => {
  const app = await createApp({ env: demoEnv, staticRoot: false }); t.after(() => app.close());
  const me = await app.inject('/api/portal/v1/me');
  assert.equal(me.statusCode, 200); assert.equal(me.json().user, null); assert.equal(me.json().mode, 'demo');
  assert.equal(me.headers['cache-control'], 'no-store, private');
  assert.match(String(me.headers['set-cookie']), /HttpOnly/); assert.match(String(me.headers['set-cookie']), /SameSite=Lax/);
  for (const url of ['/api/portal/v1/repos', '/api/portal/v1/repos/1', '/api/portal/v1/repos/1/tree', `/api/portal/v1/repos/1/file?commit=${'a'.repeat(40)}&path=README.md`]) assert.equal((await app.inject(url)).statusCode, 401);
});
test('different users receive distinct private projects and inaccessible ids return 404', async t => {
  const app = await createApp({ env: demoEnv, staticRoot: false }); t.after(() => app.close());
  const lin = await login(app), zhou = await login(app, 'zhou'), chen = await login(app, 'chen');
  const a = await app.inject({ url: '/api/portal/v1/repos?scope=mine', headers: { cookie: lin.cookie } });
  const b = await app.inject({ url: '/api/portal/v1/repos?scope=mine', headers: { cookie: zhou.cookie } });
  assert.ok(a.json().items.some((repo: { id: number }) => repo.id === 3));
  assert.ok(!b.json().items.some((repo: { id: number }) => repo.id === 3));
  assert.equal((await app.inject({ url: '/api/portal/v1/repos/3', headers: { cookie: zhou.cookie } })).statusCode, 404);
  assert.equal((await app.inject({ url: '/api/portal/v1/repos/2', headers: { cookie: chen.cookie } })).statusCode, 404);
  assert.equal((await app.inject({ url: '/api/portal/v1/repos/2', headers: { cookie: zhou.cookie } })).statusCode, 200);
  const campus = await app.inject({ url: '/api/portal/v1/repos?scope=campus', headers: { cookie: chen.cookie } });
  assert.ok(campus.json().items.every((repo: { visibility: string }) => repo.visibility === 'campus'));
});
test('membership removal and withdrawing campus sharing apply on the next request', async t => {
  const demo = new DemoAdapter(), app = await createApp({ env: demoEnv, demoAdapter: demo, staticRoot: false }); t.after(() => app.close());
  const zhou = await login(app, 'zhou');
  const before = await app.inject({ url: '/api/portal/v1/repos/2/tree?ref=main', headers: { cookie: zhou.cookie } });
  assert.equal(before.statusCode, 200); const commit = before.json().commitSha;
  demo.revokeMember(2, 'zhou');
  for (const url of ['/api/portal/v1/repos/2', '/api/portal/v1/repos/2/tree', `/api/portal/v1/repos/2/file?commit=${commit}&path=README.md`, `/api/portal/v1/repos/2/download?commit=${commit}&path=README.md`]) assert.equal((await app.inject({ url, headers: { cookie: zhou.cookie } })).statusCode, 404);
  const chen = await login(app, 'chen');
  assert.equal((await app.inject({ url: '/api/portal/v1/repos/1', headers: { cookie: chen.cookie } })).statusCode, 200);
  demo.setVisibility(1, 'private');
  assert.equal((await app.inject({ url: '/api/portal/v1/repos/1', headers: { cookie: chen.cookie } })).statusCode, 404);
});
test('commit-pinned directory and file reads stay consistent across branch changes', async t => {
  const app = await createApp({ env: demoEnv, staticRoot: false }); t.after(() => app.close());
  const user = await login(app), headers = { cookie: user.cookie };
  const main = (await app.inject({ url: '/api/portal/v1/repos/1/tree?ref=main', headers })).json();
  const develop = (await app.inject({ url: '/api/portal/v1/repos/1/tree?ref=develop', headers })).json();
  assert.match(main.commitSha, /^[a-f0-9]{40}$/); assert.notEqual(main.commitSha, develop.commitSha);
  const a = (await app.inject({ url: `/api/portal/v1/repos/1/file?commit=${main.commitSha}&path=README.md`, headers })).json();
  const b = (await app.inject({ url: `/api/portal/v1/repos/1/file?commit=${develop.commitSha}&path=README.md`, headers })).json();
  assert.equal(a.commitSha, main.commitSha); assert.equal(b.commitSha, develop.commitSha); assert.notEqual(a.content, b.content);
  const subdir = await app.inject({ url: `/api/portal/v1/repos/1/tree?ref=${main.commitSha}&path=docs`, headers });
  assert.equal(subdir.json().commitSha, main.commitSha); assert.ok(subdir.json().entries.some((entry: { name: string }) => entry.name === '贡献指南.md'));
  for (const path of ['docs/贡献指南.md', 'docs/design notes.md']) {
    const response = await app.inject({ url: `/api/portal/v1/repos/1/file?commit=${main.commitSha}&path=${encodeURIComponent(path)}`, headers });
    assert.equal(response.statusCode, 200); assert.equal(response.json().path, path);
  }
  const binary = (await app.inject({ url: `/api/portal/v1/repos/1/file?commit=${main.commitSha}&path=docs/sample.bin`, headers })).json();
  assert.equal(binary.binary, true); assert.equal(binary.content, null);
});
test('paths, pagination, filenames and file budgets are validated', async t => {
  const app = await createApp({ env: demoEnv, staticRoot: false }); t.after(() => app.close());
  const user = await login(app), headers = { cookie: user.cookie };
  for (const path of ['../secrets', '/etc/passwd', 'src/../README.md', 'src\\main.py', 'src//main.py', 'x\0y']) assert.throws(() => validPath(path));
  for (const url of ['/api/portal/v1/repos?page=0', '/api/portal/v1/repos?scope=all', '/api/portal/v1/repos?limit=1000', '/api/portal/v1/repos/1/tree?path=..%2Fsecrets', '/api/portal/v1/repos/1/file?commit=main&path=README.md']) assert.equal((await app.inject({ url, headers })).statusCode, 400);
  const search = await app.inject({ url: '/api/portal/v1/repos?scope=campus&query=算法&page=1&limit=1', headers });
  assert.equal(search.json().items.length, 1); assert.equal(search.json().total, 1);
  assert.equal(fileResponse('large.txt', 'a'.repeat(40), null, MAX_FILE_BYTES + 1, '').truncated, true);
  assert.equal(fileResponse('lines.txt', 'a'.repeat(40), Buffer.from('\n'.repeat(20_001)), 20_001, '').content, null);
  assert.equal(fileResponse('invalid.txt', 'a'.repeat(40), Buffer.from([0xff, 0xff]), 2, '').binary, true);
});
test('all login/logout changes require Origin and CSRF and rotate session identifiers', async t => {
  const app = await createApp({ env: demoEnv, staticRoot: false }); t.after(() => app.close());
  const anonymous = await app.inject('/api/portal/v1/me'), oldCookie = cookieOf(anonymous), csrf = anonymous.json().csrfToken;
  for (const headers of [{}, { cookie: oldCookie, origin }, { cookie: oldCookie, origin: 'https://evil.example', 'x-csrf-token': csrf }]) assert.equal((await app.inject({ method: 'POST', url: '/auth/demo', headers, payload: { login: 'lin' } })).statusCode, 403);
  const valid = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: oldCookie, origin, 'x-csrf-token': csrf }, payload: { login: 'lin' } });
  assert.equal(valid.statusCode, 200); assert.notEqual(cookieOf(valid), oldCookie);
  assert.equal((await app.inject({ url: '/api/portal/v1/me', headers: { cookie: oldCookie } })).json().user, null);
  const logout = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: cookieOf(valid), origin, 'x-csrf-token': valid.json().csrfToken } });
  assert.equal(logout.statusCode, 200); assert.equal(logout.json().user, null);
  assert.equal((await app.inject({ url: '/api/portal/v1/repos', headers: { cookie: cookieOf(valid) } })).statusCode, 401);
});
test('demo refuses production, remote binding, remote Host and remote clients', async t => {
  assert.throws(() => loadConfig({ MODE: 'demo', NODE_ENV: 'production' }), /forbidden/);
  assert.throws(() => loadConfig({ MODE: 'demo', HOST: '0.0.0.0' }), /loopback/);
  assert.throws(() => loadConfig({ MODE: 'gitea' }), /requires/);
  const app = await createApp({ env: demoEnv, staticRoot: false }); t.after(() => app.close());
  assert.equal((await app.inject({ url: '/health', headers: { host: 'evil.example' } })).statusCode, 403);
  assert.equal((await app.inject({ url: '/health', remoteAddress: '192.168.1.9' })).statusCode, 403);
});

const giteaConfig = { giteaUrl: 'http://127.0.0.1:3180', clientId: 'test-client', clientSecret: 'test-secret', portalOrigin: origin };
const giteaEnv = { MODE: 'gitea', NODE_ENV: 'test', GITEA_URL: giteaConfig.giteaUrl, GITEA_CLIENT_ID: giteaConfig.clientId, GITEA_CLIENT_SECRET: giteaConfig.clientSecret, PORTAL_ORIGIN: origin };
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
test('linked Gitea logout is opt-in, requires CSRF, and invalidates the portal session', async t => {
  const portalOrigin = 'https://hub.example.test', giteaUrl = 'https://git.example.test';
  const app = await createApp({ env: { ...giteaEnv, NODE_ENV: 'production', PORTAL_ORIGIN: portalOrigin, GITEA_URL: giteaUrl, GITEA_LOGOUT_BRIDGE_ENABLED: 'true' }, staticRoot: false,
    fetch: async input => {
      const path = new URL(String(input)).pathname;
      if (path === '/api/v1/version') return response({ version: '1.25.5' });
      if (path === '/login/oauth/access_token') return response({ access_token: 'fixture', token_type: 'bearer', expires_in: 3600, scope: OAUTH_SCOPE_STRING });
      if (path === '/api/v1/user') return response({ id: 1, login: 'lin', active: true });
      return response({}, 404);
    } }); t.after(() => app.close());
  const page = await app.inject('/');
  assert.match(String(page.headers['content-security-policy']), /form-action 'self' https:\/\/git\.example\.test(?:;|$)/);
  assert.equal(page.headers['referrer-policy'], 'strict-origin');
  const begin = await app.inject('/auth/login'), state = new URL(String(begin.headers.location)).searchParams.get('state');
  const finished = await app.inject({ url: `/auth/callback?state=${state}&code=fixture`, headers: { cookie: cookieOf(begin) } });
  assert.equal(finished.statusCode, 302, finished.body);
  const cookie = cookieOf(finished);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  assert.equal(me.json().user.login, 'lin');
  assert.equal(me.headers['referrer-policy'], 'no-referrer');
  assert.equal((await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie, origin: portalOrigin } })).statusCode, 403);
  const loggedOut = await app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie, origin: portalOrigin, 'x-csrf-token': me.json().csrfToken } });
  assert.equal(loggedOut.statusCode, 200);
  assert.equal(loggedOut.json().user, null);
  assert.equal(loggedOut.json().giteaLogoutUrl, giteaUrl + '/whu-portal-logout');
  assert.equal((await app.inject({ url: '/api/portal/v1/repos', headers: { cookie } })).statusCode, 401);
});
test('OAuth requests only known collaboration scopes, uses PKCE, and consumes state once', async t => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const path = new URL(String(input)).pathname;
    if (path === '/api/v1/version') return response({ version: '1.25.5' });
    if (path === '/login/oauth/access_token') return response({ access_token: 'sensitive-token', token_type: 'bearer', expires_in: 3600, scope: OAUTH_SCOPE_STRING });
    if (path === '/api/v1/user') return response({ id: 1, login: 'lin', full_name: '测试账号', active: true });
    return response({}, 404);
  };
  const app = await createApp({ env: giteaEnv, fetch: fakeFetch, staticRoot: false }); t.after(() => app.close());
  const begin = await app.inject('/auth/login'), cookie = cookieOf(begin), location = new URL(String(begin.headers.location));
  assert.equal(location.searchParams.get('scope'), OAUTH_SCOPE_STRING);
  assert.equal(location.searchParams.get('code_challenge_method'), 'S256'); assert.ok(location.searchParams.get('code_challenge'));
  const callback = `/auth/callback?code=one-time-code&state=${location.searchParams.get('state')}`;
  const finish = await app.inject({ url: callback, headers: { cookie } });
  assert.equal(finish.statusCode, 302, finish.body); assert.equal(finish.headers.location, '/'); assert.notEqual(cookieOf(finish), cookie);
  const exchange = calls.find(call => call.url.endsWith('/login/oauth/access_token'));
  assert.ok(String(exchange?.init?.body).includes('code_verifier='));
  assert.ok(calls.every(call => call.init?.redirect === 'manual'));
  assert.equal((await app.inject({ url: callback, headers: { cookie } })).statusCode, 400);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookieOf(finish) } });
  assert.equal(me.json().user.login, 'lin'); assert.ok(!me.body.includes('sensitive-token')); assert.ok(!me.body.includes('test-secret'));
});
test('OAuth state mismatch does not exchange code; unknown or excess scopes fail closed', async t => {
  let calls = 0;
  const app = await createApp({ env: giteaEnv, staticRoot: false, fetch: async () => { calls++; return response({}); } }); t.after(() => app.close());
  const begin = await app.inject('/auth/login');
  assert.equal((await app.inject({ url: '/auth/callback?state=wrong&code=x', headers: { cookie: cookieOf(begin) } })).statusCode, 400);
  assert.equal(calls, 0);
  validateScopes(OAUTH_SCOPE_STRING);
  for (const scope of [undefined, '', 'all', 'openid profile', OAUTH_SCOPE_STRING + ' write:repository', OAUTH_SCOPE_STRING + ' read:unknown']) assert.throws(() => validateScopes(scope));
});
test('Gitea adapter rechecks access and never follows token-bearing redirects', async () => {
  let allowed = true, checks = 0;
  const adapter = new GiteaAdapter(giteaConfig, async (_input, init) => {
    assert.equal(init?.redirect, 'manual'); checks++;
    return allowed ? response({ id: 2, owner: { login: 'team' }, name: 'private', private: true, default_branch: 'main', permissions: { pull: true } }) : response({}, 404);
  });
  const identity = { user: { id: 1, login: 'lin', name: '林' }, accessToken: 'user-only-token' };
  assert.equal((await adapter.repo(identity, 2)).id, 2); allowed = false;
  await assert.rejects(adapter.repo(identity, 2), (error: unknown) => (error as { status: number }).status === 404); assert.equal(checks, 2);
  const redirecting = new GiteaAdapter(giteaConfig, async (_input, init) => { assert.equal(init?.redirect, 'manual'); return new Response(null, { status: 302, headers: { Location: 'https://untrusted.example/' } }); });
  await assert.rejects(redirecting.repo(identity, 2), (error: unknown) => (error as { code: string }).code === 'UPSTREAM_REDIRECT');
});
