import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { DatabaseSync } from 'node:sqlite';
import { DemoAdapter } from './demo';
import { projectMembershipRoutes } from './project-membership-routes';
import { ProjectMembershipStore } from './project-membership-store';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';
import { membershipExecutionFixture } from './project-membership-execution.test-fixture';

async function fixture(t: { after(fn: () => Promise<void>): void }, enabled = true) {
  const dir = mkdtempSync(path.join(tmpdir(), 'membership-routes-')), file = path.join(dir, 'security.sqlite'), f = membershipExecutionFixture(file);
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: 'http://127.0.0.1:4180', GITEA_URL: 'http://127.0.0.1:9999', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', SECURITY_DB_PATH: file, WEB_PROJECTS_NATIVE_MEMBERSHIP_ENABLED: String(enabled) };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.pathname === '/login/oauth/access_token') return Response.json({ access_token: 'PRIVATE-TOKEN', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (u.pathname === '/api/v1/user') return Response.json({ id: f.identity.user.id, login: f.identity.user.login, full_name: 'Writer' });
    if (u.pathname === '/api/v1/repositories/1') {
      if (f.state.denied) return new Response(null, { status: 404 }); const r = f.repo;
      return Response.json({ id: r.id, owner: { id: r.ownerId, login: r.owner, type: 'Organization' }, name: r.name, private: true, archived: r.archived, created_at: r.createdAt, updated_at: r.updatedAt, has_projects: r.projectsEnabled, has_issues: r.issuesEnabled, has_pull_requests: r.pullsEnabled, permissions: { pull: r.permissions.read, push: r.permissions.write, admin: false }, default_branch: 'main' });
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
  const send = (method: 'GET' | 'HEAD' | 'POST', suffix: string, payload?: any, override: Record<string, string> = headers) => app.inject({ method, url: '/api/portal/v1/repos/1/projects/2/membership' + suffix, headers: override, ...(payload === undefined ? {} : { payload }) });
  const restart = async (on: boolean) => { await app.close(); app = await createApp({ env: { ...env, WEB_PROJECTS_NATIVE_MEMBERSHIP_ENABLED: String(on) }, fetch: fetcher, staticRoot: false }); headers = await login(); };
  return { ...f, send, restart, get headers() { return headers; } };
}

test('native membership HTTP defaults closed authenticates first and rejects invalid media JSON selection and confirmations without dispatch', async t => {
  const f = await fixture(t, false); let r = await f.send('GET', '/reliable?targetId=13'); assert.equal(r.statusCode, 503, r.body); assert.equal((await f.send('GET', '/reliable?targetId=13', undefined, {})).statusCode, 401);
  await f.restart(true); r = await f.send('GET', '/reliable?targetId=13'); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().context.target_id, 13);
  const head = await f.send('HEAD', '/reliable?targetId=13'); assert.equal(head.statusCode, 200); assert.equal(head.body, '');
  for (const suffix of ['/reliable', '/reliable?targetId=01', '/reliable?targetId=-1', '/reliable?targetId=1&targetId=2', '/reliable?targetId=1&force=true']) assert.equal((await f.send('GET', suffix)).statusCode, 400, suffix);
  const p = await f.send('POST', '/preview', { edits: f.edits }); assert.equal(p.statusCode, 200, p.body);
  const input = { operationId: '11111111-1111-4111-8111-111111111111', edits: f.edits, expectedRevision: p.json().revision, confirm: true, nonAtomic: true };
  for (const change of [{ confirm: false }, { nonAtomic: false }, { expectedRevision: 'stale' }, { operationId: 'invalid' }, { extra: true }]) assert.equal((await f.send('POST', '/apply', { ...input, ...change })).statusCode, 400);
  assert.equal((await f.send('POST', '/apply', input, { ...f.headers, origin: 'http://attacker.invalid' })).statusCode, 403);
  assert.equal((await f.send('POST', '/apply', input, { cookie: f.headers.cookie, origin: f.headers.origin })).statusCode, 403);
  for (const payload of ['{"edits":[],"edits":[]}', '{"edits":[]}{}', Buffer.from([0xff]), ' '.repeat(65537)]) {
    const response = await f.send('POST', '/preview', payload, { ...f.headers, 'content-type': 'application/json' }); assert.ok([400, 413].includes(response.statusCode), response.body);
  }
  assert.equal(f.posts.length, 0);
});

test('native membership HTTP confirms once and recovers durable UNKNOWN read-only after restart and flag-off without replay', async t => {
  const f = await fixture(t), p = await f.send('POST', '/preview', { edits: f.edits }); assert.equal(p.statusCode, 200, p.body);
  const input = { operationId: '11111111-1111-4111-8111-111111111111', edits: f.edits, expectedRevision: p.json().revision, confirm: true, nonAtomic: true };
  f.state.drop = true; let r = await f.send('POST', '/apply', input); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().outcome, 'UNKNOWN'); assert.equal(r.json().operationId, input.operationId);
  r = await f.send('POST', '/apply', input); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().state, 'unknown'); assert.equal(f.posts.length, 1);
  await f.restart(false); assert.equal((await f.send('POST', '/apply', input)).statusCode, 503); assert.equal((await f.send('GET', '/reliable?targetId=13')).statusCode, 503);
  f.model.projects_write = false; r = await f.send('GET', '/operations/' + input.operationId); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().operation.state, 'unknown'); assert.equal(r.json().current[0].members.some((m: any) => m.issue_id === 13), true); assert.equal(f.posts.length, 1);
  f.state.denied = true; r = await f.send('GET', '/operations/' + input.operationId); assert.equal(r.statusCode, 404); assert.doesNotMatch(r.body, /PRIVATE|targetId|steps|members/);
});

test('native membership write flag is exact independent from old read flags and requires persistent nonpublic explicit storage', async () => {
  for (const env of [{ WEB_PROJECTS_NATIVE_MEMBERSHIP_ENABLED: 'yes' }, { WEB_PROJECTS_NATIVE_MEMBERSHIP_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_PROJECTS_NATIVE_MEMBERSHIP_ENABLED|SECURITY_DB_PATH/);
  const app = await createApp({ env: { MODE: 'demo', WEB_PROJECTS_READ_ENABLED: 'true', WEB_PROJECTS_VIEW_ENABLED: 'true', WEB_PROJECTS_MEMBERSHIP_ENABLED: 'true' }, staticRoot: false }); await app.close();
});

test('disabled native membership storage stays untouched unless existing recovery records would be publicly served', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'membership-disabled-')), file = path.join(dir, 'security.sqlite'); t.after(() => rmSync(dir, { recursive: true, force: true })); new DatabaseSync(file).close();
  const register = (enabled: boolean) => { const app = Fastify(); try {
    projectMembershipRoutes(app, new DemoAdapter(), { env: { SECURITY_DB_PATH: file, WEB_PROJECTS_NATIVE_MEMBERSHIP_ENABLED: String(enabled) }, staticRoots: [dir], requireUser: async () => { throw Error('Unused'); }, access: async () => { throw Error('Unused'); }, audit: () => {} }); return app;
  } catch (e) { void app.close(); throw e; } };
  await register(false).close(); assert.throws(() => register(true), /publicly served/);
  const store = new ProjectMembershipStore(file); store.close(); assert.throws(() => register(false), /publicly served/);
});
