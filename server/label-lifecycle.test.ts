import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';

const origin = 'http://127.0.0.1:4180', root = '/api/portal/v1/repos/10/labels/1';
const flags = { WEB_ISSUE_LABELS_ENABLED: 'true', WEB_LABEL_LIFECYCLE_ENABLED: 'true' };
const label = () => ({ id: 1, name: 'old label', color: '00aabb', description: 'old description', exclusive: false, is_archived: false });
async function fixture(t: { after: (fn: () => Promise<void>) => void }, env: NodeJS.ProcessEnv = flags) {
  const repo: any = { id: 10, owner: { id: 1, login: 'owner' }, name: 'target', private: true, archived: false, default_branch: 'main', permissions: { pull: true, push: true, admin: true } };
  const state = { row: label() as any, actor: 1, denied: false, reads: 0, bindings: [1, 2], hook: undefined as undefined | ((path: string, method: string) => Promise<Response | void> | Response | void), afterWrite: undefined as undefined | (() => Promise<void> | void) };
  const calls: { path: string; method: string; body: any }[] = [];
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', ...env }, staticRoot: false, fetch: async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET', body = init?.body && new Headers(init.headers).get('content-type') === 'application/json' ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, method, body }); const override = await state.hook?.(path, method); if (override) return override;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: 'label-fixture', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (path === '/api/v1/user') return Response.json({ id: state.actor, login: state.actor === 1 ? 'owner' : 'other', full_name: 'Fixture' });
    if (state.denied) return new Response(null, { status: 404 });
    if (path === '/api/v1/repositories/10') return Response.json(repo);
    if (path === '/api/v1/repos/owner/target/labels/1') {
      if (method === 'GET') { state.reads++; return state.row ? Response.json(state.row) : new Response(null, { status: 404 }); }
      if (method === 'PATCH') { Object.assign(state.row, body); await state.afterWrite?.(); return Response.json(state.row); }
      if (method === 'DELETE') { state.row = null; state.bindings = state.bindings.filter(id => id !== 1); await state.afterWrite?.(); return new Response(null, { status: 204 }); }
    }
    return new Response(null, { status: 404 });
  } });
  t.after(() => app.close()); const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), query = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fixture&state=' + query, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302);
  const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } }), headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
  const send = (method: 'GET' | 'POST' | 'PATCH' | 'HEAD', suffix = '', payload?: any, customHeaders = headers) => app.inject({ method, url: root + suffix, headers: customHeaders, ...(payload === undefined ? {} : { payload }) });
  const snapshot = async () => { const r = await send('GET'); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const writes = () => calls.filter(c => ['PATCH', 'DELETE'].includes(c.method));
  const input = (revision: string, remove = false) => ({ expectedRevision: revision, nonAtomic: true, confirm: true, ...(remove ? { confirmDetach: true } : { name: 'new label', color: '112233', description: 'new description' }) });
  return { app, state, repo, calls, headers, send, snapshot, writes, input };
}

