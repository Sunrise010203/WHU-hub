import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { MetadataContext, metadataFlag, metadataInput, metadataId, metadataPage } from './issue-metadata';
import { milestoneState } from './issue-milestones';

const origin = 'http://127.0.0.1:4180', root = '/api/portal/v1/repos/10';
const flags = { WEB_ISSUE_LABELS_ENABLED: 'true', WEB_ISSUE_ASSIGNEES_ENABLED: 'true', WEB_ISSUE_MILESTONES_ENABLED: 'true' };
const user = (id: number) => ({ id, login: id === 1 ? 'owner' : 'member', full_name: id === 1 ? 'Owner' : 'Member' });
const label = (id: number, extra = {}) => ({ id, name: `label-${id}`, color: '00aabb', description: '', exclusive: false, is_archived: false, ...extra });
const milestone = (id: number, extra = {}) => ({ id, title: `Milestone ${id}`, description: '', state: 'open', open_issues: 0, closed_issues: 0, due_on: null, ...extra });
async function fixture(t: { after: (fn: () => Promise<void>) => void }, env: NodeJS.ProcessEnv = flags) {
  const repo: any = { id: 10, owner: { id: 1, login: 'owner' }, name: 'target', private: true, archived: false, has_issues: true, default_branch: 'main', permissions: { pull: true, push: true, admin: true } };
  const labels = new Map<number, any>([[1, label(1)], [2, label(2, { exclusive: true })], [3, label(3, { is_archived: true })]]), milestones = new Map<number, any>([[1, milestone(1)], [2, milestone(2, { state: 'closed' })]]);
  const issue: any = { number: 1, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY', state: 'open', labels: [], assignees: [], milestone: null };
  const state = { denied: false, eligible: [user(1), user(2)] as any, hook: undefined as undefined | ((path: string, method: string) => Promise<Response | undefined> | Response | undefined) };
  const calls: Array<{ path: string; method: string; body: any }> = [];
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), path = u.pathname, method = init?.method || 'GET';
    const body = init?.body && new Headers(init.headers).get('content-type') === 'application/json' ? JSON.parse(String(init.body)) : undefined; calls.push({ path, method, body });
    const override = await state.hook?.(path, method); if (override) return override;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: 'fake-metadata-token', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (path === '/api/v1/user') return Response.json(user(1));
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fake-metadata-token');
    if (state.denied) return new Response(null, { status: 404 });
    if (path === '/api/v1/repositories/10') return Response.json(repo);
    const suffix = path.replace('/api/v1/repos/owner/target', '');
    const page = (rows: any[]) => { const size = Number(u.searchParams.get('limit') || 20), p = Number(u.searchParams.get('page') || 1); return rows.slice((p - 1) * size, p * size); };
    const found = (v: any) => v ? Response.json(v) : new Response(null, { status: 404 });
    if (suffix === '/assignees') return Response.json(state.eligible);
    if (suffix === '/labels' && method === 'GET') return Response.json(page([...labels.values()]));
    if (suffix === '/labels' && method === 'POST') { const row = label(100, body); labels.set(100, row); return Response.json(row, { status: 201 }); }
    if (/^\/labels\/\d+$/.test(suffix)) return found(labels.get(Number(suffix.split('/').at(-1))));
    if (suffix === '/milestones' && method === 'GET') return Response.json(page([...milestones.values()].filter(m => !u.searchParams.get('state') || u.searchParams.get('state') === 'all' || u.searchParams.get('state') === m.state)));
    if (suffix === '/milestones' && method === 'POST') { const row = milestone(100, body); milestones.set(100, row); return Response.json(row, { status: 201 }); }
    if (/^\/milestones\/\d+$/.test(suffix)) { const row = milestones.get(Number(suffix.split('/').at(-1))); if (!row) return found(null); if (method === 'PATCH') Object.assign(row, body); return Response.json(row, { headers: { 'X-Gitea-Milestone-State-Only': 'preserve-v1' } }); }
    if (suffix.startsWith('/issues/2')) return Response.json({ ...issue, number: 2, pull_request: { url: 'do-not-expose' } });
    if (suffix === '/issues/1' && method === 'GET') return Response.json(issue);
    if (suffix === '/issues/1' && method === 'PATCH') { issue.milestone = body.milestone === 0 ? null : milestones.get(body.milestone); return Response.json(issue, { status: 201 }); }
    if (suffix === '/issues/1/labels') {
      if (method === 'POST') for (const id of body.labels) if (!issue.labels.some((r: any) => r.id === id)) issue.labels.push(labels.get(id));
      return Response.json(issue.labels);
    }
    if (/^\/issues\/1\/labels\/\d+$/.test(suffix) && method === 'DELETE') { issue.labels = issue.labels.filter((r: any) => r.id !== Number(suffix.split('/').at(-1))); return new Response(null, { status: 204 }); }
    if (suffix === '/issues/1/assignees') {
      if (method === 'POST') for (const login of body.assignees) { const u = state.eligible.find((r: any) => r.login === login); if (u && !issue.assignees.some((r: any) => r.id === u.id)) issue.assignees.push(u); }
      if (method === 'DELETE') issue.assignees = issue.assignees.filter((r: any) => !body.assignees.includes(r.login));
      return Response.json(issue, { status: method === 'POST' ? 201 : 200 });
    }
    return new Response(null, { status: 404 });
  };
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'fake', ...env }, fetch: fetcher, staticRoot: false }); t.after(() => app.close());
  const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), stateQuery = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fake&state=' + stateQuery, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302);
  const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  const headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
  const send = (method: any, suffix: string, payload?: any) => app.inject({ method, url: root + suffix, headers, ...(payload === undefined ? {} : { payload }) });
  const writes = () => calls.filter(c => c.path.startsWith('/api/v1/repos/') && c.method !== 'GET');
  return { app, repo, labels, milestones, issue, state, calls, headers, send, writes, fetcher };
}

