import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { loginScopes } from './management-auth';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { OrganizationLabels } from './organization-labels';
import type { Identity } from './domain';

const origin = 'http://127.0.0.1:4180', orgRoot = '/api/portal/v1/orgs/lab/labels', repoRoot = '/api/portal/v1/repos/10';
const flags = { WEB_ORGANIZATION_READ_ENABLED: 'true', WEB_ORGANIZATION_WRITE_ENABLED: 'true', WEB_ISSUE_LABELS_ENABLED: 'true', WEB_ISSUE_ADVANCED_LABELS_ENABLED: 'true' };
const label = (id = 20, extra = {}) => ({ id, name: 'stage/one', color: '00aabb', description: 'PRIVATE description', exclusive: true, is_archived: false, ...extra });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const org = { id: 3, name: 'lab', full_name: 'Lab' }, repo = { id: 10, name: 'target', owner: { id: 3, login: 'lab', type: 'Organization' }, private: true, archived: false, has_issues: true, permissions: { pull: true, push: false, admin: false } };
  const state = { labels: [label()], owner: true, denied: false, proof: true, scopes: loginScopes(env), after: undefined as undefined | (() => void), hook: undefined as undefined | ((p: string, m: string, q: string) => Response | void) };
  const calls: { path: string; method: string; body: any }[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), p = u.pathname, m = init?.method || 'GET', body = init?.body && new Headers(init.headers).get('content-type') === 'application/json' ? JSON.parse(String(init.body)) : undefined; calls.push({ path: p, method: m, body }); const override = state.hook?.(p, m, u.search); if (override) return override;
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'org-owner-fixture-token', token_type: 'bearer', expires_in: 3600, scope: state.scopes.join(' ') });
    if (p === '/api/v1/user') return Response.json({ id: 1, login: 'alice', full_name: 'Alice' });
    if (state.denied) return new Response(null, { status: 404 });
    if (p === '/api/v1/orgs/lab') return Response.json(org);
    if (p === '/api/v1/users/alice/orgs/lab/permissions') return Response.json({ is_owner: state.owner, can_write: true });
    if (p === '/api/v1/repositories/10') return Response.json(repo);
    if (p.endsWith('/labels/catalog')) { const page = Number(u.searchParams.get('page')); return Response.json({ repository_id: 10, owner_id: 3, owner_type: 'Organization', labels: page === 1 ? [{ label: label(5, { name: 'local' }), repository_id: 10, organization_id: 0 }, { label: state.labels[0], repository_id: 0, organization_id: 3 }] : [] }, { headers: { 'x-gitea-label-catalog': 'repo-owner-v1', 'x-total-count': '2' } }); }
    if (p === '/api/v1/orgs/lab/labels') {
      if (m === 'POST') { const row = label(100, { ...body }); state.labels.push(row); state.after?.(); return Response.json(row, { status: 201 }); }
      const page = Number(u.searchParams.get('page') || '1'), limit = Number(u.searchParams.get('limit') || '20'); return Response.json(state.labels.slice((page - 1) * limit, page * limit), { headers: { ...(state.proof ? { 'x-gitea-organization-label-create': 'flags-v1' } : {}), 'x-total-count': String(state.labels.length) } });
    }
    const definition = /^\/api\/v1\/orgs\/lab\/labels\/(\d+)$/.exec(p);
    if (definition) { const id = Number(definition[1]), row = state.labels.find(l => l.id === id); if (!row) return new Response(null, { status: 404 }); if (m === 'PATCH') { Object.assign(row, body); state.after?.(); } if (m === 'DELETE') { state.labels = state.labels.filter(l => l.id !== id); state.after?.(); return new Response(null, { status: 204 }); } return Response.json(row); }
    return new Response(null, { status: 404 });
  };
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', ...env }, fetch: fetcher, staticRoot: false }); t.after(() => app.close());
  const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0]; const start = await app.inject('/auth/login'), stateParam = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fixture&state=' + stateParam, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302); const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } }), headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
  const send = (method: 'GET' | 'HEAD' | 'POST' | 'PATCH', suffix = '', body?: any, root = orgRoot) => app.inject({ method, url: root + suffix, headers, ...(body === undefined ? {} : { payload: body }) });
  const writes = () => calls.filter(c => c.path.startsWith('/api/') && !['GET', 'HEAD'].includes(c.method));
  const input = (extra = {}) => ({ name: 'stage/new', color: 'AABBCC', description: 'New\nmultiline', exclusive: true, archived: true, confirm: true, nonAtomic: true, ...extra });
  return { app, state, repo, org, send, headers, calls, writes, input, fetcher };
}