test('label lifecycle defaults off and depends on the existing label module', async t => {
  const f = await fixture(t, {}); assert.equal((await f.send('GET')).statusCode, 503); assert.equal(f.writes().length, 0);
  await assert.rejects(createApp({ env: { MODE: 'demo', WEB_LABEL_LIFECYCLE_ENABLED: 'true' }, staticRoot: false }), /WEB_ISSUE_LABELS_ENABLED/);
  await assert.rejects(createApp({ env: { MODE: 'demo', WEB_LABEL_LIFECYCLE_ENABLED: 'yes' }, staticRoot: false }), /WEB_LABEL_LIFECYCLE_ENABLED/);
});
test('label detail is a bound no-store snapshot; edit preserves definition identity and flags', async t => {
  const f = await fixture(t), before = await f.snapshot(); assert.match(before.revision, /^[a-f0-9]{64}$/); assert.equal(before.nonAtomic, true); assert.equal(before.deletionDetachesAll, true);
  const r = await f.send('PATCH', '', f.input(before.revision)); assert.equal(r.statusCode, 200, r.body); assert.notEqual(r.json().revision, before.revision); assert.equal(r.json().label.id, 1); assert.equal(r.json().label.name, 'new label'); assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.equal(f.writes().length, 1); assert.deepEqual(f.writes()[0].body, { name: 'new label', color: '112233', description: 'new description' }); assert.equal(f.state.row.exclusive, false); assert.equal(f.state.row.is_archived, false);
});
test('label deletion explicitly confirms all bindings and verifies absence without altering other bindings', async t => {
  const f = await fixture(t), before = await f.snapshot(); const r = await f.send('POST', '/delete', f.input(before.revision, true)); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { id: 1, deleted: true, nonAtomic: true }); assert.deepEqual(f.state.bindings, [2]); assert.equal(f.writes().length, 1); assert.equal(f.writes()[0].method, 'DELETE'); assert.equal(f.writes()[0].body, undefined);
});
test('label stale observation, foreign ID and unsupported definitions reject before dispatch', async t => {
  const f = await fixture(t), before = await f.snapshot(); f.state.row.name = 'changed'; assert.equal((await f.send('PATCH', '', f.input(before.revision))).statusCode, 409);
  assert.equal((await f.app.inject({ method: 'GET', url: root.replace('/labels/1', '/labels/99'), headers: f.headers })).statusCode, 404);
  for (const extra of [{ exclusive: true }, { is_archived: true }, { name: 'area/scope' }, { name: 'area::scope' }]) { f.state.row = { ...label(), ...extra }; assert.equal((await f.send('GET')).statusCode, 422); }
  assert.equal(f.writes().length, 0);
});
test('label strict input rejects missing confirmations, unknown fields, invalid revisions and unsafe fields', async t => {
  const f = await fixture(t), before = await f.snapshot(), input = f.input(before.revision);
  for (const extra of [{ confirm: false }, { nonAtomic: false }, { expectedRevision: 'x' }, { owner: 'other' }, { exclusive: true }, { name: 'a/b' }, { name: 'a::b' }, { name: '\nbad' }, { color: '#aabbcc' }, { description: '\u0000' }]) assert.equal((await f.send('PATCH', '', { ...input, ...extra })).statusCode, 400, JSON.stringify(extra));
  const deletion = f.input(before.revision, true); delete (deletion as any).confirmDetach; assert.equal((await f.send('POST', '/delete', deletion)).statusCode, 400);
  for (const suffix of ['?extra=x', '?expectedRevision=x']) assert.equal((await f.send('GET', suffix)).statusCode, 400);
  for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.send(method, '', { unexpected: true })).statusCode, 400);
  assert.equal(f.writes().length, 0);
});
test('label read-only and archived writes remain blocked', async t => {
  const f = await fixture(t), before = await f.snapshot(); f.repo.permissions.push = false;
  for (const [method, suffix, remove] of [['PATCH', '', false], ['POST', '/delete', true]] as const) assert.equal((await f.send(method, suffix, f.input(before.revision, remove))).statusCode, 403);
  f.repo.permissions.push = true; f.repo.archived = true; assert.equal((await f.send('PATCH', '', f.input(before.revision))).statusCode, 409); assert.equal(f.writes().length, 0);
});
test('label second observation catches concurrent changes and last preflight catches revocation', async t => {
  const f = await fixture(t), before = await f.snapshot(); let reads = 0;
  f.state.hook = (p, m) => { if (p.endsWith('/labels/1') && m === 'GET' && ++reads === 2) f.state.row.description = 'raced'; };
  assert.equal((await f.send('PATCH', '', f.input(before.revision))).statusCode, 409); assert.equal(f.writes().length, 0);
  f.state.hook = undefined; const current = await f.snapshot(); reads = 0;
  f.state.hook = (p, m) => { if (p.endsWith('/labels/1') && m === 'GET' && ++reads === 2) f.repo.permissions.push = false; };
  assert.equal((await f.send('PATCH', '', f.input(current.revision))).statusCode, 403); assert.equal(f.writes().length, 0);
});
test('label context rename or native identity change discards detail', async t => {
  const f = await fixture(t); f.state.hook = (p, m) => { if (p.endsWith('/labels/1') && m === 'GET') f.repo.name = 'renamed'; };
  const r = await f.send('GET'); assert.equal(r.statusCode, 409); assert.doesNotMatch(r.body, /old description/);
  f.repo.name = 'target'; f.state.hook = (p, m) => { if (p.endsWith('/labels/1') && m === 'GET') f.state.actor = 2; };
  assert.equal((await f.send('GET')).statusCode, 401);
});
test('label applied PATCH or DELETE with lost reply is unknown and never retried', async t => {
  for (const remove of [false, true]) {
    const f = await fixture(t), before = await f.snapshot(); f.state.afterWrite = () => { throw new Error('Reply lost after applying write'); };
    const r = await f.send(remove ? 'POST' : 'PATCH', remove ? '/delete' : '', f.input(before.revision, remove)); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'LABEL_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.equal(remove ? f.state.row : f.state.row.name, remove ? null : 'new label');
  }
});
test('label post-write failure or revocation cannot become a success or leak a snapshot', async t => {
  for (const kind of ['mismatch', 'revoke', 'delete-still-present'] as const) {
    const f = await fixture(t), before = await f.snapshot(), remove = kind === 'delete-still-present';
    f.state.afterWrite = () => { if (kind === 'revoke') f.state.denied = true; else f.state.row = label(); };
    const r = await f.send(remove ? 'POST' : 'PATCH', remove ? '/delete' : '', f.input(before.revision, remove)); assert.equal(r.statusCode, 503); assert.doesNotMatch(r.body, /old description/); assert.equal(f.writes().length, 1);
  }
});
test('label CSRF, logout and maintenance block writes independently', async t => {
  const f = await fixture(t), before = await f.snapshot(); assert.equal((await f.send('PATCH', '', f.input(before.revision), { ...f.headers, 'x-csrf-token': '' })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200); assert.equal((await f.send('GET')).statusCode, 401); assert.equal((await f.send('PATCH', '', f.input(before.revision))).statusCode, 403); assert.equal(f.writes().length, 0);
  const m = await fixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); assert.equal((await m.send('PATCH', '', m.input('a'.repeat(64)))).statusCode, 503); assert.equal(m.writes().length, 0);
});
test('label deleted-resource 404 does not mask revoked repository authorization', async t => {
  const f = await fixture(t), before = await f.snapshot();
  f.state.afterWrite = () => { f.state.hook = (p, m) => { if (p.endsWith('/labels/1') && m === 'GET') { f.state.denied = true; return new Response(null, { status: 404 }); } }; };
  const r = await f.send('POST', '/delete', f.input(before.revision, true)); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'LABEL_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1);
});