test('metadata flags strictly default off and inputs do not coerce IDs or permit unknown keys', () => {
  assert.equal(metadataFlag({}, 'WEB_ISSUE_LABELS_ENABLED'), false);
  for (const value of ['', 'TRUE', '1', 'yes']) assert.throws(() => metadataFlag({ WEB_ISSUE_LABELS_ENABLED: value }, 'WEB_ISSUE_LABELS_ENABLED'));
  for (const value of ['01', '0', '1e2', '9007199254740992', 1, null]) assert.throws(() => metadataId(value));
  assert.equal(metadataId('12'), 12); assert.equal(metadataPage({}), 1);
  for (const value of [{ page: ['1', '2'] }, { page: '10001' }, { limit: '20' }]) assert.throws(() => metadataPage(value));
  assert.throws(() => metadataInput({ name: 'x', extra: true }, ['name']));
});

test('state-only milestone close and reopen use proven native partial update without resubmitting deadline', async t => {
  const f = await fixture(t), dueOn = '2028-06-07T23:59:59+08:00', row = f.milestones.get(1); row.due_on = dueOn;
  f.state.hook = (path, method) => {
    if (path.endsWith('/milestones/1') && method === 'PATCH') { const body = f.calls.at(-1)!.body; Object.assign(row, { state: body.state }); return Response.json(row, { headers: { 'X-Gitea-Milestone-State-Only': 'preserve-v1' } }); }
  };
  for (const state of ['closed', 'open']) {
    const r = await f.send('PATCH', '/milestones/1', { state }); assert.equal(r.statusCode, 200, r.body); assert.equal(row.due_on, dueOn);
    assert.deepEqual(Object.keys(r.json()).sort(), ['closedIssues', 'description', 'id', 'openIssues', 'state', 'title']); assert.deepEqual(f.writes().at(-1)!.body, { state });
  }
  assert.equal(f.writes().length, 2);
});

