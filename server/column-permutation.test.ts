import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import type { Identity } from './domain';

const enabled = { WEB_PROJECTS_READ_ENABLED: 'true', WEB_PROJECT_COLUMN_PERMUTATION_ENABLED: 'true' }, base = '/projects/4/columns/permutation';
const column = (id: number): any => ({ id, project_id: 4, title: 'Column ' + id, color: '', default: id === 5, sorting: 0, creator: { email: 'PRIVATE' } });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env); f.repo.has_projects = true;
  const data = { project: { id: 4, repo_id: 10, type: 'repository', title: 'Board', description: '', state: 'open', template_type: 'basic_kanban', card_type: 'text_only' }, columns: [column(5), column(6), column(7)], before: undefined as undefined | ((p: string, m: string) => Response | void | Promise<Response | void>), after: undefined as undefined | (() => void | Promise<void>) };
  f.state.hook = async (p, m, q) => { const r = await data.before?.(p, m); if (r) return r;
    if (p.endsWith('/projects/4') && m === 'GET') return Response.json(data.project);
    if (p.endsWith('/projects/4/columns') && m === 'GET') { const page = Number(new URLSearchParams(q).get('page')); return Response.json(data.columns.slice((page - 1) * 20, page * 20)); }
    const match = p.match(/\/projects\/4\/columns\/(\d+)$/); if (match) { const c = data.columns.find(c => c.id === Number(match[1])); if (!c) return new Response(null, { status: 404 }); if (m === 'PATCH') { Object.assign(c, f.calls.at(-1)!.body); data.columns.sort((a, b) => a.sorting - b.sorting || a.id - b.id); const raw = structuredClone(c); await data.after?.(); return Response.json(raw); } return Response.json(c); }
  };
  const snapshot = async () => { const r = await f.send('GET', base + '/manage'); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const input = async (columnIds = [7, 6, 5]) => ({ expectedRevision: (await snapshot()).revision, confirm: true, nonAtomic: true, columnIds });
  return { ...f, data, snapshot, input, permute: (v: any) => f.send('POST', base, v) };
}
test('permutation is independent default-off strict and depends only on Projects read, not enabling single-column writes', async t => {
  const f = await fixture(t, { WEB_PROJECTS_READ_ENABLED: 'true' }); assert.equal((await f.send('GET', base + '/manage')).statusCode, 503); assert.equal((await f.permute({})).statusCode, 503);
  for (const env of [{ WEB_PROJECT_COLUMN_PERMUTATION_ENABLED: 'true' }, { ...enabled, WEB_PROJECT_COLUMN_PERMUTATION_ENABLED: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_PROJECT_COLUMN_PERMUTATION_ENABLED/);
  const a = await fixture(t); await a.snapshot(); for (const p of ['/projects/4/columns/order/manage', '/projects/4/columns/default/manage']) assert.equal((await a.send('GET', p)).statusCode, 503); assert.equal((await a.send('POST', '/projects/4/columns', {})).statusCode, 503); assert.equal(a.writes().length, 0);
});
test('minimal complete management and HEAD preserve empty catalog semantics without fetching cards', async t => {
  const f = await fixture(t), s = await f.snapshot(); assert.deepEqual(s.columns.map((c: any) => c.id), [5, 6, 7]); assert.match(s.revision, /^[a-f0-9]{64}$/); assert.equal(s.nonAtomic, true); assert.doesNotMatch(JSON.stringify(s), /PRIVATE|creator|email|cards|template_type/); assert.equal((await f.send('HEAD', base + '/manage')).body, ''); f.data.columns = []; assert.deepEqual((await f.snapshot()).columns, []); assert.equal((await f.permute(await f.input([]))).statusCode, 409); assert.ok(!f.calls.some(c => c.path.includes('/issues')));
});
test('nonadmin full permutation and explicit order restoration skip unchanged sorting and touch only sorting PATCHes', async t => {
  const f = await fixture(t); for (const ids of [[7, 6, 5], [5, 6, 7]]) { const v = await f.input(ids), r = await f.permute(v); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().columns.map((c: any) => c.id), ids); assert.deepEqual(r.json().columns.map((c: any) => c.sorting), [0, 1, 2]); assert.equal(r.json().columns.find((c: any) => c.id === 5).default, true); assert.equal(r.json().project.title, 'Board'); assert.equal(r.json().nonAtomic, true); assert.equal((await f.permute(v)).statusCode, 409); }
  assert.equal(f.writes().length, 4); assert.deepEqual(f.writes().map(w => w.body), [{ sorting: 1 }, { sorting: 2 }, { sorting: 0 }, { sorting: 2 }]); assert.ok(f.writes().every(w => w.method === 'PATCH' && /\/columns\/\d+$/.test(w.path))); for (const c of f.data.columns) assert.equal(c.title, 'Column ' + c.id); assert.equal((await f.permute(await f.input([5, 6, 7]))).statusCode, 409);
});
test('exact complete ID set, scalar confirmations and bounded JSON reject missing extra duplicate foreign or malformed input before writes', async t => {
  const f = await fixture(t), v = await f.input(); for (const columnIds of [[5, 6], [5, 6, 8], [5, 6, 7, 8]]) assert.equal((await f.permute({ ...v, columnIds })).statusCode, 409);
  for (const columnIds of [null, '5,6,7', [5, 5, 7], [5, 6, '7'], [5, 6, 0], [5, 6, 7.1]]) assert.equal((await f.permute({ ...v, columnIds })).statusCode, 400);
  for (const extra of [{ sorting: 2 }, { title: 'No' }, { default: true }, { confirm: false }, { nonAtomic: false }, { expectedRevision: 'bad' }]) assert.equal((await f.permute({ ...v, ...extra })).statusCode, 400);
  assert.equal((await f.permute({ ...v, columnIds: Array.from({ length: 21 }, (_, i) => i + 1) })).statusCode, 413); assert.equal((await f.permute({ ...v, extra: 'x'.repeat(17000) })).statusCode, 413); assert.equal(f.writes().length, 0);
});
test('single-column and same order are no-op even with noncanonical sort keys; all twenty columns can be permuted', async t => {
  const f = await fixture(t); f.data.columns = [column(5)]; assert.equal((await f.permute(await f.input([5]))).statusCode, 409); f.data.columns = [column(5), column(6), column(7)]; assert.equal((await f.permute(await f.input([5, 6, 7]))).statusCode, 409); assert.equal(f.writes().length, 0);
  f.data.columns = Array.from({ length: 20 }, (_, i) => ({ ...column(i + 1), sorting: -1 })); const ids = f.data.columns.map(c => c.id).reverse(), r = await f.permute(await f.input(ids)); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().columns.map((c: any) => c.id), ids); assert.equal(f.writes().length, 20);
});
test('read archive closed disabled unknown Projects and foreign Project deny preflight; discussion units are not required', async t => {
  for (const kind of ['read', 'archive', 'closed', 'unit', 'unknown']) { const f = await fixture(t); if (kind === 'read') f.repo.permissions.push = false; if (kind === 'archive') f.repo.archived = true; if (kind === 'closed') f.data.project.state = 'closed'; if (kind === 'unit') f.repo.has_projects = false; if (kind === 'unknown') delete f.repo.has_projects; const status = kind === 'read' ? 403 : ['archive', 'closed'].includes(kind) ? 409 : kind === 'unit' ? 422 : 502; assert.equal((await f.send('GET', base + '/manage')).statusCode, status); assert.equal((await f.permute({ expectedRevision: 'a'.repeat(64), confirm: true, nonAtomic: true, columnIds: [7, 6, 5] })).statusCode, status); assert.equal(f.writes().length, 0); }
  const f = await fixture(t); f.repo.has_issues = false; f.repo.has_pull_requests = false; assert.equal((await f.permute(await f.input())).statusCode, 200); assert.ok(!f.calls.some(c => c.path.includes('/issues')));
});
test('malformed duplicate descending overflowing or unbounded native metadata never starts a permutation', async t => {
  for (const kind of ['duplicate', 'descending', 'overflow', 'foreign', 'capacity', 'utf8']) { const f = await fixture(t); if (kind === 'duplicate') f.data.columns[1].id = 5; if (kind === 'descending') f.data.columns[0].sorting = 1; if (kind === 'overflow') f.data.columns[0].sorting = 128; if (kind === 'foreign') f.data.columns[0].project_id = 9; if (kind === 'capacity') f.data.columns = Array.from({ length: 21 }, (_, i) => column(i + 1)); if (kind === 'utf8') f.data.before = p => p.endsWith('/columns') ? new Response(new Uint8Array([255])) : undefined;
    assert.equal((await f.send('GET', base + '/manage')).statusCode, kind === 'capacity' ? 413 : 502, kind); assert.equal(f.writes().length, 0);
  }
});
test('first-stage preflight change retains original409 with zero dispatch, not an uncertain batch', async t => {
  const f = await fixture(t), v = await f.input(); let n = 0; f.data.before = (p, m) => { if (m === 'GET' && p.endsWith('/columns') && ++n === 6) f.data.columns[0].title = 'Concurrent'; }; const r = await f.permute(v); assert.equal(r.statusCode, 409, r.body); assert.equal(f.writes().length, 0);
});
test('first dispatched failure is specific unknown503 and never retries remaining columns or compensates', async t => {
  for (const status of [201, 204, 400, 403, 404, 409, 422, 429, 500]) { const f = await fixture(t), v = await f.input(); f.data.before = (p, m) => m === 'PATCH' ? new Response(null, { status }) : undefined; const r = await f.permute(v); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'PROJECT_COLUMN_PERMUTATION_UNCERTAIN'); assert.equal(f.writes().length, 1); }
});
test('failed second native PATCH preserves the applied first prefix and stops all subsequent or reverse writes', async t => {
  const f = await fixture(t), v = await f.input(); let n = 0; f.data.before = (p, m) => m === 'PATCH' && ++n === 2 ? new Response(null, { status: 500 }) : undefined; const r = await f.permute(v); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'PROJECT_COLUMN_PERMUTATION_UNCERTAIN'); assert.equal(f.writes().length, 2); assert.equal(f.data.columns.find(c => c.id === 6).sorting, 1); assert.equal(f.data.columns.find(c => c.id === 5).sorting, 0); assert.doesNotMatch(r.body, /Column|Concurrent/);
});
test('late peer config archive unit downgrade revoked actor and logout after one successful PATCH are unknown and stop the prefix', async t => {
  for (const kind of ['peer', 'config', 'archive', 'unit', 'read', 'revoked', 'actor', 'logout']) { const f = await fixture(t), v = await f.input(); let changed = false; f.data.after = async () => { if (changed) return; changed = true; if (kind === 'peer') f.data.columns.find(c => c.id === 5).title = 'LATE-PRIVATE'; if (kind === 'config') f.data.project.card_type = 'images_and_text'; if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_projects = false; if (kind === 'read') f.repo.permissions.push = false; if (kind === 'revoked') f.state.denied = true; if (kind === 'actor') f.state.actor = 3; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); };
    const r = await f.permute(v); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /LATE-PRIVATE|Column/);
  }
});
test('operation binds exact token and supported grant across the sequence and ID-only audit failure is uncertain', async t => {
  const mod = await import('./project-columns'); for (const kind of ['token', 'grant', 'audit']) { const f = await fixture(t), i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), audit: any[] = [], c = await MetadataContext.open(adapter, 10, async id => ({ identity: i, repo: await adapter.repo(i, id) }), (...event: unknown[]) => { audit.push(event); if (kind === 'audit') throw Error('PRIVATE'); }, true), s = await mod.projectColumnOrderManagement(c, 4);
    f.data.after = () => { if (kind === 'token') i.accessToken = 'changed'; if (kind === 'grant') i.oauthScopes = i.oauthScopes!.map(s => s === 'read:organization' ? 'write:organization' : s); };
    await assert.rejects((mod as any).permuteProjectColumns(c, 4, { expectedRevision: s.revision, confirm: true, nonAtomic: true, columnIds: [7, 6, 5] }), (e: any) => e.status === 503); assert.equal(f.writes().length, 1); assert.doesNotMatch(JSON.stringify(audit), /Column|PRIVATE|original/);
  }
});
test('strict HTTP query IDs HEAD body CSRF anonymous and maintenance boundaries preserve old single-column contract', async t => {
  const f = await fixture(t), v = await f.input(); assert.equal((await f.send('GET', base + '/manage?page=1')).statusCode, 400); for (const m of ['GET', 'HEAD'] as const) assert.equal((await f.send(m, base + '/manage', {})).statusCode, 400); assert.equal((await f.send('POST', base + '?x=1', v)).statusCode, 400); assert.equal((await f.send('GET', '/projects/04/columns/permutation/manage')).statusCode, 400); assert.equal((await f.send('POST', base, v, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.app.inject('/api/portal/v1/repos/10' + base + '/manage')).statusCode, 401);
  const m = await fixture(t, { ...enabled, MAINTENANCE_MODE: 'true' }); assert.equal((await m.permute(v)).statusCode, 503); const old = await fixture(t, { WEB_PROJECTS_READ_ENABLED: 'true', WEB_PROJECT_COLUMN_ORDER_ENABLED: 'true' }); const s = (await old.send('GET', '/projects/4/columns/order/manage')).json(); assert.equal((await old.send('POST', '/projects/4/columns/order/5', { expectedRevision: s.revision, confirm: true, nonAtomic: true, sorting: -128, columnIds: [7, 6, 5] })).statusCode, 400); assert.equal((await old.send('GET', base + '/manage')).statusCode, 503); assert.equal(f.writes().length + m.writes().length + old.writes().length, 0);
});

test('between-step mutation, final snapshot mutation and overall audit failure stop without compensation', async t => {
  const mod = await import('./project-columns');
  for (const kind of ['between', 'final', 'audit']) {
    const f = await fixture(t), i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher);
    let steps = 0; const events: string[] = [];
    const c = await MetadataContext.open(adapter, 10, async id => ({ identity: i, repo: await adapter.repo(i, id) }), (event: string) => {
      events.push(event);
      if (event === 'project_columns.ordered' && ++steps === (kind === 'between' ? 1 : 2) && kind !== 'audit') f.data.columns[0].title = 'LATE-PRIVATE';
      if (event === 'project_columns.permuted' && kind === 'audit') throw Error('PRIVATE');
    }, true), s = await mod.projectColumnOrderManagement(c, 4);
    await assert.rejects(mod.permuteProjectColumns(c, 4, { expectedRevision: s.revision, confirm: true, nonAtomic: true, columnIds: [7, 6, 5] }), (e: any) => e.status === 503 && e.code === 'PROJECT_COLUMN_PERMUTATION_UNCERTAIN');
    assert.equal(f.writes().length, kind === 'between' ? 1 : 2);
    assert.equal(events.includes('project_columns.permuted'), kind === 'audit');
  }
});
