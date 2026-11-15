import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { projectViewFixture, projectViewFlags, viewCard } from './project-view.test-fixture';
import { projectMembershipFixture as fixture, membershipFlags, memberProject } from './project-membership.test-fixture';

const route = '/projects/4/view', full = route + '?includeUnassigned=true', base = '/projects/4/custom-fields', saved = '/projects/4/saved-views';
const ids = (r: { json(): any }) => r.json().cards.map((c: any) => c.id);
const fieldFlags = { WEB_PROJECTS_CUSTOM_FIELDS_ENABLED: 'true', WEB_PROJECTS_VIEW_LOGIC_ENABLED: 'true', WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'true' };
test('membership default off strict flag and dependencies do not change legacy reads', async t => {
  const f = await projectViewFixture(t, projectViewFlags); assert.equal((await f.send('GET', full)).statusCode, 400); assert.equal((await f.send('GET', route)).json().coverage.scope, 'placed-cards');
  for (const env of [{ WEB_PROJECTS_MEMBERSHIP_ENABLED: 'yes' }, { WEB_PROJECTS_MEMBERSHIP_ENABLED: 'true' }, { ...membershipFlags, WEB_PROJECTS_READ_ENABLED: 'false' }]) await assert.rejects(createApp({ env: { MODE: 'demo', NODE_ENV: 'test', ...env }, staticRoot: false }), /WEB_PROJECTS_(MEMBERSHIP|VIEW)/);
});
test('full native membership adds real unassigned Issue PR without fabricating a column or changing old scope', async t => {
  const f = await fixture(t), legacy = await f.send('GET', route); assert.equal(legacy.statusCode, 200, legacy.body); assert.deepEqual(ids(legacy), [21, 22, 23, 24]);
  const r = await f.send('GET', full); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(ids(r), [21, 22, 23, 24, 25, 26]); assert.equal(r.json().coverage.scope, 'project-members'); assert.equal(r.json().coverage.totalCards, 6); assert.deepEqual(r.json().cards.slice(-2).map((c: any) => c.columnId), [null, null]); assert.equal(r.json().columns.length, 3); assert.doesNotMatch(r.body, /PRIVATE|email|"body"|projects/);
  assert.equal(f.writes().length, 0); const head = await f.send('HEAD', full); assert.equal(head.statusCode, 200, head.body); assert.equal(head.body, '');
});
test('explicit placement selectors and native conditions AND over complete members', async t => {
  const f = await fixture(t); assert.deepEqual(ids(await f.send('GET', full + '&placement=unassigned')), [25, 26]); assert.deepEqual(ids(await f.send('GET', full + '&placement=placed')), [21, 22, 23, 24]); assert.deepEqual(ids(await f.send('GET', full + '&placement=unassigned&kind=pull')), [26]);
  assert.deepEqual(ids(await f.send('GET', full + '&placement=unassigned&columnId=5')), []); assert.equal((await f.send('GET', route + '?includeUnassigned=false')).json().filters.includeUnassigned, undefined);
  for (const suffix of ['?includeUnassigned=1', '?includeUnassigned=', '?placement=unassigned', '?includeUnassigned=false&placement=placed', '?includeUnassigned=true&placement=any', '?includeUnassigned=true&includeUnassigned=false']) assert.equal((await f.send('GET', route + suffix)).statusCode, 400, suffix);
});
for (const unit of ['has_issues', 'has_pull_requests'] as const) test('complete membership always requires ' + unit + ' even when target Project lacks that kind', async t => {
  const f = await fixture(t); f.data.cards.set(6, []); f.membership.rows = f.membership.rows.filter(r => !r.pull_request); f.repo[unit] = false;
  const r = await f.send('GET', full + '&q=never'); assert.equal(r.statusCode, 422, r.body); assert.doesNotMatch(r.body, /Task|columnId/);
});
test('no-column Project still returns native membership rather than empty placed view', async t => {
  const f = await fixture(t); f.data.columns = []; f.data.cards.clear(); const r = await f.send('GET', full); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().columns.length, 0); assert.equal(r.json().cards.length, 6); assert.ok(r.json().cards.every((c: any) => c.columnId === null));
});
test('empty complete member directory is explicit while unrelated rows are not returned', async t => {
  const f = await fixture(t); f.data.columns = []; f.data.cards.clear(); for (const row of f.membership.rows) row.projects = null;
  const r = await f.send('GET', full); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(ids(r), []); assert.equal(r.json().coverage.totalCards, 0);
});
for (const variant of ['absent', 'duplicate', 'foreign', 'kind', 'rowDuplicate', 'rowForeign'] as const) test('full directory rejects malformed ' + variant + ' even nonmatching native rows', async t => {
  const f = await fixture(t), row = f.membership.rows.at(-1)!;
  if (variant === 'absent') delete row.projects; if (variant === 'duplicate') row.projects = [memberProject, memberProject]; if (variant === 'foreign') row.projects = [{ ...memberProject, repo_id: 999 }]; if (variant === 'kind') delete row.pull_request; if (variant === 'rowDuplicate') f.membership.rows.push(row); if (variant === 'rowForeign') row.repository.id = 999;
  const r = await f.send('GET', full + '&q=never'); assert.equal(r.statusCode, variant === 'foreign' || variant === 'rowForeign' ? 422 : 502, r.body);
});
test('placed card without corresponding native Project membership rejects whole view', async t => {
  const f = await fixture(t); f.membership.rows[0].projects = null; assert.equal((await f.send('GET', full)).statusCode, 409);
});
for (const variant of ['membership', 'metadata', 'directory'] as const) test('two complete observations detect late ' + variant + ' change', async t => {
  const f = await fixture(t); let n = 0; f.membership.before = p => { if (p.endsWith('/projects/4') && ++n === 4) { if (variant === 'membership') f.membership.rows[4].projects = null; if (variant === 'metadata') f.membership.rows[4].title = 'Changed'; if (variant === 'directory') f.membership.rows.push({ ...viewCard(28), projects: null }); } };
  const r = await f.send('GET', full + '&placement=placed'); assert.equal(r.statusCode, 409, r.body);
});
test('target alias membership or metadata cannot disagree with full repository list', async t => {
  const f = await fixture(t); f.membership.before = p => p.endsWith('/issues/25') ? Response.json({ ...f.membership.rows[4], projects: null }) : undefined;
  const r = await f.send('GET', full + '&placement=placed'); assert.equal(r.statusCode, 409, r.body);
});
for (const change of ['revoke', 'logout', 'issue', 'pull'] as const) test('final ' + change + ' denies zero matching full members', async t => {
  const f = await fixture(t); let n = 0; f.membership.before = async (p, q) => { if (p.endsWith('/issues') && q.get('page') === '2' && ++n === 2) { if (change === 'revoke') f.state.denied = true; if (change === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); if (change === 'issue') f.repo.has_issues = false; if (change === 'pull') f.repo.has_pull_requests = false; } };
  const r = await f.send('GET', full + '&q=never'); assert.equal(r.statusCode, change === 'revoke' ? 404 : change === 'logout' ? 401 : 422, r.body); assert.doesNotMatch(r.body, /Task|customValues/);
});
test('field values bind true Project members and survive moving between unassigned and placed without leaving Project', async t => {
  const f = await fixture(t, fieldFlags); f.repo.permissions.push = true; const schema = await f.send('POST', base, { revision: 0, name: 'Effort', type: 'number' }); assert.equal(schema.statusCode, 200, schema.body); const id = schema.json().fields[0].id;
  const write = await f.send('POST', base + '/cards/25', { revision: 1, values: { [id]: 8 } }); assert.equal(write.statusCode, 200, write.body); assert.equal((await f.send('GET', base + '/cards/25')).json().values[id], 8);
  const filtered = await f.send('GET', full + '&combinedWhere=' + encodeURIComponent(JSON.stringify({ any: [{ field: 'kind', value: 'pull' }, { fieldId: id, op: 'gt', value: 5 }] }))); assert.equal(filtered.statusCode, 200, filtered.body); assert.deepEqual(ids(filtered), [24, 25, 26]);
  f.data.cards.get(6)!.push(f.membership.rows[4]); assert.equal((await f.send('GET', base + '/cards/25')).json().values[id], 8); assert.equal((await f.send('GET', route)).json().cards.find((c: any) => c.id === 25).customValues[id], 8);
  assert.equal((await f.send('GET', base + '/cards/27')).statusCode, 404); assert.equal(f.writes().length, 0);
});
test('saved full membership query persists across restart and refuses flag-off apply without dropping scope', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'member-saved-')), env = { WEB_PROJECTS_VIEW_LOGIC_ENABLED: 'true', WEB_PROJECTS_SAVED_VIEWS_ENABLED: 'true', PROJECT_VIEWS_DB_PATH: path.join(folder, 'views.sqlite') }, f = await fixture(t, env); f.repo.permissions.push = true;
  const made = await f.send('POST', saved, { name: 'Unassigned', visibility: 'shared', query: { includeUnassigned: 'true', placement: 'unassigned' } }); assert.equal(made.statusCode, 200, made.body); const id = made.json().id;
  const apply = await f.send('GET', saved + '/' + id + '/apply'); assert.equal(apply.statusCode, 200, apply.body); assert.deepEqual(apply.json().view.cards.map((c: any) => c.id), [25, 26]); await f.app.close();
  const g = await projectViewFixture(t, { ...membershipFlags, ...env, WEB_PROJECTS_MEMBERSHIP_ENABLED: 'false' }); t.after(async () => rmSync(folder, { recursive: true, force: true }));
  assert.equal((await g.send('GET', saved + '/' + id)).statusCode, 200); const off = await g.send('GET', saved + '/' + id + '/apply'); assert.equal(off.statusCode, 503, off.body); assert.equal(off.json().error.code, 'PROJECT_MEMBERSHIP_DISABLED');
});
test('unassigned rows contribute to entire256KiB view budget before a placed-only filter', async t => {
  const f = await fixture(t); f.membership.rows.push({ ...viewCard(28), projects: [memberProject] }); for (const row of f.membership.rows.filter(r => [25, 26, 28].includes(r.id))) row.labels = Array.from({ length: 100 }, (_, i) => ({ id: 100 + i, name: 'a'.repeat(1024), color: '123456' }));
  f.data.project.description = 'a'.repeat(16384); const r = await f.send('GET', full + '&placement=placed&q=never'); assert.equal(r.statusCode, 413, r.body.slice(0, 200));
});
test('complete member capacity rejects101 target members without truncating to placed cards', async t => {
  const f = await fixture(t); f.data.columns = []; f.data.cards.clear(); f.membership.rows = Array.from({ length: 101 }, (_, i) => ({ ...viewCard(100 + i), projects: [memberProject] }));
  assert.equal((await f.send('GET', full + '&placement=placed')).statusCode, 413);
});
test('repository scan counts all nonmembers and requires real empty page through1000 rows', async t => {
  const f = await fixture(t); f.data.columns = []; f.data.cards.clear(); f.membership.rows = Array.from({ length: 1000 }, (_, i) => ({ ...viewCard(100 + i), projects: null }));
  const first = await f.send('GET', full); assert.equal(first.statusCode, 200, first.body); assert.deepEqual(ids(first), []); f.membership.rows.push({ ...viewCard(1100), projects: null }); assert.equal((await f.send('GET', full)).statusCode, 413);
});
test('short pages do not terminate complete directory scan early', async t => {
  const f = await fixture(t); let calls = 0; f.membership.before = (p, q) => { if (p === '/api/v1/repos/owner/target/issues') { calls++; return Response.json(f.membership.rows.slice(Number(q.get('page')) - 1, Number(q.get('page')))); } };
  const r = await f.send('GET', full); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().cards.length, 6); assert.equal(calls, 16);
});
test('missing Project refuses before whole repository discussion enumeration', async t => {
  const f = await fixture(t); const r = await f.send('GET', '/projects/999/view?includeUnassigned=true'); assert.equal(r.statusCode, 404, r.body); assert.equal(f.calls.filter(c => c.path.endsWith('/issues')).length, 0);
});
test('Project changes while final directory scan runs cannot return old Project metadata', async t => {
  const f = await fixture(t); let scans = 0; f.membership.before = (p, q) => { if (p.endsWith('/issues') && q.get('page') === '2' && ++scans === 2) f.data.project.title = 'Changed project'; };
  assert.equal((await f.send('GET', full)).statusCode, 409);
});
test('late value-write revoke in complete mode returns uncertain and committed unassigned value can be reconciled', async t => {
  const f = await fixture(t, fieldFlags); f.repo.permissions.push = true; const schema = await f.send('POST', base, { revision: 0, name: 'Effort', type: 'number' }), id = schema.json().fields[0].id; let n = 0;
  f.membership.before = p => { if (p.endsWith('/projects/4') && ++n === 12) f.state.denied = true; };
  const r = await f.send('POST', base + '/cards/25', { revision: 1, values: { [id]: 9 } }); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_FIELD_WRITE_UNCERTAIN'); assert.doesNotMatch(r.body, /customValues|Task/);
  f.state.denied = false; f.membership.before = undefined; const read = await f.send('GET', base + '/cards/25'); assert.equal(read.statusCode, 200, read.body); assert.equal(read.json().revision, 2); assert.equal(read.json().values[id], 9); assert.equal(f.writes().length, 0);
});
test('unassigned malformed metadata cannot be hidden by placed-only selection', async t => {
  const f = await fixture(t); f.membership.rows[4].labels[0].color = 'invalid'; assert.equal((await f.send('GET', full + '&placement=placed')).statusCode, 502);
});
for (const drift of ['actual', 'refreshed', 'grant'] as const) test('complete member helper binds actual and independently refreshed credentials before first dispatch ' + drift, async () => {
  const { GiteaAdapter, OAUTH_SCOPES } = await import('./gitea'), { MetadataContext } = await import('./issue-metadata'), { projectMembership } = await import('./project-membership');
  const identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, fixed = structuredClone(identity), repo = { id: 10, ownerId: 1, owner: 'owner', name: 'target', visibility: 'private', archived: false, projectsEnabled: true, issuesEnabled: true, pullsEnabled: true, permissions: { read: true, write: false, admin: false } } as any; let calls = 0, reads = 0;
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: 'x', clientSecret: 'x', portalOrigin: 'http://127.0.0.1:4180' }, async () => { reads++; return new Response(null, { status: 404 }); });
  const access = async () => { if (++calls === 2) { if (drift === 'actual') identity.accessToken = 'changed'; if (drift === 'refreshed') fixed.accessToken = 'substitute'; if (drift === 'grant') identity.oauthScopes = [...OAUTH_SCOPES, 'all'] as any; } return { identity: calls === 1 ? identity : fixed, repo }; };
  const c = await MetadataContext.open(adapter, 10, access, () => {}, false); await assert.rejects(projectMembership(c, 4, () => ({} as any)), (e: any) => [401, 403].includes(e.status)); assert.equal(reads, 0);
});
test('custom reader disabled membership cannot silently ignore a saved complete scope', async () => {
  const { ProjectCustomFields } = await import('./project-custom-fields'), { projectCustomView } = await import('./project-custom-view'), { projectViewQuery } = await import('./project-view');
  const store = new ProjectCustomFields(':memory:', 'origin'); try { await assert.rejects(projectCustomView(store)({} as any, 4, { ...projectViewQuery({}), includeUnassigned: true }), (e: any) => e.status === 503 && e.code === 'PROJECT_MEMBERSHIP_DISABLED'); } finally { store.close(); }
});
for (const variant of ['null', 'envelope', 'oversizedPage', 'invalidUtf8', 'tooManyProjects', 'unsupportedType', 'missingOwner'] as const) test('complete directory transport and relation limits reject ' + variant, async t => {
  const f = await fixture(t); f.membership.before = p => {
    if (p !== '/api/v1/repos/owner/target/issues') return;
    if (variant === 'null') return Response.json(null); if (variant === 'envelope') return Response.json({ items: [] }); if (variant === 'oversizedPage') return Response.json(Array.from({ length: 21 }, (_, i) => ({ ...viewCard(100 + i), projects: null }))); if (variant === 'invalidUtf8') return new Response(Uint8Array.from([91, 34, 255, 34, 93]));
    if (variant === 'tooManyProjects') return Response.json([{ ...viewCard(25), projects: Array.from({ length: 101 }, (_, i) => ({ ...memberProject, id: i + 1 })) }]);
    if (variant === 'unsupportedType') return Response.json([{ ...viewCard(25), projects: [{ ...memberProject, type: 'individual' }] }]); return Response.json([{ ...viewCard(25), repository: { id: 10, name: 'target' }, projects: null }]);
  };
  const r = await f.send('GET', full); assert.equal(r.statusCode, variant === 'oversizedPage' || variant === 'tooManyProjects' ? 413 : variant === 'unsupportedType' ? 422 : 502, r.body);
});
test('complete reads reject bodies and cannot extend old board endpoints', async t => {
  const f = await fixture(t); for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.send(method, full, {})).statusCode, 400);
  assert.equal((await f.send('GET', '/projects/4?includeUnassigned=true')).statusCode, 400); assert.equal(f.calls.filter(c => c.path.endsWith('/issues')).length, 0);
});
test('membership revision and private values are not exposed after final Project deletion', async t => {
  const f = await fixture(t); let n = 0; f.membership.before = p => p.endsWith('/projects/4') && ++n === 6 ? new Response(null, { status: 404 }) : undefined;
  const r = await f.send('GET', full); assert.equal(r.statusCode, 404, r.body); assert.doesNotMatch(r.body, /Planning|Task/);
});