test('milestone state rejects unproven native semantics rather than replaying or clearing any deadline', async t => {
  for (const due_on of [null, '2028-06-07T03:04:05Z']) {
    const f = await fixture(t); f.milestones.get(1).due_on = due_on;
    f.state.hook = (path, method) => path.endsWith('/milestones/1') && method === 'GET' ? Response.json(f.milestones.get(1)) : undefined;
    const r = await f.send('PATCH', '/milestones/1', { state: 'closed' }); assert.equal(r.statusCode, 422, r.body); assert.equal(r.json().error.code, 'MILESTONE_STATE_UNSUPPORTED'); assert.equal(f.writes().length, 0); assert.equal(f.milestones.get(1).due_on, due_on);
  }
});
test('milestone state preserves arbitrary native timestamp as well as null without sending due_on', async t => {
  for (const due_on of [null, '2028-06-07T03:04:05Z', '2028-06-07T23:59:59+08:00']) {
    const f = await fixture(t); f.milestones.get(1).due_on = due_on;
    const r = await f.send('PATCH', '/milestones/1', { state: 'closed' }); assert.equal(r.statusCode, 200, r.body); assert.equal(f.milestones.get(1).due_on, due_on); assert.deepEqual(f.writes()[0].body, { state: 'closed' });
  }
});
test('milestone state preflight refuses disabled or unknown Issue unit, stale deadline and malformed native data', async t => {
  for (const has_issues of [false, undefined, 'true']) {
    const f = await fixture(t); f.repo.has_issues = has_issues; const r = await f.send('PATCH', '/milestones/1', { state: 'closed' }); assert.equal(r.statusCode, has_issues === false ? 422 : 502); assert.equal(f.writes().length, 0);
  }
  const f = await fixture(t); let reads = 0; f.state.hook = (path, method) => { if (path.endsWith('/milestones/1') && method === 'GET' && ++reads === 2) f.milestones.get(1).due_on = '2028-06-07T03:04:05Z'; };
  assert.equal((await f.send('PATCH', '/milestones/1', { state: 'closed' })).statusCode, 409); assert.equal(f.writes().length, 0);
  for (const due_on of [undefined, 12, 'invalid']) { const f = await fixture(t); f.milestones.get(1).due_on = due_on; assert.equal((await f.send('PATCH', '/milestones/1', { state: 'closed' })).statusCode, 502); assert.equal(f.writes().length, 0); }
  const bad = await fixture(t); bad.state.hook = (path, method) => path.endsWith('/milestones/1') && method === 'GET' ? new Response(Buffer.from([0x7b, 0xff, 0x7d]), { headers: { 'X-Gitea-Milestone-State-Only': 'preserve-v1' } }) : undefined;
  assert.equal((await bad.send('PATCH', '/milestones/1', { state: 'closed' })).statusCode, 502); assert.equal(bad.writes().length, 0);
});
test('milestone state dispatch errors and applied-but-unconfirmed writes are unknown once without leaking details', async t => {
  for (const kind of ['401', '403', '404', '429', '500', 'lost', 'missing-capability', 'revoke', 'unit', 'deadline', 'stale-readback']) {
    const f = await fixture(t), row = f.milestones.get(1); row.due_on = '2028-06-07T03:04:05Z'; row.description = 'PRIVATE-MILESTONE';
    f.state.hook = (path, method) => {
      if (!path.endsWith('/milestones/1') || method !== 'PATCH') return;
      if (/^\d+$/.test(kind)) return new Response(null, { status: Number(kind) });
      row.state = 'closed'; if (kind === 'lost') throw Error('Applied reply lost');
      if (kind === 'revoke') f.state.denied = true; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'deadline') row.due_on = null;
      if (kind === 'stale-readback') { const response = structuredClone(row); f.state.hook = (p, m) => p.endsWith('/milestones/1') && m === 'GET' ? Response.json({ ...row, state: 'open' }, { headers: { 'X-Gitea-Milestone-State-Only': 'preserve-v1' } }) : undefined; return Response.json(response, { headers: { 'X-Gitea-Milestone-State-Only': 'preserve-v1' } }); }
      return Response.json(row, { headers: kind === 'missing-capability' ? {} : { 'X-Gitea-Milestone-State-Only': 'preserve-v1' } });
    };
    const r = await f.send('PATCH', '/milestones/1', { state: 'closed' }); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(r.json().error.code, 'MILESTONE_STATE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /PRIVATE-MILESTONE|2028/);
  }
});
test('milestone state binds fixed and refreshed credentials/grant before dispatch and ignores only scope order', async t => {
  for (const kind of ['fixed-token', 'fresh-token', 'fixed-grant', 'fresh-grant', 'unsupported', 'order']) {
    const f = await fixture(t), identity = { user: { id: 1, login: 'owner', name: 'Owner' }, accessToken: 'fake-metadata-token', oauthScopes: OAUTH_SCOPE_STRING.split(' ') }, refreshed = structuredClone(identity), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: origin }, f.fetcher), repo = await adapter.repo(identity, 10); let access = 0;
    const c = await MetadataContext.open(adapter, 10, async () => ({ identity: ++access === 1 ? identity : refreshed, repo }), () => {}, true);
    f.state.hook = (path, method) => { if (path.endsWith('/milestones/1') && method === 'GET') { const target = kind.startsWith('fixed') ? identity : refreshed; if (kind.endsWith('token')) target.accessToken = 'changed'; else if (kind.endsWith('grant')) target.oauthScopes = [...OAUTH_SCOPE_STRING.split(' '), 'read:notification']; else if (kind === 'unsupported') target.oauthScopes = ['admin']; else target.oauthScopes.reverse(); } };
    if (kind === 'order') assert.equal((await milestoneState(c, 1, { state: 'closed' })).state, 'closed'); else { await assert.rejects(milestoneState(c, 1, { state: 'closed' }), (e: any) => e.status === (kind === 'unsupported' ? 403 : 401)); assert.equal(f.writes().length, 0); }
  }
});
test('milestone state audit failure after application is unknown and contains no body or credentials', async t => {
  for (const fail of [false, true]) {
    const f = await fixture(t), identity = { user: { id: 1, login: 'owner', name: 'Owner' }, accessToken: 'fake-metadata-token', oauthScopes: OAUTH_SCOPE_STRING.split(' ') }, adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: origin }, f.fetcher), events: unknown[][] = [];
    f.milestones.get(1).description = 'PRIVATE-DESCRIPTION';
    const c = await MetadataContext.open(adapter, 10, async () => ({ identity: structuredClone(identity), repo: await adapter.repo(identity, 10) }), (...args) => { events.push(args); if (fail) throw Error('audit unavailable'); }, true);
    if (fail) await assert.rejects(milestoneState(c, 1, { state: 'closed' }), (e: any) => e.code === 'MILESTONE_STATE_UNCERTAIN'); else await milestoneState(c, 1, { state: 'closed' });
    assert.equal(f.milestones.get(1).state, 'closed'); assert.equal(f.writes().length, 1); assert.equal(events.length, 1); assert.doesNotMatch(JSON.stringify(events), /PRIVATE-DESCRIPTION|fake-metadata-token/);
  }
});

test('all five label endpoints work without changing legacy Issue content', async t => {
  const f = await fixture(t);
  assert.equal((await f.send('GET', '/labels')).json().items.length, 3);
  const created = await f.send('POST', '/labels', { name: ' new ', color: 'AABBCC', description: '' }); assert.equal(created.statusCode, 201, created.body); assert.equal(created.json().color, 'aabbcc'); assert.equal(created.json().name, 'new');
  assert.deepEqual((await f.send('GET', '/issues/1/labels')).json(), { items: [], complete: true });
  assert.equal((await f.send('POST', '/issues/1/labels', { labelId: 1 })).statusCode, 200);
  assert.deepEqual((await f.send('GET', '/issues/1/labels')).json().items.map((r: any) => r.id), [1]);
  assert.equal((await f.send('DELETE', '/issues/1/labels/1')).statusCode, 200); assert.deepEqual(f.issue.labels, []);
  assert.equal(f.issue.body, 'PRIVATE-BODY'); assert.equal(f.issue.title, 'PRIVATE-TITLE');
});
test('all four assignee endpoints preserve another assignee and use stable IDs', async t => {
  const f = await fixture(t); assert.equal((await f.send('GET', '/assignees')).json().complete, true);
  for (const id of [1, 2]) assert.equal((await f.send('POST', '/issues/1/assignees', { userId: id })).statusCode, 200);
  assert.deepEqual((await f.send('GET', '/issues/1/assignees')).json().items.map((r: any) => r.id), [1, 2]);
  assert.equal((await f.send('DELETE', '/issues/1/assignees/2')).statusCode, 200); assert.deepEqual(f.issue.assignees.map((r: any) => r.id), [1]);
  assert.deepEqual(f.writes().map(c => c.body), [{ assignees: ['owner'] }, { assignees: ['member'] }, { assignees: ['member'] }]);
});
test('all five milestone endpoints support close, closed assignment and explicit null clear', async t => {
  const f = await fixture(t); assert.equal((await f.send('GET', '/milestones?state=all')).json().items.length, 2);
  const created = await f.send('POST', '/milestones', { title: 'Release', description: 'notes' }); assert.equal(created.statusCode, 201, created.body);
  assert.equal((await f.send('PATCH', '/milestones/100', { state: 'closed' })).json().state, 'closed');
  assert.deepEqual((await f.send('GET', '/issues/1/milestone')).json(), { milestone: null });
  assert.equal((await f.send('PUT', '/issues/1/milestone', { milestoneId: 100 })).statusCode, 200); assert.equal((await f.send('GET', '/issues/1/milestone')).json().milestone.id, 100);
  assert.equal((await f.send('PUT', '/issues/1/milestone', { milestoneId: null })).statusCode, 200); assert.equal(f.issue.milestone, null);
  assert.deepEqual(f.writes().filter(c => c.path.endsWith('/issues/1')).map(c => c.body), [{ milestone: 100 }, { milestone: 0 }]);
});

