import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { DatabaseSync } from 'node:sqlite';
import { DemoAdapter } from './demo';
import { issueRelationsRoutes } from './issue-relations-routes';
import { IssueRelationStore } from './issue-relations-store';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';
import { relationExecutionFixture } from './issue-relations.test-fixture';

async function fixture(t: { after(fn: () => Promise<void>): void }, enabled = true) {
  const dir = mkdtempSync(path.join(tmpdir(), 'relation-routes-')), file = path.join(dir, 'security.sqlite'), f = relationExecutionFixture(file);
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: 'http://127.0.0.1:4180', GITEA_URL: 'http://127.0.0.1:9999', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', SECURITY_DB_PATH: file, WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED: String(enabled) };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.pathname === '/login/oauth/access_token') return Response.json({ access_token: 'PRIVATE-TOKEN', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (u.pathname === '/api/v1/user') return Response.json({ id: f.identity.user.id, login: f.identity.user.login, full_name: 'Writer' });
    const id = u.pathname.match(/^\/api\/v1\/repositories\/(\d+)$/)?.[1];
    if (id) {
      const r = f.repos.get(Number(id)); if (!r || f.denied.has(Number(id))) return new Response(null, { status: 404 });
      return Response.json({ id: r.id, owner: { id: r.ownerId, login: r.owner, type: 'User' }, name: r.name, private: true, archived: r.archived, created_at: r.createdAt, updated_at: r.updatedAt, has_issues: r.issuesEnabled, has_pull_requests: r.pullsEnabled, permissions: { pull: r.permissions.read, push: r.permissions.write, admin: r.permissions.admin }, default_branch: 'main' });
    }
    return f.fetcher(url, init);
  };
  let app = await createApp({ env, fetch: fetcher, staticRoot: false });
  t.after(async () => { await app.close(); f.store.close(); rmSync(dir, { recursive: true, force: true }); });
  const login = async () => {
    const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0], start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
    const logged = await app.inject({ url: '/auth/callback?code=fixture&state=' + state, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302, logged.body);
    const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } }); return { cookie, origin: env.PORTAL_ORIGIN, 'x-csrf-token': me.json().csrfToken };
  };
  let headers = await login();
  const send = (method: 'GET' | 'HEAD' | 'POST', suffix: string, payload?: any, override: Record<string, string> = headers) => app.inject({ method, url: '/api/portal/v1/repos/10' + suffix, headers: override, ...(payload === undefined ? {} : { payload }) });
  const restart = async (on: boolean) => { await app.close(); app = await createApp({ env: { ...env, WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED: String(on) }, fetch: fetcher, staticRoot: false }); headers = await login(); };
  return { ...f, send, restart, headers };
}
const base = '/issue-relations', read = '/issues/1/relations/reliable?targetId=2';

test('reliable relation routes apply one-item batch and expose current authorized read with strict CSRF and input boundaries', async t => {
  const f = await fixture(t); const s = await f.send('GET', read); assert.equal(s.statusCode, 200, s.body); assert.equal(s.headers['cache-control'], 'no-store, private');
  for (const suffix of [read + '&force=1', read + '&targetId=3']) assert.equal((await f.send('GET', suffix)).statusCode, 400);
  assert.equal((await f.send('GET', read, {})).statusCode, 400); const head = await f.send('HEAD', read); assert.equal(head.statusCode, 200); assert.equal(head.body, ''); assert.equal(f.posts.length, 0);
  const p = await f.send('POST', base + '/preview', { edits: f.edits }); assert.equal(p.statusCode, 200, p.body);
  const input = { ...(await f.confirmation()), expectedRevision: p.json().revision };
  assert.equal((await f.send('POST', base + '/apply', input, { ...f.headers, origin: 'https://invalid.example' })).statusCode, 403);
  const body = JSON.stringify(input); for (const raw of [body.slice(0, -1) + ',"confirm":true}', body + '{}', body.slice(0, -1) + ',"extra":true}']) assert.equal((await f.send('POST', base + '/apply', raw, { ...f.headers, 'content-type': 'application/json' })).statusCode, 400);
  const result = await f.send('POST', base + '/apply', input); assert.equal(result.statusCode, 200, result.body); assert.equal(result.json().state, 'completed'); assert.equal(f.posts.length, 1);
  const again = await f.send('POST', base + '/apply', input); assert.equal(again.statusCode, 200, again.body); assert.equal(f.posts.length, 1);
});

test('reliable relation lost response stays durable UNKNOWN through restart, repeated apply and flag-off read-only recovery', async t => {
  const f = await fixture(t), input = await f.confirmation(); f.state.afterPost = () => { throw Error('Synthetic loss'); };
  const result = await f.send('POST', base + '/apply', input); assert.equal(result.statusCode, 503, result.body); assert.equal(result.json().outcome, 'UNKNOWN'); assert.doesNotMatch(result.body, /PRIVATE|peer/); assert.equal(f.posts.length, 1);
  await f.restart(true); let r = await f.send('GET', base + '/operations/' + input.operationId); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().operation.state, 'unknown'); assert.equal(r.json().current[0].relations[0].target.id, 2);
  r = await f.send('POST', base + '/apply', input); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().state, 'unknown'); assert.equal(f.posts.length, 1);
  await f.restart(false); assert.equal((await f.send('GET', read)).statusCode, 503); assert.equal((await f.send('POST', base + '/apply', input)).statusCode, 503);
  r = await f.send('GET', base + '/operations/' + input.operationId); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().operation.state, 'unknown'); assert.equal(f.posts.length, 1);
  f.denied.add(20); r = await f.send('GET', base + '/operations/' + input.operationId); assert.equal(r.statusCode, 404); assert.doesNotMatch(r.body, /PRIVATE|issueId|targetId|steps|peer/);
});

test('reliable relation feature is strictly configured and requires explicit durable storage outside public roots', async () => {
  for (const env of [{ WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED: 'yes' }, { WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED|SECURITY_DB_PATH/);
  const app = await createApp({ env: { MODE: 'demo' }, staticRoot: false }); await app.close();
});

test('disabled relation routes preserve unrelated custom static storage configuration but protect existing operation records', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'relation-disabled-')), file = path.join(dir, 'security.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  new DatabaseSync(file).close();
  const register = (enabled: boolean) => {
    const app = Fastify();
    try {
      issueRelationsRoutes(app, new DemoAdapter(), { env: { SECURITY_DB_PATH: file, WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED: String(enabled) }, staticRoots: [dir], requireUser: async () => { throw Error('Unused'); }, access: async () => { throw Error('Unused'); }, audit: () => {} });
      return app;
    } catch (e) { void app.close(); throw e; }
  };
  await register(false).close();
  assert.throws(() => register(true), /publicly served/);
  const store = new IssueRelationStore(file); store.close();
  assert.throws(() => register(false), /publicly served/);
});

test('legacy read-only relation flag never enables guarded typed writes or requires their durable storage', async () => {
  const app = await createApp({ env: { MODE: 'demo', WEB_ISSUE_RELATIONS_ENABLED: 'true' }, staticRoot: false });
  await app.close();
});
