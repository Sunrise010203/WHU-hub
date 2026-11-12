import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';
import Fastify from 'fastify';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { repositoryLifecycleRoutes } from './repository-lifecycle-routes';

const origin = 'http://127.0.0.1:4180', route = '/api/portal/v1/repos/3/template';
async function fixture(overrides: NodeJS.ProcessEnv = {}) {
  const repo = { id: 3, name: 'repo', owner: { id: 1, login: 'alice' }, archived: false, template: false, private: true, permissions: { pull: true, push: true, admin: true }, default_branch: 'main' };
  let patches = 0, hook: ((stage: string) => Promise<void>) | undefined;
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3180', GITEA_CLIENT_ID: 'c', GITEA_CLIENT_SECRET: 's', WEB_REPOSITORY_LIFECYCLE_ENABLED: 'true', REPOSITORY_LIFECYCLE_DB_PATH: ':memory:', ...overrides };
  const app = await createApp({ env, staticRoot: false, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname;
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'ephemeral-test-token', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ephemeral-test-token');
    if (p === '/api/v1/user') return Response.json({ id: 1, login: 'alice', full_name: 'Alice' });
    if (p === '/api/v1/orgs/lab') return Response.json({ id: 9, name: 'lab' });
    if (p.endsWith('/orgs/lab/permissions')) return Response.json({ is_owner: true });
    if (p.endsWith('/transfer') && init?.method === 'POST') { patches++; repo.owner = { id: 9, login: 'lab' }; return Response.json(repo, { status: 202 }); }
    if (p === '/api/v1/repositories/3') { await hook?.('read'); return Response.json(repo); }
    if (p === '/api/v1/repos/alice/repo' && init?.method === 'PATCH') { patches++; Object.assign(repo, JSON.parse(String(init.body))); await hook?.('reply'); return Response.json(repo); }
    return new Response(null, { status: 404 });
  } });
  const start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
  const login = await app.inject({ url: `/auth/callback?state=${state}&code=fake`, headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
  const cookie = String(login.headers['set-cookie']).split(';')[0], me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  const headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
  const input = () => ({ operationId: randomUUID(), owner: 'alice', name: 'repo', expectedTemplate: false, template: true, confirm: true });
  return { app, repo, headers, input, patches: () => patches, hook: (next: typeof hook) => { hook = next; } };
}
test('organization transfer HTTP requires independent flag, CSRF, strict visibility/identity and returns a queryable operation', async t => {
  const url = '/api/portal/v1/repos/3/transfer-organization', payload = { operationId: randomUUID(), owner: 'alice', name: 'repo', organization: 'lab', organizationId: 9, expectedPrivate: true, confirm: true };
  const disabled = await fixture(); t.after(() => disabled.app.close()); assert.equal((await disabled.app.inject({ method: 'POST', url, headers: disabled.headers, payload })).statusCode, 503);
  const f = await fixture({ WEB_ORGANIZATION_TRANSFER_ENABLED: 'true' }); t.after(() => f.app.close());
  assert.equal((await f.app.inject({ method: 'POST', url, headers: { ...f.headers, 'x-csrf-token': 'bad' }, payload })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: url + '?force=true', headers: f.headers, payload })).statusCode, 400);
  assert.equal((await f.app.inject({ method: 'POST', url, headers: f.headers, payload: { ...payload, operationId: randomUUID(), expectedPrivate: false } })).statusCode, 409);
  const result = await f.app.inject({ method: 'POST', url, headers: f.headers, payload }); assert.equal(result.statusCode, 200, result.body); assert.equal(result.json().kind, 'transfer-organization'); assert.equal(f.patches(), 1);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repository-operations/' + payload.operationId, headers: f.headers })).json().state, 'completed');
});

test('lifecycle routes enforce login, strict ID/query/body budget, Origin/CSRF and no-store', async t => {
  const f = await fixture(); t.after(() => f.app.close());
  assert.equal((await f.app.inject({ method: 'POST', url: route, payload: f.input() })).statusCode, 403);
  assert.equal((await f.app.inject('/api/portal/v1/repos/3/lifecycle')).statusCode, 401);
  for (const extra of [{ origin: 'https://evil.example' }, { 'x-csrf-token': 'wrong' }]) assert.equal((await f.app.inject({ method: 'POST', url: route, headers: { ...f.headers, ...extra }, payload: f.input() })).statusCode, 403);
  for (const url of [route + '?force=true', route.replace('/3/', '/03/'), route.replace('/3/', '/9007199254740992/')]) assert.equal((await f.app.inject({ method: 'POST', url, headers: f.headers, payload: f.input() })).statusCode, 400);
  assert.equal((await f.app.inject({ method: 'POST', url: route, headers: f.headers, payload: { ...f.input(), name: 'x'.repeat(8192) } })).statusCode, 413);
  for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.app.inject({ method, url: '/api/portal/v1/repos/3/lifecycle', headers: { ...f.headers, 'content-type': 'application/json' }, payload: '{}' })).statusCode, 400);
  assert.equal(f.patches(), 0);
  const result = await f.app.inject({ method: 'POST', url: route, headers: f.headers, payload: f.input() });
  assert.equal(result.statusCode, 200); assert.equal(result.json().state, 'completed'); assert.equal(result.headers['cache-control'], 'no-store, private'); assert.equal(f.patches(), 1);
});