const mutations: Array<[string, string, any?]> = [['POST', '/labels', { name: 'x', color: '00aabb' }], ['POST', '/issues/1/labels', { labelId: 1 }], ['DELETE', '/issues/1/labels/1'], ['POST', '/issues/1/assignees', { userId: 2 }], ['DELETE', '/issues/1/assignees/1'], ['POST', '/milestones', { title: 'x' }], ['PATCH', '/milestones/1', { state: 'closed' }], ['PUT', '/issues/1/milestone', { milestoneId: 1 }]];
for (const mode of ['read-only', 'archived', 'unknown-archive', 'revoked']) test(`all metadata mutations reject ${mode} with zero native writes`, async t => {
  const f = await fixture(t); if (mode === 'read-only') f.repo.permissions.push = false; if (mode === 'archived') f.repo.archived = true; if (mode === 'unknown-archive') delete f.repo.archived; if (mode === 'revoked') f.state.denied = true;
  for (const [method, path, payload] of mutations) { const r = await f.send(method, path, payload); assert.ok(r.statusCode >= 400, `${path}: ${r.body}`); } assert.equal(f.writes().length, 0);
});
test('all Issue metadata routes reject PR numbers before native writes', async t => {
  const f = await fixture(t); for (const [method, path, payload] of [...mutations.filter(v => v[1].startsWith('/issues/')), ['GET', '/issues/1/labels'], ['GET', '/issues/1/assignees'], ['GET', '/issues/1/milestone']] as any[]) { const r = await f.send(method, path.replace('/issues/1/', '/issues/2/'), payload); assert.equal(r.statusCode, 404, r.body); } assert.equal(f.writes().length, 0);
});
test('three flags independently disable whole modules and never call native metadata', async t => {
  const off = await fixture(t, {}); for (const path of ['/labels', '/assignees', '/milestones']) assert.equal((await off.send('GET', path)).statusCode, 503); assert.equal(off.writes().length, 0);
  const one = await fixture(t, { WEB_ISSUE_LABELS_ENABLED: 'true' }); assert.equal((await one.send('GET', '/labels')).statusCode, 200); assert.equal((await one.send('GET', '/assignees')).statusCode, 503); assert.equal((await one.send('GET', '/milestones')).statusCode, 503);
});
test('authentication, no-store, CSRF, origin and body budgets apply', async t => {
  const f = await fixture(t); assert.equal((await f.app.inject(root + '/labels')).statusCode, 401);
  const good = await f.send('GET', '/labels'); assert.equal(good.headers['cache-control'], 'no-store, private');
  for (const headers of [{ cookie: f.headers.cookie, origin }, { ...f.headers, origin: 'https://evil.invalid' }]) assert.equal((await f.app.inject({ method: 'POST', url: root + '/labels', headers, payload: { name: 'x', color: '00aabb' } })).statusCode, 403);
  assert.equal((await f.send('POST', '/labels', { name: 'x', color: '00aabb', description: 'x'.repeat(17 * 1024) })).statusCode, 413); assert.equal(f.writes().length, 0);
});
test('bad inputs, unknown queries and unsupported advanced labels cannot write', async t => {
  const f = await fixture(t);
  const cases: Array<[string, string, any?]> = [['GET', '/issues/1/labels?page=1'], ['GET', '/assignees?limit=1'], ['GET', '/labels?page=1&page=2'], ['GET', '/labels?page=0'], ['GET', '/milestones?state=invalid'], ['POST', '/labels', { name: 'x', color: 'abc' }], ['POST', '/labels', { name: 'x/y', color: '00aabb' }], ['POST', '/labels', { name: 'x::y', color: '00aabb' }], ['POST', '/labels', { name: ' ', color: '00aabb' }], ['POST', '/labels', { name: 'x\nname', color: '00aabb' }], ['POST', '/labels', { name: '界'.repeat(17), color: '00aabb' }], ['POST', '/labels', { name: 'x', color: '00aabb', exclusive: false }], ['POST', '/issues/1/labels', { labelId: '1' }], ['POST', '/issues/1/assignees', { userId: '2' }], ['POST', '/issues/1/assignees', { userId: 999 }], ['PUT', '/issues/1/milestone', {}], ['PUT', '/issues/1/milestone', { milestoneId: 0 }], ['PATCH', '/milestones/1', { state: 'closed', title: 'not-allowed' }], ['DELETE', '/issues/1/labels/1', {}]];
  for (const [method, path, payload] of cases) { const r = await f.send(method, path, payload); assert.ok(r.statusCode >= 400, `${method} ${path}: ${r.body}`); }
  for (const id of [2, 3]) assert.equal((await f.send('POST', '/issues/1/labels', { labelId: id })).statusCode, 422);
  for (const [method, path, payload] of [['POST', '/issues/1/labels', { labelId: 99 }], ['PUT', '/issues/1/milestone', { milestoneId: 99 }]] as any[]) assert.equal((await f.send(method, path, payload)).statusCode, 404);
  assert.equal(f.writes().length, 0);
});
for (const [path, size, field] of [['/issues/1/labels', 200, 'labels'], ['/issues/1/assignees', 50, 'assignees'], ['/assignees', 500, 'eligible']] as const) test(`complete snapshot ${path} accepts its budget and rejects one extra row without truncation`, async t => {
  const f = await fixture(t); const rows = Array.from({ length: size }, (_, i) => field === 'labels' ? label(i + 1) : { id: i + 1, login: `user${i + 1}`, full_name: '' });
  if (field === 'eligible') f.state.eligible = rows; else f.issue[field] = rows;
  const good = await f.send('GET', path); assert.equal(good.statusCode, 200, good.body); assert.equal(good.json().items.length, size); assert.equal(good.json().complete, true);
  rows.push(field === 'labels' ? label(999) : { id: 999, login: 'extra', full_name: '' }); const bad = await f.send('GET', path); assert.equal(bad.statusCode, 413); assert.equal(bad.json().items, undefined);
});
test('existing advanced attributes survive reads, raw URLs and credentials do not', async t => {
  const f = await fixture(t); f.issue.labels = [label(2, { exclusive: true, is_archived: true, url: 'PRIVATE-URL' })];
  const r = await f.send('GET', '/issues/1/labels'); assert.equal(r.json().items[0].exclusive, true); assert.equal(r.json().items[0].archived, true); assert.ok(!r.body.includes('PRIVATE-URL')); assert.ok(!r.body.includes('fake-metadata-token'));
});
test('malformed arrays, rows, duplicate IDs, missing flags and counters fail closed', async t => {
  const f = await fixture(t);
  for (const rows of [null, {}, [null], [label(1), label(1)], [label(1, { exclusive: undefined })], [label(1, { color: 'bad' })]]) { f.issue.labels = rows; const r = await f.send('GET', '/issues/1/labels'); assert.equal(r.statusCode, 502, r.body); }
  f.state.eligible = [user(1), user(1)]; assert.equal((await f.send('GET', '/assignees')).statusCode, 502);
  f.milestones.set(1, milestone(1, { open_issues: -1 })); assert.equal((await f.send('GET', '/milestones')).statusCode, 502);
});
test('native null assignees is an explicitly supported empty snapshot, not a missing field fallback', async t => {
  const f = await fixture(t); f.issue.assignees = null; assert.deepEqual((await f.send('GET', '/issues/1/assignees')).json(), { items: [], complete: true }); delete f.issue.assignees; assert.equal((await f.send('GET', '/issues/1/assignees')).statusCode, 502);
});
test('read-time logout or permission loss discards fetched metadata', async t => {
  for (const mode of ['logout', 'revoke', 'rename']) { const f = await fixture(t); f.state.hook = async path => { if (path.endsWith('/labels')) { if (mode === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); if (mode === 'revoke') f.state.denied = true; if (mode === 'rename') f.repo.name = 'renamed'; return Response.json([label(1, { description: 'PRIVATE-SENTINEL' })]); } };
    const r = await f.send('GET', '/labels'); assert.ok(r.statusCode >= 400, r.body); assert.ok(!r.body.includes('PRIVATE-SENTINEL'));
  }
});
test('final validation rejects logout or archive changes before native write', async t => {
  for (const mode of ['logout', 'archive']) { const f = await fixture(t); f.state.hook = async path => { if (path.endsWith('/labels/1')) { if (mode === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); else f.repo.archived = true; } }; const r = await f.send('POST', '/issues/1/labels', { labelId: 1 }); assert.ok(r.statusCode >= 400); assert.equal(f.writes().length, 0); }
});
test('successful HTTP no-op, malformed write response and failed final verification are uncertain, never retried', async t => {
  for (const mode of ['noop', 'bad', 'late-revoke', 'network']) { const f = await fixture(t); f.state.hook = (path, method) => { if (!path.endsWith('/issues/1/labels') || method !== 'POST') return;
    if (mode === 'network') throw new Error('PRIVATE-NETWORK'); if (mode === 'late-revoke') f.state.denied = true;
    return Response.json(mode === 'bad' ? {} : mode === 'noop' ? [] : [label(1)]);
  }; const r = await f.send('POST', '/issues/1/labels', { labelId: 1 }); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'METADATA_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.ok(!r.body.includes('PRIVATE-NETWORK')); }
});
test('transport limits, malformed JSON, unexpected success and redirects cannot leak partial read results', async t => {
  for (const mode of ['large', 'json', 'redirect', 'status']) { const f = await fixture(t); f.state.hook = path => path.endsWith('/labels') ? mode === 'large' ? new Response('x'.repeat(4 * 1024 * 1024 + 1)) : mode === 'json' ? new Response('[{"private":') : mode === 'redirect' ? new Response(null, { status: 302, headers: { location: 'https://untrusted.invalid' } }) : Response.json([], { status: 202 }) : undefined;
    assert.ok([413, 502].includes((await f.send('GET', '/labels')).statusCode));
  }
});
test('removing a no-longer-assignable user preserves others; repeated removal is idempotent', async t => {
  const f = await fixture(t); f.issue.assignees = [user(1), user(2)]; f.state.eligible = [user(1)];
  assert.equal((await f.send('DELETE', '/issues/1/assignees/2')).statusCode, 200); assert.deepEqual(f.issue.assignees.map((r: any) => r.id), [1]); assert.equal((await f.send('DELETE', '/issues/1/assignees/2')).statusCode, 200); assert.equal(f.writes().length, 1);
});

test('assignee capacity uses the final 50-user set, permitting an existing member but not a 51st', async t => {
  const f = await fixture(t), users = Array.from({ length: 51 }, (_, i) => ({ id: i + 1, login: `user-${i + 1}`, full_name: '' }));
  f.state.eligible = users; f.issue.assignees = users.slice(0, 49);
  assert.equal((await f.send('POST', '/issues/1/assignees', { userId: 50 })).statusCode, 200);
  assert.equal(f.issue.assignees.length, 50);
  assert.equal((await f.send('POST', '/issues/1/assignees', { userId: 50 })).statusCode, 200);
  const n = f.writes().length, refused = await f.send('POST', '/issues/1/assignees', { userId: 51 });
  assert.equal(refused.statusCode, 413); assert.equal(f.writes().length, n);
  assert.deepEqual(f.issue.assignees.map((u: any) => u.id), users.slice(0, 50).map(u => u.id));
});

test('assignee writes reject incomplete or ambiguous candidate snapshots before dispatch', async t => {
  for (const rows of [Array.from({ length: 501 }, (_, i) => ({ id: i + 1, login: `user-${i + 1}` })), [user(1), { id: 2, login: 'OWNER' }], [user(1), { id: 2, login: 'bad/login' }]]) {
    const f = await fixture(t); f.state.eligible = rows;
    assert.ok([413, 502].includes((await f.send('POST', '/issues/1/assignees', { userId: 1 })).statusCode)); assert.equal(f.writes().length, 0);
  }
});

test('assignee add detects same-ID login changes after native dispatch instead of reporting confirmed identity', async t => {
  const f = await fixture(t);
  f.state.hook = (path, method) => path.endsWith('/issues/1/assignees') && method === 'POST' ? Response.json({ ...f.issue, assignees: [{ ...user(2), login: 'renamed-member' }] }, { status: 201 }) : undefined;
  const r = await f.send('POST', '/issues/1/assignees', { userId: 2 });
  assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'METADATA_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1);
});

test('assignee post-dispatch transport, lost unrelated member and revocation remain uncertain without retry', async t => {
  for (const mode of ['network', 'lost-member', 'revoke']) {
    const f = await fixture(t); f.issue.assignees = [user(1)];
    f.state.hook = (path, method) => {
      if (!path.endsWith('/issues/1/assignees') || method !== 'POST') return;
      if (mode === 'network') throw new Error('PRIVATE-TRANSPORT');
      f.issue.assignees = mode === 'lost-member' ? [user(2)] : [user(1), user(2)];
      if (mode === 'revoke') f.state.denied = true;
      return Response.json(f.issue, { status: 201 });
    };
    const r = await f.send('POST', '/issues/1/assignees', { userId: 2 });
    assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'METADATA_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.ok(!r.body.includes('PRIVATE-TRANSPORT'));
  }
});
test('a full label binding set refuses adding another without native writes', async t => {
  const f = await fixture(t); f.issue.labels = Array.from({ length: 200 }, (_, i) => label(i + 1)); f.labels.set(201, label(201)); assert.equal((await f.send('POST', '/issues/1/labels', { labelId: 201 })).statusCode, 413); assert.equal(f.writes().length, 0);
});
test('Demo does not fabricate metadata even with all opt-ins', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, ...flags }, staticRoot: false }); t.after(() => app.close());
  const anon = await app.inject('/api/portal/v1/me'), logged = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  for (const path of ['/labels', '/assignees', '/milestones']) assert.equal((await app.inject({ url: root + path, headers: { cookie: String(logged.headers['set-cookie']).split(';')[0] } })).statusCode, 422);
});