test('repo reader discovers complete source-aware labels without organization ownership or write access', async t => {
  const f = await fixture(t, { ...flags, WEB_ORGANIZATION_WRITE_ENABLED: 'false' }), r = await f.send('GET', '/labels/catalog', undefined, repoRoot); assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().complete, true); assert.deepEqual(r.json().items.map((x: any) => [x.label.id, x.source]), [[5, { kind: 'repository', id: 10 }], [20, { kind: 'organization', id: 3 }]]); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(f.writes().length, 0); assert.ok(!f.calls.some(c => c.path.startsWith('/api/v1/orgs/')));
});
test('organization owner creates full initial archived definition once and reads matching scoped revision', async t => {
  const f = await fixture(t), r = await f.send('POST', '/management', f.input()); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().label.archived, true); assert.deepEqual(r.json().org, { id: 3, login: 'lab' }); assert.match(r.json().revision, /^[a-f0-9]{64}$/); assert.equal(f.writes().length, 1); assert.deepEqual(Object.keys(f.writes()[0].body).sort(), ['color', 'description', 'exclusive', 'is_archived', 'name']);
});

test('catalog and org governance retain independent default-off gates and unsupported demo refusal', async t => {
  const f = await fixture(t, { WEB_ISSUE_LABELS_ENABLED: 'true' }); assert.equal((await f.send('GET', '/labels/catalog', undefined, repoRoot)).statusCode, 503); assert.equal((await f.send('GET', '/management')).statusCode, 503); assert.equal(f.writes().length, 0);
  const demo = await createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: origin, ...flags }, staticRoot: false }); t.after(() => demo.close());
  const anon = await demo.inject('/api/portal/v1/me'), logged = await demo.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } }); assert.equal(logged.statusCode, 200);
  const cookie = String(logged.headers['set-cookie']).split(';')[0];
  for (const url of [orgRoot + '/management', repoRoot + '/labels/catalog']) assert.equal((await demo.inject({ url, headers: { cookie } })).statusCode, 422);
});
test('org member repository writer and broad or old grants never become organization owners', async t => {
  const f = await fixture(t); f.state.owner = false;
  for (const [m, suffix, body] of [['GET', '/20/management', undefined], ['POST', '/management', f.input()], ['POST', '/20/management/delete', { expectedRevision: 'a'.repeat(64), confirm: true, nonAtomic: true, confirmDetach: true }]] as const) assert.equal((await f.send(m, suffix, body)).statusCode, 403);
  assert.equal(f.writes().length, 0);
});
test('org full edit preserves explicit archive and exclusive flags, then explicit unarchive, without implicit defaults', async t => {
  const f = await fixture(t), first = await f.send('GET', '/20/management'); assert.equal(first.statusCode, 200, first.body);
  const r = await f.send('PATCH', '/20/management', { ...f.input(), expectedRevision: first.json().revision }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().label.archived, true); assert.equal(r.json().label.description, 'New\nmultiline');
  const s = await f.send('PATCH', '/20/management', { ...f.input({ archived: false, exclusive: false, name: 'plain' }), expectedRevision: r.json().revision }); assert.equal(s.statusCode, 200, s.body); assert.equal(s.json().label.archived, false); assert.equal(s.json().label.exclusive, false); assert.equal(f.writes().length, 2);
});
test('org unknown fields bad bytes missing flags invalid confirmation and destructive confirmation reject before dispatch', async t => {
  const f = await fixture(t), revision = (await f.send('GET', '/20/management')).json().revision;
  for (const patch of [{ extra: true }, { archived: undefined }, { exclusive: null }, { name: 'bad\nname' }, { name: '\ud800' }, { description: '\ud800' }, { color: '#aabbcc' }, { confirm: false }, { nonAtomic: false }, { name: 'x'.repeat(51) }, { description: 'x'.repeat(201) }]) assert.equal((await f.send('PATCH', '/20/management', { ...f.input(), expectedRevision: revision, ...patch })).statusCode, 400);
  assert.equal((await f.send('POST', '/20/management/delete', { expectedRevision: revision, confirm: true, nonAtomic: true })).statusCode, 400); assert.equal(f.writes().length, 0);
});
test('org stale revisions and foreign label IDs cannot overwrite or delete anything', async t => {
  const f = await fixture(t), r = await f.send('GET', '/20/management'); f.state.labels[0].description = 'External change';
  assert.equal((await f.send('PATCH', '/20/management', { ...f.input(), expectedRevision: r.json().revision })).statusCode, 409); assert.equal((await f.send('GET', '/99/management')).statusCode, 404); assert.equal((await f.send('POST', '/99/management/delete', { expectedRevision: r.json().revision, confirm: true, nonAtomic: true, confirmDetach: true })).statusCode, 404); assert.equal(f.writes().length, 0);
});
test('org creation demands native initial-archive proof and never compensates with a second PATCH', async t => {
  const f = await fixture(t); f.state.proof = false; assert.equal((await f.send('POST', '/management', f.input())).statusCode, 422); assert.equal(f.writes().length, 0);
});
test('org catalog reads actual EOF, rejects cap overflow and does not truncate', async t => {
  const f = await fixture(t); f.state.labels = Array.from({ length: 200 }, (_, n) => label(n + 1)); const r = await f.send('GET', '/management'); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().items.length, 200); assert.equal(r.json().complete, true);
  assert.equal((await f.send('POST', '/management', f.input())).statusCode, 413); f.state.labels.push(label(201)); assert.equal((await f.send('GET', '/management')).statusCode, 413); assert.equal(f.writes().length, 0);
});
test('org catalog malformed UTF8 missing total duplicate IDs and observation changes return no partial data', async t => {
  for (const kind of ['utf8', 'total', 'duplicate', 'changed']) {
    const f = await fixture(t); let reads = 0;
    f.state.hook = (p, m, q) => { if (p !== '/api/v1/orgs/lab/labels') return; reads++; const headers = { 'x-gitea-organization-label-create': 'flags-v1', 'x-total-count': kind === 'duplicate' ? '2' : '1' };
      if (kind === 'utf8') return new Response(Buffer.from([255]), { headers }); if (kind === 'total') return Response.json([], { headers }); if (kind === 'duplicate') return Response.json([label(), label()], { headers });
      if (kind === 'changed' && reads === 3) f.state.labels[0].description = 'Changed between observations'; };
    const r = await f.send('GET', '/management'); assert.equal(r.statusCode, kind === 'changed' ? 409 : 502, r.body); assert.doesNotMatch(r.body, /PRIVATE/); assert.equal(f.writes().length, 0);
  }
});
test('org post-dispatch ownership or identity loss reports503 unknown with one retained write', async t => {
  for (const kind of ['create', 'edit', 'delete']) {
    const f = await fixture(t), revision = (await f.send('GET', '/20/management')).json().revision; f.state.after = () => { f.state.owner = false; };
    const r = await f.send(kind === 'edit' ? 'PATCH' : 'POST', kind === 'create' ? '/management' : '/20/management' + (kind === 'delete' ? '/delete' : ''), kind === 'delete' ? { expectedRevision: revision, confirm: true, nonAtomic: true, confirmDetach: true } : { ...f.input(), ...(kind === 'edit' ? { expectedRevision: revision } : {}) });
    assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'ORGANIZATION_LABEL_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.equal(f.state.labels.length, kind === 'create' ? 2 : kind === 'delete' ? 0 : 1);
  }
});
test('org native false success flags are unknown and no followup repair is issued', async t => {
  const f = await fixture(t); f.state.after = () => { f.state.labels.at(-1)!.is_archived = false; }; const r = await f.send('POST', '/management', f.input()); assert.equal(r.statusCode, 503, r.body); assert.equal(f.writes().length, 1); assert.equal(f.state.labels.length, 2);
});
test('org delete accepts actual404 only, while hidden403 is uncertain, and does not resurrect definitions', async t => {
  for (const denied of [false, true]) { const f = await fixture(t), revision = (await f.send('GET', '/20/management')).json().revision;
    if (denied) f.state.after = () => { f.state.hook = (p, m) => p === '/api/v1/orgs/lab/labels/20' && m === 'GET' ? new Response(null, { status: 403 }) : undefined; };
    const r = await f.send('POST', '/20/management/delete', { expectedRevision: revision, confirm: true, nonAtomic: true, confirmDetach: true }); assert.equal(r.statusCode, denied ? 503 : 200, r.body); assert.equal(f.writes().length, 1); assert.equal(f.state.labels.length, 0);
  }
});
test('catalog observes reader current role, Issue enablement and source changes without permitting metadata writes', async t => {
  const f = await fixture(t, { ...flags, WEB_ORGANIZATION_WRITE_ENABLED: 'false' }); f.repo.archived = true; assert.equal((await f.send('GET', '/labels/catalog', undefined, repoRoot)).statusCode, 200);
  f.repo.has_issues = false; assert.equal((await f.send('GET', '/labels/catalog', undefined, repoRoot)).statusCode, 422); f.repo.has_issues = true;
  let reads = 0; f.state.hook = p => { if (p.endsWith('/labels/catalog') && ++reads === 3) f.state.labels[0].description = 'Changed source'; };
  assert.equal((await f.send('GET', '/labels/catalog', undefined, repoRoot)).statusCode, 409); assert.equal(f.writes().length, 0);
});
test('new read routes preserve HEAD strict query/body CSRF and logout behavior', async t => {
  const f = await fixture(t); for (const suffix of ['/management', '/20/management']) { const h = await f.send('HEAD', suffix); assert.equal(h.statusCode, 200, h.body); assert.equal(h.body, ''); assert.equal((await f.send('GET', suffix + '?page=1')).statusCode, 400); assert.equal((await f.send('GET', suffix, {})).statusCode, 400); }
  assert.equal((await f.app.inject({ method: 'POST', url: orgRoot + '/management', headers: { cookie: f.headers.cookie }, payload: f.input() })).statusCode, 403);
  await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.send('GET', '/20/management')).statusCode, 401); assert.equal(f.writes().length, 0);
});