test('disabled/default and maintenance cannot mutate; lifecycle disabled does not disable authentication', async t => {
  for (const overrides of [{ WEB_REPOSITORY_LIFECYCLE_ENABLED: undefined }, { WEB_REPOSITORY_LIFECYCLE_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) {
    const f = await fixture(overrides); t.after(() => f.app.close());
    assert.equal((await f.app.inject({ method: 'POST', url: route, headers: f.headers, payload: f.input() })).statusCode, 503); assert.equal(f.patches(), 0);
  }
});

test('legacy disabled non-test deployment starts without adding a writable journal directory', async t => {
  const f = await fixture({ NODE_ENV: 'development', WEB_REPOSITORY_LIFECYCLE_ENABLED: 'false', REPOSITORY_LIFECYCLE_DB_PATH: undefined });
  t.after(() => f.app.close());
  assert.equal((await f.app.inject({ method: 'POST', url: route, headers: f.headers, payload: f.input() })).statusCode, 503);
  assert.equal(f.patches(), 0);
});

test('logout during native state read or applied PATCH cannot return private success or dispatch twice', async t => {
  for (const during of ['read', 'reply']) {
    const f = await fixture(); t.after(() => f.app.close()); let once = false;
    f.hook(async stage => { if (!once && stage === during) { once = true; assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200); } });
    const response = await f.app.inject({ method: during === 'read' ? 'GET' : 'POST', url: during === 'read' ? '/api/portal/v1/repos/3/lifecycle' : route, headers: f.headers, ...(during === 'reply' ? { payload: f.input() } : {}) });
    assert.equal(response.statusCode, during === 'read' ? 401 : 503); assert.equal(f.patches(), during === 'read' ? 0 : 1);
  }
});

test('journal storage rejects public or nonpersistent configuration before enabling destructive operations', async () => {
  const env = { MODE: 'demo', NODE_ENV: 'test', WEB_REPOSITORY_LIFECYCLE_ENABLED: 'true' };
  for (const file of [undefined, 'relative.sqlite', fileURLToPath(new URL('../public/journal.sqlite', import.meta.url))]) await assert.rejects(createApp({ env: { ...env, REPOSITORY_LIFECYCLE_DB_PATH: file }, staticRoot: false }));
});

test('final identity failure after completed command is UNKNOWN; original journal stays queryable without dispatching again', async t => {
  for (const failure of ['logout', 'different-user']) {
    let completed = false, patches = 0;
    const identity: Identity = { user: { id: 1, login: 'alice', name: 'Alice' }, accessToken: 'ephemeral-fixture' };
    const repo = { id: 3, name: 'repo', owner: identity.user, private: true, archived: false, template: false, permissions: { pull: true, push: true, admin: true } };
    const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3180', clientId: '', clientSecret: '', portalOrigin: origin }, async (_url, init) => { if (init?.method === 'PATCH') { patches++; Object.assign(repo, JSON.parse(String(init.body))); } return Response.json(repo); });
    const app = Fastify(); t.after(() => app.close());
    app.setErrorHandler((e, _r, reply) => { const error = e as PortalError; reply.code(error.status || 500).send({ error: { code: error.code } }); });
    repositoryLifecycleRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_REPOSITORY_LIFECYCLE_ENABLED: 'true', REPOSITORY_LIFECYCLE_DB_PATH: ':memory:' }, current: async () => { if (completed) { if (failure === 'logout') throw new PortalError(401, 'NOT_AUTHENTICATED', 'fixture'); return { user: { id: 2, login: 'bob', name: 'Bob' } }; } return identity; }, audit: event => { if (event === 'repository.template.completed') completed = true; } });
    const operationId = randomUUID(), response = await app.inject({ method: 'POST', url: route, payload: { operationId, owner: 'alice', name: 'repo', expectedTemplate: false, template: true, confirm: true } });
    assert.equal(response.statusCode, 503); assert.equal(response.json().error.code, 'REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN'); assert.equal(patches, 1); assert.equal(repo.template, true);
    completed = false;
    const receipt = await app.inject(`/api/portal/v1/repository-operations/${operationId}`);
    assert.equal(receipt.statusCode, 200); assert.equal(receipt.json().state, 'completed'); assert.equal(receipt.json().operationId, operationId); assert.equal(patches, 1);
  }
});
