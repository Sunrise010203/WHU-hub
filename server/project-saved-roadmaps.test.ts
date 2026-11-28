import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from './app';
import { projectPortfolioFixture, portfolioFlags } from './project-portfolio.test-fixture';
import { viewCard } from './project-view.test-fixture';

const flags = { ...portfolioFlags, WEB_PROJECTS_SAVED_VIEWS_ENABLED: 'true', WEB_PROJECTS_SAVED_ROADMAPS_ENABLED: 'true' }, route = '/api/portal/v1/repos/10/projects/4/saved-roadmaps';
const fixture = (t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = {}) => projectPortfolioFixture(t, { ...flags, ...env });
type Fixture = Awaited<ReturnType<typeof fixture>>;
const definition = async (f: Fixture) => ({ windowStart: '2028-02-27', windowEnd: '2028-03-05', targets: [await f.target(), await f.target(10, 9), await f.target(20, 8)] });
const request = async (f: Fixture, method: 'GET' | 'POST' | 'HEAD', suffix = '', body?: any, status = 200, headers = f.headers) => { const r = await f.request(method, route + suffix, body, headers); assert.equal(r.statusCode, status, r.body.slice(0, 500)); return r; };
const make = async (f: Fixture, d: any, visibility = 'personal') => (await request(f, 'POST', '', { name: ' Saved timeline ', visibility, definition: d })).json();
async function otherLogin(f: Fixture) { f.state.actor = 3; const start = await f.app.inject('/auth/login'), cookie = String(start.headers['set-cookie']).split(';')[0], state = new URL(String(start.headers.location)).searchParams.get('state'), login = await f.app.inject({ url: '/auth/callback?code=fixture&state=' + state, headers: { cookie } }); const next = String(login.headers['set-cookie']).split(';')[0], me = await f.app.inject({ url: '/api/portal/v1/me', headers: { cookie: next } }); return { ...f.headers, cookie: next, 'x-csrf-token': me.json().csrfToken }; }