test('organization service rejects old broad and duplicate grants before reading private organization data', async t => {
  const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: origin }, f.fetcher);
  for (const scopes of [[...OAUTH_SCOPES], [...loginScopes(flags), 'all'], [...loginScopes(flags), 'write:organization']]) {
    const identity: Identity = { user: { id: 1, login: 'alice', name: 'Alice' }, accessToken: 'test-token', oauthScopes: scopes }, n = f.calls.length;
    await assert.rejects(() => OrganizationLabels.open(adapter, async () => identity, 'lab', () => assert.fail('No audit')), (e: any) => e.status === 403);
    assert.equal(f.calls.length, n);
  }
});

test('organization revision and final guards bind current actor token grant and stable organization ID', async t => {
  for (const kind of ['actor', 'token', 'grant', 'org']) {
    const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: origin }, f.fetcher);
    let identity: Identity = { user: { id: 1, login: 'alice', name: 'Alice' }, accessToken: 'test-token', oauthScopes: loginScopes(flags) };
    const c = await OrganizationLabels.open(adapter, async () => identity, 'lab', () => assert.fail('No audit')), snapshot = await c.snapshot(20);
    if (kind === 'actor') identity = { ...identity, user: { ...identity.user, id: 2 } };
    if (kind === 'token') identity = { ...identity, accessToken: 'rotated-token' };
    if (kind === 'grant') identity = { ...identity, oauthScopes: [...OAUTH_SCOPES] };
    if (kind === 'org') f.org.id = 4;
    await assert.rejects(() => c.mutate(20, { ...f.input(), expectedRevision: snapshot.revision }, false), (e: any) => [401, 403, 409].includes(e.status)); assert.equal(f.writes().length, 0);
  }
});

test('organization audit or transport failure after applied create is unknown without repair or retry', async t => {
  for (const transport of [false, true]) {
    const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: origin }, f.fetcher);
    const identity: Identity = { user: { id: 1, login: 'alice', name: 'Alice' }, accessToken: 'test-token', oauthScopes: loginScopes(flags) };
    const c = await OrganizationLabels.open(adapter, async () => identity, 'lab', () => { throw Error('audit unavailable'); });
    if (transport) f.state.after = () => { throw Error('response lost'); };
    await assert.rejects(() => c.create(f.input()), (e: any) => e.status === 503 && e.code === 'ORGANIZATION_LABEL_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.equal(f.state.labels.length, 2);
  }
});
