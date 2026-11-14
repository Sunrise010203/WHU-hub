import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { projectViewFixture, projectViewFlags, viewCard } from './project-view.test-fixture';

const flags = { ...projectViewFlags, WEB_PROJECTS_VIEW_LOGIC_ENABLED: 'true', WEB_PROJECTS_CUSTOM_FIELDS_ENABLED: 'true', WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'true' };
const base = '/projects/4/custom-fields', route = '/projects/4/view', saved = '/projects/4/saved-views';
const query = (expr: unknown) => '?combinedWhere=' + encodeURIComponent(JSON.stringify(expr));
const ids = (r: { json(): any }) => r.json().cards.map((c: any) => c.id);
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = {}) {
  const f = await projectViewFixture(t, { ...flags, ...env }); f.repo.permissions.push = true;
  const r = await f.send('POST', base, { revision: 0, name: 'Effort', type: 'number' }); assert.equal(r.statusCode, 200, r.body);
  const id = r.json().fields[0].id;
  for (const [revision, number, value] of [[1, 21, 3], [2, 24, 8]]) assert.equal((await f.send('POST', base + '/cards/' + number, { revision, values: { [id]: value } })).statusCode, 200);
  f.repo.permissions.push = false; return { ...f, id };
}
test('combined filter flag is strict default off and requires custom field dependencies', async t => {
  const f = await projectViewFixture(t, { ...flags, WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'false' });
  assert.equal((await f.send('GET', route + query({ field: 'kind', value: 'pull' }))).statusCode, 400);
  assert.equal((await f.send('GET', route)).statusCode, 200);
  for (const env of [{ ...flags, WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'yes' }, { ...flags, WEB_PROJECTS_CUSTOM_FIELDS_ENABLED: 'false' }, { WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', NODE_ENV: 'test', ...env }, staticRoot: false }), /WEB_PROJECTS_(COMBINED_FILTERS|CUSTOM_FIELDS)/);
});
test('mixed OR and arbitrarily nested NOT combine native and current custom leaves', async t => {
  const f = await fixture(t), expr = { any: [{ field: 'kind', value: 'pull' }, { fieldId: f.id, op: 'lt', value: 5 }] };
  let r = await f.send('GET', route + query(expr)); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(ids(r), [21, 24]); assert.deepEqual(r.json().filters.combinedWhere, expr); assert.equal(r.json().coverage.totalCards, 4);
  r = await f.send('GET', route + query({ not: { any: [{ field: 'state', value: 'closed' }, { not: { fieldId: f.id, op: 'empty' } }] } })); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(ids(r), [22, 23]);
  assert.doesNotMatch(r.body, /PRIVATE|email|"body"/); assert.equal(f.writes().length, 0);
});
test('all old selectors remain AND constraints with mixed tree and custom sort wins', async t => {
  const f = await fixture(t), expr = { any: [{ field: 'kind', value: 'pull' }, { fieldId: f.id, op: 'lt', value: 5 }] };
  const r = await f.send('GET', route + query(expr) + '&where=' + encodeURIComponent(JSON.stringify({ field: 'labels', op: 'any', ids: [8, 7] })) + '&customWhere=' + encodeURIComponent(JSON.stringify({ fieldId: f.id, op: 'gte', value: 3 })) + '&assigneeIds=1&milestoneIds=9,10&sort=title-asc&customSort=' + f.id + ':desc');
  assert.equal(r.statusCode, 200, r.body); assert.deepEqual(ids(r), [24, 21]); assert.deepEqual(r.json().filters.where.ids, [7, 8]);
  const narrowed = await f.send('GET', route + query(expr) + '&kind=issue&columnId=5'); assert.equal(narrowed.statusCode, 200, narrowed.body); assert.deepEqual(ids(narrowed), [21]);
});
test('mixed tree reads same native sequence and HEAD adds no body or product write', async t => {
  const f = await fixture(t); f.calls.length = 0; assert.equal((await f.send('GET', route)).statusCode, 200); const paths = f.reads().map(r => r.path), n = f.reads().length;
  const r = await f.send('HEAD', route + query({ any: [{ field: 'kind', value: 'pull' }, { fieldId: f.id, op: 'empty' }] })); assert.equal(r.statusCode, 200, r.body); assert.equal(r.body, ''); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.deepEqual(f.reads().slice(n).map(r => r.path), paths); assert.equal(f.writes().length, 0);
});
for (const variant of ['unknown', 'archived', 'type'] as const) test('matching native branch cannot hide ' + variant + ' custom leaf', async t => {
  const f = await fixture(t); let id = f.id;
  if (variant === 'unknown') id = '11111111-1111-4111-8111-111111111111';
  if (variant === 'archived') { f.repo.permissions.push = true; assert.equal((await f.send('POST', base + '/' + id + '/archive', { revision: 3 })).statusCode, 200); }
  const leaf = variant === 'type' ? { fieldId: id, op: 'contains', value: '8' } : { fieldId: id, op: 'empty' };
  for (const expr of [{ any: [{ field: 'kind', value: 'issue' }, leaf] }, { all: [{ field: 'title', value: 'never' }, { not: leaf }] }]) { const r = await f.send('GET', route + query(expr) + '&q=never'); assert.equal(r.statusCode, variant === 'unknown' ? 404 : variant === 'archived' ? 409 : 400, r.body); }
});
test('native malformed nonmatching rows cannot be hidden by custom branch', async t => {
  const f = await fixture(t); f.data.cards.get(5)![1].labels = [{ id: 7, name: 'bad', color: 'invalid' }];
  const r = await f.send('GET', route + query({ any: [{ fieldId: f.id, op: 'gt', value: 0 }, { field: 'title', value: 'absent' }] })); assert.equal(r.statusCode, 502, r.body);
});
test('field revision changing during native reads rejects mixed result', async t => {
  const f = await fixture(t); f.repo.permissions.push = true; let once = false;
  f.data.before = async p => { if (!once && p.endsWith('/columns/5/issues')) { once = true; assert.equal((await f.send('POST', base + '/' + f.id + '/update', { revision: 3, name: 'Changed' })).statusCode, 200); } };
  const r = await f.send('GET', route + query({ any: [{ field: 'kind', value: 'pull' }, { fieldId: f.id, op: 'empty' }] })); assert.equal(r.statusCode, 409, r.body);
});
for (const change of ['issues', 'pulls', 'revoke', 'logout'] as const) test('final ' + change + ' denies zero-match mixed expression', async t => {
  const f = await fixture(t); let n = 0; f.data.before = async p => { if (p.endsWith('/projects/4') && ++n === 4) { if (change === 'issues') f.repo.has_issues = false; if (change === 'pulls') f.repo.has_pull_requests = false; if (change === 'revoke') f.state.denied = true; if (change === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } };
  const r = await f.send('GET', route + query({ all: [{ field: 'kind', value: 'pull' }, { fieldId: f.id, op: 'gt', value: 999 }] })); assert.equal(r.statusCode, change === 'revoke' ? 404 : change === 'logout' ? 401 : 422, r.body); assert.doesNotMatch(r.body, /Task|customValues|Planning/);
});
test('complete unfiltered projection budget includes mixed AST before selection', async t => {
  const f = await fixture(t); for (const row of [...f.data.cards.values()].flat()) row.labels = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, name: 'a'.repeat(1024), color: '123456' }));
  const r = await f.send('GET', route + query({ all: [{ field: 'title', value: 'never' }, { fieldId: f.id, op: 'empty' }] })); assert.equal(r.statusCode, 413, r.body);
});
test('exact final view budget cannot be exceeded by echoed combined AST', async t => {
  const f = await fixture(t); f.data.cards.set(5, Array.from({ length: 30 }, (_, i) => viewCard(100 + i))); f.data.cards.set(6, []);
  for (const row of f.data.cards.get(5)!) row.labels = Array.from({ length: 8 }, (_, i) => ({ id: 1000 + i, name: 'a'.repeat(1000), color: '123456' }));
  const first = await f.send('GET', route); assert.equal(first.statusCode, 200, first.body.slice(0, 200)); const gap = 256 * 1024 - Buffer.byteLength(first.body); assert.ok(gap > 0 && gap < 16384); f.data.project.description = 'x'.repeat(5 + gap);
  const exact = await f.send('GET', route); assert.equal(exact.statusCode, 200, exact.body.slice(0, 200)); assert.equal(Buffer.byteLength(exact.body), 256 * 1024);
  assert.equal((await f.send('GET', route + query({ any: [{ field: 'kind', value: 'pull' }, { fieldId: f.id, op: 'empty' }] }))).statusCode, 413);
});
for (const disabled of ['combined', 'custom'] as const) test('persisted mixed saved query stays readable but apply fails closed when ' + disabled + ' disabled', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'combined-saved-')), env = { WEB_PROJECTS_SAVED_VIEWS_ENABLED: 'true', PROJECT_FIELDS_DB_PATH: path.join(folder, 'fields.sqlite'), PROJECT_VIEWS_DB_PATH: path.join(folder, 'views.sqlite') };
  const f = await fixture(t, env); f.repo.permissions.push = true; const expr = { any: [{ field: 'kind', value: 'pull' }, { fieldId: f.id, op: 'lt', value: 5 }] };
  const r = await f.send('POST', saved, { name: 'Mixed', visibility: 'shared', query: { combinedWhere: JSON.stringify(expr) } }); assert.equal(r.statusCode, 200, r.body); const id = r.json().id;
  const apply = await f.send('GET', saved + '/' + id + '/apply'); assert.equal(apply.statusCode, 200, apply.body); assert.deepEqual(apply.json().view.cards.map((c: any) => c.id), [21, 24]);
  assert.equal((await f.send('POST', base + '/cards/21', { revision: 3, values: { [f.id]: 10 } })).statusCode, 200);
  assert.deepEqual((await f.send('GET', saved + '/' + id + '/apply')).json().view.cards.map((c: any) => c.id), [24]); await f.app.close();
  const g = await projectViewFixture(t, { ...flags, ...env, WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'false', ...(disabled === 'custom' ? { WEB_PROJECTS_CUSTOM_FIELDS_ENABLED: 'false' } : {}) }); t.after(async () => rmSync(folder, { recursive: true, force: true }));
  assert.equal((await g.send('GET', saved + '/' + id)).statusCode, 200); assert.equal((await g.send('GET', saved)).json().items.length, 1);
  const off = await g.send('GET', saved + '/' + id + '/apply'); assert.equal(off.statusCode, 503, off.body); assert.equal(off.json().error.code, disabled === 'custom' ? 'PROJECT_CUSTOM_FIELDS_DISABLED' : 'PROJECT_COMBINED_FILTERS_DISABLED');
  assert.equal((await g.send('POST', saved, { name: 'No', visibility: 'personal', query: { combinedWhere: JSON.stringify(expr) } })).statusCode, 400);
});
test('strict mixed HTTP inputs and old endpoints reject before resource reads', async t => {
  const f = await fixture(t); f.calls.length = 0;
  for (const url of [route + '?combinedWhere={}', route + '?combinedWhere=%7B', route + query({ field: 'kind', value: 'pull' }) + '&combinedWhere={}', '/projects/4' + query({ field: 'kind', value: 'pull' })]) assert.equal((await f.send('GET', url)).statusCode, 400, url);
  for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.send(method, route + query({ field: 'kind', value: 'pull' }), {})).statusCode, 400);
  assert.equal(f.reads().length, 0);
});
test('saved mixed query revision cannot change during native reads or bypass current shared writer rules', async t => {
  const f = await fixture(t, { WEB_PROJECTS_SAVED_VIEWS_ENABLED: 'true' }); f.repo.permissions.push = true;
  const expr = { any: [{ field: 'kind', value: 'pull' }, { fieldId: f.id, op: 'lt', value: 5 }] }, query = { combinedWhere: JSON.stringify(expr) };
  const made = await f.send('POST', saved, { name: 'Mixed', visibility: 'shared', query }); assert.equal(made.statusCode, 200, made.body); const id = made.json().id;
  let once = false; f.data.before = async p => { if (!once && p.endsWith('/columns/5/issues')) { once = true; assert.equal((await f.send('POST', saved + '/' + id + '/update', { revision: 1, name: 'Changed', query })).statusCode, 200); } };
  const r = await f.send('GET', saved + '/' + id + '/apply'); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'SAVED_VIEW_CHANGED');
  f.repo.permissions.push = false; assert.equal((await f.send('POST', saved + '/' + id + '/update', { revision: 2, name: 'Denied', query })).statusCode, 403); assert.equal((await f.send('POST', saved + '/' + id + '/archive', { revision: 2 })).statusCode, 403);
  assert.equal((await f.send('GET', saved + '/' + id)).json().visibility, 'shared');
});