test('saved roadmaps default off without new storage or native reads and have strict dependency', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'roadmap-off-')), file = path.join(folder, 'unused.sqlite'), f = await projectPortfolioFixture(t, { PROJECT_VIEWS_DB_PATH: file });
  await request(f, 'GET', '', undefined, 503); assert.equal(existsSync(file), false); assert.ok(!f.calls.some(c => c.path.includes('/projects/')));
  for (const env of [{ ...flags, WEB_PROJECTS_SAVED_ROADMAPS_ENABLED: 'yes' }, { ...flags, WEB_PROJECTS_SAVED_VIEWS_ENABLED: 'false' }]) await assert.rejects(createApp({ env: { MODE: 'demo', NODE_ENV: 'test', ...env }, staticRoot: false }), /WEB_PROJECTS_SAVED_ROADMAPS_ENABLED/);
  await f.app.close(); rmSync(folder, { recursive: true, force: true });
});
test('personal definitions canonicalize complete multi-project schedules and apply current values not old results', async t => {
  const f = await fixture(t), d = await definition(f), a = d.targets[0]; (a as any).query = { labelIds: '8,7', labelMode: 'all' };
  const v = await make(f, d); assert.equal(v.name, 'Saved timeline'); assert.equal(v.revision, 1); assert.equal(v.schemaVersion, 1); assert.equal(v.definition.scale, 'week'); assert.equal(v.definition.targets[0].query.labelIds, '7,8'); assert.equal(v.definition.targets[0].query.includeUnassigned, 'true'); assert.equal(v.bindings, undefined);
  assert.deepEqual((await request(f, 'GET', '/' + v.id)).json(), v); assert.equal((await request(f, 'GET')).json().items.length, 1);
  let applied = (await request(f, 'GET', '/' + v.id + '/apply')).json(); assert.deepEqual(applied.roadmap.coverage, { projects: 3, totalCards: 14, matchedCards: 9 });
  await f.set(10, 4, 21, { [a.source.startFieldId]: '2028-02-28', [a.source.endFieldId]: '2028-03-01' }); applied = (await request(f, 'GET', '/' + v.id + '/apply')).json(); assert.equal(applied.roadmap.groups[0].roadmap.timeline.bars[0].startDate, '2028-02-28'); assert.equal(applied.savedRoadmap.revision, 1); assert.equal(f.writes().length, 0);
});
test('read-only creator can manage personal but cannot create shared', async t => {
  const f = await fixture(t), d = await definition(f); f.repo.permissions.push = false; await request(f, 'POST', '', { name: 'Shared', visibility: 'shared', definition: d }, 403); const v = await make(f, d);
  const r = await request(f, 'POST', '/' + v.id + '/update', { revision: 1, name: 'Revised', definition: d }); assert.equal(r.json().revision, 2);
});
test('shared authorizations are current anchor write plus all-target read, personal records never leak to another writer', async t => {
  const f = await fixture(t), d = await definition(f), personal = await make(f, d), shared = await make(f, d, 'shared'), headers = await otherLogin(f); f.repo.permissions.push = false;
  await request(f, 'GET', '/' + personal.id, undefined, 404, headers); await request(f, 'POST', '/' + personal.id + '/archive', { revision: 1 }, 404, headers); assert.deepEqual((await request(f, 'GET', '', undefined, 200, headers)).json().items.map((v: any) => v.id), [shared.id]);
  await request(f, 'GET', '/' + shared.id + '/apply', undefined, 200, headers); await request(f, 'POST', '/' + shared.id + '/archive', { revision: 1 }, 403, headers); f.repo.permissions.push = true;
  const r = await request(f, 'POST', '/' + shared.id + '/update', { revision: 1, name: 'Other writer', definition: d }, 200, headers); assert.equal(r.json().creator.id, 2); assert.equal(r.json().visibility, 'shared');
});
for (const change of ['revoke', 'project', 'rename', 'foreign-project']) test('stored definition never replays inaccessible or rebound target content: ' + change, async t => {
  const f = await fixture(t), d = await definition(f), v = await make(f, d); if (change === 'revoke') f.portfolio.denied.add(20); if (change === 'project') f.otherRepo.has_projects = false; if (change === 'rename') f.otherRepo.name = 'renamed'; if (change === 'foreign-project') f.otherProject.repo_id = 10;
  for (const suffix of ['', '/' + v.id, '/' + v.id + '/apply']) { const r = await request(f, 'GET', suffix, undefined, change === 'revoke' ? 404 : change === 'rename' ? 409 : 422); assert.doesNotMatch(r.body, /Saved timeline|windowStart|startFieldId|"targets"/); }
});
test('lost target allows explicit replacement or metadata-only archival but restore still requires all targets', async t => {
  const f = await fixture(t), d = await definition(f), a = await make(f, d), b = await make(f, d); f.portfolio.denied.add(20);
  const receipt = (await request(f, 'POST', '/' + a.id + '/archive', { revision: 1 })).json(); assert.deepEqual(receipt, { id: a.id, revision: 2, archived: true }); await request(f, 'POST', '/' + a.id + '/restore', { revision: 2 }, 404);
  const next = { ...d, targets: d.targets.slice(0, 2) }; const v = (await request(f, 'POST', '/' + b.id + '/update', { revision: 1, name: 'Repaired', definition: next })).json(); assert.equal(v.definition.targets.length, 2); await request(f, 'GET', '/' + b.id + '/apply');
  f.portfolio.denied.delete(20); assert.equal((await request(f, 'POST', '/' + a.id + '/restore', { revision: 2 })).json().revision, 3);
});
test('revision and archive state CAS prevent lost writes and archived application', async t => {
  const f = await fixture(t), d = await definition(f), v = await make(f, d); const rs = await Promise.all(['One', 'Two'].map(name => f.request('POST', route + '/' + v.id + '/update', { revision: 1, name, definition: d }))); assert.deepEqual(rs.map(r => r.statusCode).sort(), [200, 409]);
  await request(f, 'POST', '/' + v.id + '/archive', { revision: 1 }, 409); await request(f, 'POST', '/' + v.id + '/archive', { revision: 2 }); await request(f, 'GET', '/' + v.id + '/apply', undefined, 409); assert.equal((await request(f, 'GET')).json().items.length, 0); assert.equal((await request(f, 'GET', '?archived=true')).json().items.length, 1); await request(f, 'POST', '/' + v.id + '/restore', { revision: 2 }, 409); await request(f, 'POST', '/' + v.id + '/restore', { revision: 3 });
});
for (const mutation of ['visibility', 'creator', 'result', 'duplicate', 'query', 'bad-name', 'string-revision', 'scale', 'unknown']) test('strict saved roadmap input rejects ' + mutation, async t => {
  const f = await fixture(t), d = await definition(f), v = await make(f, d), body: any = { revision: 1, name: 'Update', definition: d };
  if (mutation === 'visibility') body.visibility = 'shared'; if (mutation === 'creator') body.creator = { id: 3 }; if (mutation === 'result') body.definition.groups = []; if (mutation === 'duplicate') body.definition.targets.push(d.targets[0]); if (mutation === 'query') body.definition.targets[0].query = { includeUnassigned: 'false' }; if (mutation === 'bad-name') body.name = 'Bad\nName'; if (mutation === 'string-revision') body.revision = '1'; if (mutation === 'scale') body.definition.scale = 'quarter'; if (mutation === 'unknown') body.extra = 1;
  await request(f, 'POST', '/' + v.id + '/update', body, 400); assert.equal((await request(f, 'GET', '/' + v.id)).json().revision, 1);
});
test('HTTP Origin CSRF unknown URL queries read bodies UUID and HEAD boundaries', async t => {
  const f = await fixture(t), d = await definition(f), v = await make(f, d); await request(f, 'POST', '/' + v.id + '/archive', { revision: 1 }, 403, { ...f.headers, 'x-csrf-token': 'bad' }); await request(f, 'POST', '/' + v.id + '/archive', { revision: 1 }, 403, { ...f.headers, origin: 'http://evil.invalid' }); await request(f, 'GET', '/' + v.id + '?q=x', undefined, 400); await request(f, 'GET', '', {}, 400); await request(f, 'GET', '/invalid', undefined, 400); assert.equal((await request(f, 'HEAD', '/' + v.id)).body, '');
});
test('configuration CRUD reads Project identities but never scans cards, source fields resolved only on live apply', async t => {
  const f = await fixture(t), d = await definition(f); d.targets[0].source.startFieldId = '11111111-1111-4111-8111-111111111111'; f.calls.splice(0); const v = await make(f, d); await request(f, 'GET'); await request(f, 'GET', '/' + v.id); assert.ok(!f.calls.some(c => /\/columns|\/issues/.test(c.path))); await request(f, 'GET', '/' + v.id + '/apply', undefined, 404);
});
test('new additive storage preserves old saved-view bytes, survives restart, stores no cards and permits definition repair with portfolio off', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'roadmap-store-')), file = path.join(folder, 'views.sqlite'), env = { PROJECT_VIEWS_DB_PATH: file }, f = await fixture(t, env), d = await definition(f), old = await f.send('POST', '/projects/4/saved-views', { name: 'Old query', visibility: 'personal', query: {} }); assert.equal(old.statusCode, 200, old.body);
  const db = new DatabaseSync(file, { readOnly: true }), before = db.prepare('SELECT * FROM project_saved_views').all(), v = await make(f, d); await request(f, 'GET', '/' + v.id + '/apply'); assert.deepEqual(db.prepare('SELECT * FROM project_saved_views').all(), before); const raw = String(db.prepare('SELECT data FROM project_saved_roadmaps').get()!.data); assert.doesNotMatch(raw, /"cards"|"groups"|accessToken|fixture-editing-token/); db.close(); await f.app.close();
  const g = await fixture(t, { ...env, WEB_PROJECTS_PORTFOLIO_ENABLED: 'false' }); assert.deepEqual((await request(g, 'GET', '/' + v.id)).json(), v); await request(g, 'GET', '/' + v.id + '/apply', undefined, 503); await request(g, 'POST', '/' + v.id + '/update', { revision: 1, name: 'Fixed while off', definition: d }); assert.equal((await g.send('GET', '/projects/4/saved-views/' + old.json().id)).statusCode, 200); await g.app.close(); rmSync(folder, { recursive: true, force: true });
});
test('lists paginate definitions with hasMore and enforce per-person shared capacity including archives', async t => {
  const f = await fixture(t), d = await definition(f); let last: any; for (let i = 0; i < 100; i++) last = await make(f, d); const page = (await request(f, 'GET')).json(); assert.equal(page.items.length, 20); assert.equal(page.hasMore, true); assert.equal((await request(f, 'GET', '?page=5')).json().hasMore, false); await request(f, 'POST', '/' + last.id + '/archive', { revision: 1 }); await request(f, 'POST', '', { name: 'Overflow', visibility: 'personal', definition: d }, 429); assert.equal((await make(f, d, 'shared')).visibility, 'shared');
});
for (const change of ['definition', 'archive', 'field', 'revoke']) test('last native check cannot return changed saved definition or earlier field revision: ' + change, async t => {
  const f = await fixture(t), d = await definition(f), v = await make(f, d); f.calls.splice(0); await request(f, 'GET', '/' + v.id + '/apply');
  const target = change === 'field' || change === 'revoke' ? '/api/v1/repos/owner/target/projects/4' : '/api/v1/repos/owner/other/projects/8', total = f.calls.filter(c => c.path === target).length; let count = 0, changed = false;
  f.portfolio.before = async p => { if (p === target && ++count === total) { changed = true;
    if (change === 'definition') await request(f, 'POST', '/' + v.id + '/update', { revision: 1, name: 'Late definition', definition: d });
    if (change === 'archive') await request(f, 'POST', '/' + v.id + '/archive', { revision: 1 });
    if (change === 'field') await f.field(10, 4, 'text', 'Late field'); if (change === 'revoke') f.portfolio.denied.add(10);
  } };
  const r = await request(f, 'GET', '/' + v.id + '/apply', undefined, change === 'revoke' ? 404 : 409); assert.ok(changed); if (change !== 'revoke') assert.equal(r.json().error.code, change === 'field' ? 'PROJECT_FIELDS_CHANGED' : 'SAVED_ROADMAP_CHANGED'); assert.doesNotMatch(r.body, /Saved timeline|windowStart|"groups"/);
});
test('list rechecks earlier non-anchor target after later definition reads and never silently drops a denied row', async t => {
  const f = await fixture(t), d = await definition(f); await make(f, { ...d, targets: [d.targets[1]] }); await make(f, { ...d, targets: [d.targets[2]] }); let changed = false;
  f.portfolio.before = p => { if (!changed && p === '/api/v1/repos/owner/target/projects/9') { changed = true; f.portfolio.denied.add(20); } };
  const r = await request(f, 'GET', '', undefined, 404); assert.ok(changed); assert.doesNotMatch(r.body, /Saved timeline|"items"|hasMore|windowStart/);
});
test('list SQL page changes while identities are read fail instead of returning old membership or hasMore', async t => {
  const f = await fixture(t), d = await definition(f); await make(f, d); let changed = false, count = 0;
  f.portfolio.before = async p => { if (!changed && p === '/api/v1/repos/owner/other/projects/8' && ++count === 2) { changed = true; await make(f, d); } };
  const r = await request(f, 'GET', '', undefined, 409); assert.ok(changed); assert.equal(r.json().error.code, 'SAVED_ROADMAP_CHANGED');
});
for (const action of ['create', 'update', 'archive', 'restore'] as const) test('actual persisted ' + action + ' followed by revoked writer returns unknown, never fake rollback', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'roadmap-post-')), file = path.join(folder, 'views.sqlite'), f = await fixture(t, { PROJECT_VIEWS_DB_PATH: file }), d = await definition(f); let v = action === 'create' ? undefined : await make(f, d, 'shared');
  if (action === 'restore') { await request(f, 'POST', '/' + v.id + '/archive', { revision: 1 }); v.revision = 2; }
  const before = v?.revision ?? 0, db = new DatabaseSync(file, { readOnly: true }); let changed = false;
  f.portfolio.before = p => { if (!changed && p === '/api/v1/repos/owner/target/projects/4' && Number(db.prepare('SELECT MAX(revision) AS n FROM project_saved_roadmaps').get()!.n) > before) { changed = true; f.repo.permissions.push = false; } };
  const body = action === 'create' ? { name: 'Uncertain', visibility: 'shared', definition: d } : action === 'update' ? { revision: before, name: 'Uncertain', definition: d } : { revision: before };
  const r = await request(f, 'POST', action === 'create' ? '' : '/' + v.id + '/' + action, body, 409); assert.ok(changed); assert.equal(r.json().error.code, 'SAVED_ROADMAP_WRITE_UNCERTAIN'); assert.equal(Number(db.prepare('SELECT MAX(revision) AS n FROM project_saved_roadmaps').get()!.n), before + 1); db.close(); await f.app.close(); rmSync(folder, { recursive: true, force: true });
});
test('all target authorization precedes any live application card reads and zero matches cannot hide invalid dates', async t => {
  const f = await fixture(t), d = await definition(f), a = d.targets[0], v = await make(f, { ...d, targets: d.targets.map(t => ({ ...t, query: { q: 'none' } })) });
  f.portfolio.denied.add(20); f.calls.splice(0); await request(f, 'GET', '/' + v.id + '/apply', undefined, 404); assert.ok(!f.calls.some(c => /\/columns|\/issues/.test(c.path))); f.portfolio.denied.delete(20);
  await f.set(10, 4, 25, { [a.source.startFieldId]: '2028-03-02', [a.source.endFieldId]: '2028-03-01' }); const r = await request(f, 'GET', '/' + v.id + '/apply', undefined, 409); assert.equal(r.json().error.code, 'PROJECT_ROADMAP_DATES_INVALID');
});
test('final combined saved wrapper budget rejects when the standalone complete portfolio itself still fits', async t => {
  const f = await fixture(t), a = await f.target(), d = { windowStart: '2028-02-27', windowEnd: '2028-03-05', targets: [a] }, v = await make(f, d), rows = Array.from({ length: 100 }, (_, i) => ({ ...viewCard(100 + i, [7, 8]), labels: [{ id: 7, name: 'L'.repeat(1024), color: 'abcdef' }, { id: 8, name: 'M'.repeat(400), color: '123456' }], projects: [{ id: 4, type: 'repository', repo_id: 10 }] }));
  f.membership.rows.splice(0, f.membership.rows.length, ...rows); f.data.cards.set(5, rows); f.data.cards.set(6, []); let low = 1, high = 1024;
  while (low < high) { const n = Math.ceil((low + high) / 2); for (const row of rows) row.title = 't'.repeat(n); const r = await f.preview(d); if (r.statusCode === 200) low = n; else { assert.equal(r.statusCode, 413, r.body); high = n - 1; } }
  for (const row of rows) row.title = 't'.repeat(low); assert.equal((await f.preview(d)).statusCode, 200); const r = await request(f, 'GET', '/' + v.id + '/apply', undefined, 413); assert.equal(r.json().error.code, 'SAVED_ROADMAP_LIMIT'); assert.equal((await request(f, 'GET', '/' + v.id)).json().revision, 1);
});
test('origin/schema binding rejects unrelated existing stores without rewriting version', async () => {
  const { ProjectSavedRoadmaps } = await import('./project-saved-roadmaps'); const folder = mkdtempSync(path.join(tmpdir(), 'roadmap-origin-')), file = path.join(folder, 'views.sqlite'), a = new ProjectSavedRoadmaps(file, 'http://first'); a.close(); assert.throws(() => new ProjectSavedRoadmaps(file, 'http://second'), /another Gitea origin/);
  const db = new DatabaseSync(file); db.prepare('UPDATE project_view_origin SET version=2').run(); db.close(); assert.throws(() => new ProjectSavedRoadmaps(file, 'http://first'), /unsupported schema/); const read = new DatabaseSync(file, { readOnly: true }); assert.equal(read.prepare('SELECT version FROM project_view_origin').get()!.version, 2); read.close(); rmSync(folder, { recursive: true, force: true });
});
test('definitions retain mixed custom syntax when field and portfolio features are disabled without broadening apply', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'roadmap-flags-')), env = { PROJECT_VIEWS_DB_PATH: path.join(folder, 'views.sqlite') }, f = await fixture(t, env), d = await definition(f), a = d.targets[0]; (a as any).query = { combinedWhere: JSON.stringify({ any: [{ field: 'kind', value: 'pull' }, { fieldId: a.source.startFieldId, op: 'eq', value: '2028-02-28' }] }) }; const v = await make(f, d); await f.app.close();
  const g = await fixture(t, { ...env, WEB_PROJECTS_PORTFOLIO_ENABLED: 'false', WEB_PROJECTS_ROADMAP_ENABLED: 'false', WEB_PROJECTS_CUSTOM_FIELDS_ENABLED: 'false', WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'false', WEB_PROJECTS_ITERATIONS_ENABLED: 'false', WEB_PROJECTS_RECURRING_ENABLED: 'false' }); assert.deepEqual((await request(g, 'GET', '/' + v.id)).json(), v); await request(g, 'POST', '/' + v.id + '/update', { revision: 1, name: 'Repaired while flags off', definition: d }); await request(g, 'GET', '/' + v.id + '/apply', undefined, 503); await g.app.close(); rmSync(folder, { recursive: true, force: true });
});
test('normalized configuration and HTTP byte limits reject before business reads or SQL writes', async t => {
  const f = await fixture(t), d = await definition(f), a = d.targets[0], leaves = Array.from({ length: 3 }, () => ({ fieldId: a.source.startFieldId, op: 'eq', value: 'x'.repeat(1000) })), large = { ...d, targets: [4, 9, 11, 12].map(projectId => ({ ...a, projectId, query: { customWhere: JSON.stringify({ all: leaves }), combinedWhere: JSON.stringify({ any: leaves }) } })) }; f.calls.splice(0);
  await request(f, 'POST', '', { name: 'Too large', visibility: 'personal', definition: large }, 400); assert.ok(f.calls.every(c => c.path === '/api/v1/user')); await request(f, 'POST', '', { name: 'HTTP limit', visibility: 'personal', definition: d, padding: 'x'.repeat(32768) }, 413); assert.equal((await request(f, 'GET')).json().items.length, 0);
});
test('shared storage quota spans creators while personal quotas are isolated and UTF8 names remain bounded', async t => {
  const { ProjectSavedRoadmaps, savedRoadmapDefinition } = await import('./project-saved-roadmaps'), f = await fixture(t), d = savedRoadmapDefinition(await definition(f)), store = new ProjectSavedRoadmaps(':memory:', 'http://quota'), first = { key: 'quota', repoId: 10, projectId: 4, actor: { id: 2, login: 'first' } }, second = { ...first, actor: { id: 3, login: 'second' } }, bindings = d.targets.map(x => ({ repositoryId: x.repositoryId, projectId: x.projectId, ownerId: 1, owner: 'owner', name: x.repositoryId === 10 ? 'target' : 'other' }));
  try { for (let i = 0; i < 100; i++) store.create(i % 2 ? first : second, { name: 'Shared', definition: d, visibility: 'shared' }, bindings); assert.throws(() => store.create(second, { name: 'Overflow', definition: d, visibility: 'shared' }, bindings), (e: any) => e.status === 429); assert.equal(store.create(first, { name: 'Personal', definition: d, visibility: 'personal' }, bindings).value.visibility, 'personal'); assert.equal(store.create(second, { name: 'Personal', definition: d, visibility: 'personal' }, bindings).value.creator.id, 3); } finally { store.close(); }
  await request(f, 'POST', '', { name: '中'.repeat(54), visibility: 'personal', definition: d }, 400); assert.equal((await request(f, 'POST', '', { name: '中'.repeat(53), visibility: 'personal', definition: d })).json().name.length, 53);
});