test('approved Unicode byte boundaries succeed; optional nulls, unpaired surrogates and oversized fields reject before writes', async t => {
  const f = await fixture(t);
  assert.equal((await f.send('POST', '/labels', { name: '界'.repeat(16) + 'ab', description: '界'.repeat(66) + 'ab', color: '00aabb' })).statusCode, 201);
  f.calls.length = 0;
  for (const [path, body] of [['/labels', { name: 'x', color: '00aabb', description: null }], ['/labels', { name: '\ud800', color: '00aabb' }], ['/labels', { name: 'x', color: '00aabb', description: 'd'.repeat(201) }], ['/milestones', { title: 'x', description: null }], ['/milestones', { title: 't'.repeat(101) }], ['/milestones', { title: 'x', description: 'd'.repeat(2001) }]] as const) assert.equal((await f.send('POST', path, body)).statusCode, 400);
  assert.equal(f.writes().length, 0);
});
test('paged repository collections preserve page boundaries and reject oversized native pages', async t => {
  const f = await fixture(t); f.labels.clear(); f.milestones.clear(); for (let i = 1; i <= 21; i++) { f.labels.set(i, label(i)); f.milestones.set(i, milestone(i)); }
  for (const path of ['/labels', '/milestones']) { const first = await f.send('GET', path + '?page=1'), last = await f.send('GET', path + '?page=2'); assert.equal(first.json().items.length, 20); assert.equal(first.json().hasMore, true); assert.equal(last.json().items.length, 1); assert.equal(last.json().hasMore, false); }
  f.state.hook = path => path.endsWith('/labels') ? Response.json([...f.labels.values()]) : undefined; assert.equal((await f.send('GET', '/labels')).statusCode, 413);
});
test('wrong source resource IDs are rejected before binding writes', async t => {
  for (const module of ['labels', 'milestones']) { const f = await fixture(t); f.state.hook = path => path.endsWith(`/${module}/1`) ? Response.json(module === 'labels' ? label(999) : milestone(999)) : undefined;
    const r = await f.send(module === 'labels' ? 'POST' : 'PUT', module === 'labels' ? '/issues/1/labels' : '/issues/1/milestone', module === 'labels' ? { labelId: 1 } : { milestoneId: 1 }); assert.equal(r.statusCode, 502); assert.equal(f.writes().length, 0);
  }
});
test('every mutation rechecks write permission immediately before its first native write', async t => {
  for (const [method, path, body] of mutations) { const f = await fixture(t); let accessCount = 0; f.state.hook = native => { if (native === '/api/v1/repositories/10' && ++accessCount === 2) f.repo.permissions.push = false; };
    const r = await f.send(method, path, body); assert.equal(r.statusCode, 403, `${path}: ${r.body}`); assert.equal(f.writes().length, 0);
  }
});
test('assignee identity mismatches and milestone no-op responses are uncertain after one native write', async t => {
  for (const module of ['assignees', 'milestone']) { const f = await fixture(t); f.state.hook = (path, method) => {
    if (module === 'assignees' && path.endsWith('/issues/1/assignees') && method === 'POST') return Response.json({ ...f.issue, assignees: [user(1)] }, { status: 201 });
    if (module === 'milestone' && path.endsWith('/issues/1') && method === 'PATCH') return Response.json(f.issue, { status: 201 });
  }; const r = await f.send(module === 'assignees' ? 'POST' : 'PUT', `/issues/1/${module}`, module === 'assignees' ? { userId: 2 } : { milestoneId: 1 }); assert.equal(r.statusCode, 409); assert.equal(r.json().error.code, 'METADATA_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); }
});
test('malformed repository identity never constructs a different native metadata namespace', async t => {
  for (const mode of ['login', 'ownerId', 'name']) { const f = await fixture(t); if (mode === 'login') delete f.repo.owner.login; if (mode === 'ownerId') f.repo.owner.id = 0; if (mode === 'name') f.repo.name = '..';
    assert.equal((await f.send('GET', '/labels')).statusCode, 502); assert.equal(f.calls.filter(c => c.path.startsWith('/api/v1/repos/')).length, 0);
  }
});

const metadataReads = ['/labels', '/issues/1/labels', '/assignees', '/issues/1/assignees', '/milestones', '/issues/1/milestone'];
for (const path of metadataReads) test(`bodyless metadata read ${path} rejects payloads and transfer framing before native resource access`, async t => {
  const f = await fixture(t);
  for (const method of ['GET', 'HEAD'] as const) {
    for (const framing of ['json', 'text', 'chunked'] as const) {
      f.calls.length = 0;
      const r = await f.app.inject({ method, url: root + path, headers: { ...f.headers,
        ...(framing === 'chunked' ? { 'transfer-encoding': 'chunked' } : { 'content-type': framing === 'json' ? 'application/json' : 'text/plain' }),
      }, payload: framing === 'text' ? 'unexpected' : '{}' });
      assert.equal(r.statusCode, 400, `${method} ${framing} ${path}: ${r.body}`);
      assert.equal(r.headers['cache-control'], 'no-store, private');
      if (method === 'GET') assert.equal(r.json().error.code, 'INVALID_ISSUE_METADATA');
      assert.ok(!f.calls.some(c => c.path.startsWith('/api/v1/repos/') || c.path.startsWith('/api/v1/repositories/')));
      assert.equal(f.writes().length, 0);
    }
    const empty = await f.app.inject({ method, url: root + path, headers: { ...f.headers, 'content-length': '0' } });
    assert.equal(empty.statusCode, 200, empty.body);
    if (method === 'HEAD') assert.equal(empty.body, '');
  }
});

const subscriptionMutations: Array<[string, string, any?]> = [['PUT', '/subscription', { state: 'watching' }], ['DELETE', '/subscription'], ['PUT', '/issues/1/subscription'], ['DELETE', '/issues/1/subscription']];
async function workspaceFixture(t: Parameters<typeof fixture>[0], enabled = true) {
  const f = await fixture(t, enabled ? { ...flags, WEB_SUBSCRIPTIONS_ENABLED: 'true' } : {});
  Object.assign(f.issue, { user: user(1), created_at: '2026-11-06T00:00:00Z', updated_at: '2026-11-06T00:00:00Z' });
  const preferences = { watching: false, subscribed: false };
  f.state.hook = (path, method) => {
    if (path === '/api/v1/repos/owner/target/subscription') {
      if (method === 'PUT') preferences.watching = true;
      if (method === 'DELETE') { preferences.watching = false; return new Response(null, { status: 204 }); }
      return preferences.watching ? Response.json({ subscribed: true, ignored: false }) : Response.json({ message: 'not found', url: 'http://127.0.0.1:3980/api/swagger' }, { status: 404 });
    }
    if (path.endsWith('/issues/1/subscriptions/check')) return Response.json({ subscribed: preferences.subscribed, ignored: !preferences.subscribed });
    if (path.endsWith('/issues/1/subscriptions/owner')) { preferences.subscribed = method === 'PUT'; return new Response(null, { status: 201 }); }
  };
  return f;
}

for (const enabled of [false, true]) test(`A workspace Issue contract survives all 20 metadata/subscription endpoints with flags ${enabled ? 'on' : 'off'}`, async t => {
  const f = await workspaceFixture(t, enabled);
  const initial = await f.send('GET', '/issues/1'); assert.equal(initial.statusCode, 200, initial.body);
  const expected = { number: 1, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY', state: 'open', author: { id: 1, login: 'owner', name: 'Owner' }, createdAt: '2026-11-06T00:00:00Z', updatedAt: '2026-11-06T00:00:00Z' };
  assert.deepEqual(initial.json(), expected);
  const operations: Array<[string, string, any?]> = [...metadataReads.map(path => ['GET', path] as [string, string]), ...mutations, ['GET', '/subscription'], ['GET', '/issues/1/subscription'], ...subscriptionMutations];
  assert.equal(operations.length, 20);
  for (const [method, path, body] of operations) {
    const r = await f.send(method, path, body);
    assert.equal(r.statusCode, enabled ? method === 'POST' && ['/labels', '/milestones'].includes(path) ? 201 : 200 : 503, `${method} ${path}: ${r.body}`);
    assert.equal(r.headers['cache-control'], 'no-store, private');
    const legacy = await f.send('GET', '/issues/1'); assert.equal(legacy.statusCode, 200, legacy.body); assert.deepEqual(legacy.json(), expected);
  }
  if (!enabled) assert.equal(f.writes().length, 0);
  else {
    assert.deepEqual((await f.send('GET', '/issues/1/labels')).json(), { items: [], complete: true });
    assert.deepEqual((await f.send('GET', '/issues/1/assignees')).json().items.map((u: any) => u.id), [2]);
    assert.equal((await f.send('GET', '/issues/1/milestone')).json().milestone.id, 1);
    assert.deepEqual((await f.send('GET', '/subscription')).json(), { state: 'none' });
    assert.deepEqual((await f.send('GET', '/issues/1/subscription')).json(), { subscribed: false });
  }
});

for (const mode of ['read-only', 'archived']) test(`A workspace ${mode} boundary keeps metadata protected without disabling personal subscriptions`, async t => {
  const f = await workspaceFixture(t);
  if (mode === 'read-only') { f.repo.permissions.push = false; f.repo.permissions.admin = false; }
  else f.repo.archived = true;
  for (const [method, path, body] of mutations) assert.equal((await f.send(method, path, body)).statusCode, mode === 'read-only' ? 403 : 409, path);
  assert.equal(f.writes().length, 0);
  for (const [method, path, body] of subscriptionMutations) assert.equal((await f.send(method, path, body)).statusCode, 200, path);
  assert.equal(f.writes().length, 4);
  const legacy = await f.send('GET', '/issues/1'); assert.equal(legacy.statusCode, 200, legacy.body); assert.equal(legacy.json().body, 'PRIVATE-BODY'); assert.equal(legacy.json().state, 'open');
});

test('metadata GET and HEAD reject framed bodies over a real loopback HTTP connection', async t => {
  const f = await fixture(t), address = await f.app.listen({ host: '127.0.0.1', port: 0 });
  for (const path of metadataReads) for (const method of ['GET', 'HEAD']) for (const chunked of [false, true]) {
    f.calls.length = 0;
    const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const request = httpRequest(address + root + path, { method, headers: { ...f.headers, 'content-type': 'application/json', ...(chunked ? { 'transfer-encoding': 'chunked' } : { 'content-length': '2' }) } }, response => {
        let body = ''; response.setEncoding('utf8'); response.on('data', chunk => { body += chunk; });
        response.on('error', reject); response.on('end', () => resolve({ status: response.statusCode!, body }));
      });
      request.on('error', reject); request.setTimeout(5000, () => request.destroy(new Error('Metadata HTTP test timed out'))); request.end('{}');
    });
    assert.equal(result.status, 400, `${method} ${path} chunked=${chunked}: ${result.body}`);
    if (method === 'GET') assert.equal(JSON.parse(result.body).error.code, 'INVALID_ISSUE_METADATA');
    else assert.equal(result.body, '');
    assert.ok(!f.calls.some(c => c.path.startsWith('/api/v1/repos/') || c.path.startsWith('/api/v1/repositories/')));
  }
});

test('metadata DELETE body rejection preserves bindings and valid bodyless removal', async t => {
  const f = await fixture(t); f.issue.labels = [label(1)]; f.issue.assignees = [user(2)];
  for (const path of ['/issues/1/labels/1', '/issues/1/assignees/2']) {
    const r = await f.app.inject({ method: 'DELETE', url: root + path, headers: { ...f.headers, 'content-type': 'text/plain', 'transfer-encoding': 'chunked' }, payload: 'unexpected' });
    assert.equal(r.statusCode, 400); assert.equal(r.json().error.code, 'INVALID_ISSUE_METADATA');
    assert.equal(f.writes().length, 0);
  }
  assert.deepEqual(f.issue.labels.map((v: any) => v.id), [1]); assert.deepEqual(f.issue.assignees.map((v: any) => v.id), [2]);
  for (const path of ['/issues/1/labels/1', '/issues/1/assignees/2']) assert.equal((await f.send('DELETE', path)).statusCode, 200);
  assert.equal(f.writes().length, 2); assert.deepEqual(f.issue.labels, []); assert.deepEqual(f.issue.assignees, []);
});
