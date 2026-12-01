import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { DemoAdapter } from './demo';
import { PortalError } from './domain';

const origin = 'http://127.0.0.1:4180';
test('workspace aggregate is shared by modes, permission aware, paginated and strict', async t => {
  const app = await createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: origin, NODE_ENV: 'test' }, staticRoot: false }); t.after(() => app.close());
  assert.equal((await app.inject('/api/portal/v1/workspace/repos')).statusCode, 401);
  const me = await app.inject('/api/portal/v1/me');
  const signed = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(me.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': me.json().csrfToken }, payload: { login: 'lin' } });
  const headers = { cookie: String(signed.headers['set-cookie']).split(';')[0] };
  const result = await app.inject({ url: '/api/portal/v1/workspace/repos?limit=2', headers });
  assert.equal(result.statusCode, 200, result.body); assert.equal(result.json().items.length, 2);
  for (const item of result.json().items) {
    assert.equal(item.latestCommit.sha, item.branch.commitSha); assert.equal(item.branch.name, item.repository.defaultBranch);
    if (item.repository.permissions.admin) assert.ok(Array.isArray(item.collaborators)); else assert.equal(item.collaborators, null);
    assert.equal(item.visibilityLocked, false); assert.ok(Array.isArray(item.reviews.items));
  }
  const empty = await app.inject({ url: '/api/portal/v1/workspace/repos?query=not-found-at-all', headers });
  assert.equal(empty.statusCode, 200); assert.deepEqual(empty.json().items, []);
  for (const query of ['mode=light', 'limit=21', 'page=0', 'scope=all', 'page=1&page=2']) assert.equal((await app.inject({ url: `/api/portal/v1/workspace/repos?${query}`, headers })).statusCode, 400, query);
});

test('workspace empty repositories have no fabricated commit; upstream failure is not empty success', async t => {
  const adapter = new DemoAdapter(), originalRepo = adapter.repo.bind(adapter);
  adapter.repo = async (identity, id) => ({ ...await originalRepo(identity, id), empty: true });
  const app = await createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: origin, NODE_ENV: 'test' }, demoAdapter: adapter, staticRoot: false }); t.after(() => app.close());
  const me = await app.inject('/api/portal/v1/me');
  const signed = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(me.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': me.json().csrfToken }, payload: { login: 'lin' } });
  const headers = { cookie: String(signed.headers['set-cookie']).split(';')[0] };
  const result = await app.inject({ url: '/api/portal/v1/workspace/repos?limit=1', headers });
  assert.equal(result.statusCode, 200, result.body); assert.equal(result.json().items[0].latestCommit, null); assert.equal(result.json().items[0].branch, null); assert.deepEqual(result.json().items[0].reviews.items, []);
  adapter.list = async () => { throw new PortalError(502, 'UPSTREAM_UNAVAILABLE', '代码服务不可用。'); };
  const failed = await app.inject({ url: '/api/portal/v1/workspace/repos', headers });
  assert.equal(failed.statusCode, 502); assert.equal(failed.json().error.code, 'UPSTREAM_UNAVAILABLE'); assert.equal(failed.json().items, undefined);
});

test('workspace rechecks permissions after private collaborator data is read', async t => {
  const adapter = new DemoAdapter(), originalRepo = adapter.repo.bind(adapter), originalMembers = adapter.members.bind(adapter); let revoked = false;
  adapter.repo = async (identity, id) => { if (revoked) throw new PortalError(404, 'NOT_FOUND', '不可访问。'); return originalRepo(identity, id); };
  adapter.members = async (identity, id) => { const members = await originalMembers(identity, id); revoked = true; return members; };
  const app = await createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: origin, NODE_ENV: 'test' }, demoAdapter: adapter, staticRoot: false }); t.after(() => app.close());
  const me = await app.inject('/api/portal/v1/me');
  const signed = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(me.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': me.json().csrfToken }, payload: { login: 'lin' } });
  const response = await app.inject({ url: '/api/portal/v1/workspace/repos', headers: { cookie: String(signed.headers['set-cookie']).split(';')[0] } });
  assert.equal(response.statusCode, 404); assert.equal(response.json().items, undefined); assert.ok(!response.body.includes('collaborators'));
});

test('workspace revalidates earlier cards after later cards finish reading', async t => {
  const adapter = new DemoAdapter(), actor = { user: { id: 1, login: 'lin', name: '林同学' } };
  const first = await adapter.createRepository(actor, { name: 'guard-first', description: 'guard first', visibility: 'private' });
  const second = await adapter.createRepository(actor, { name: 'guard-second', description: 'guard second', visibility: 'private' });
  const repo = adapter.repo.bind(adapter), members = adapter.members.bind(adapter); let revoked = false;
  adapter.repo = async (identity, id) => { if (revoked && id === first.id) throw new PortalError(404, 'NOT_FOUND', '不可访问。'); return repo(identity, id); };
  adapter.members = async (identity, id) => { const value = await members(identity, id); if (id === second.id) revoked = true; return value; };
  const app = await createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: origin, NODE_ENV: 'test' }, demoAdapter: adapter, staticRoot: false }); t.after(() => app.close());
  const me = await app.inject('/api/portal/v1/me');
  const signed = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(me.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': me.json().csrfToken }, payload: { login: 'lin' } });
  const response = await app.inject({ url: '/api/portal/v1/workspace/repos?query=guard-', headers: { cookie: String(signed.headers['set-cookie']).split(';')[0] } });
  assert.equal(response.statusCode, 404); assert.equal(response.json().items, undefined);
});
