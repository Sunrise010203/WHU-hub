import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { viewCard } from './project-view.test-fixture';
import { portfolioFlags, portfolioRoute, projectPortfolioFixture as fixture } from './project-portfolio.test-fixture';

const window = { windowStart: '2028-02-27', windowEnd: '2028-03-04' };
type Fixture = Awaited<ReturnType<typeof fixture>>;
const check = async (f: Fixture, targets: any[], status = 200, extra = {}) => { const r = await f.preview({ ...window, targets, ...extra }); assert.equal(r.statusCode, status, r.body); return r; };

test('portfolio defaults off and leaves old single Project view available', async t => {
  const f = await fixture(t, { WEB_PROJECTS_PORTFOLIO_ENABLED: undefined }), target = await f.target();
  const r = await check(f, [target], 503); assert.equal(r.json().error.code, 'PROJECT_PORTFOLIO_DISABLED'); assert.equal((await f.send('GET', '/projects/4/view')).statusCode, 200);
});
test('portfolio flag is strict and requires roadmap', async () => {
  for (const env of [{ ...portfolioFlags, WEB_PROJECTS_PORTFOLIO_ENABLED: 'yes' }, { ...portfolioFlags, WEB_PROJECTS_ROADMAP_ENABLED: 'false' }]) await assert.rejects(createApp({ env: { MODE: 'demo', NODE_ENV: 'test', ...env }, staticRoot: false }), /WEB_PROJECTS_PORTFOLIO_ENABLED/);
});
test('same Issue in two Projects retains separate UUID mappings values and common UTC axes with cross-repo PR', async t => {
  const f = await fixture(t), a = await f.target(), b = await f.target(10, 9), c = await f.target(20, 8);
  await f.set(10, 4, 21, { [a.source.startFieldId]: '2028-02-28', [a.source.endFieldId]: '2028-03-01' });
  await f.set(10, 9, 21, { [b.source.startFieldId]: '2028-03-01', [b.source.endFieldId]: '2028-03-03' });
  await f.set(20, 8, 124, { [c.source.startFieldId]: '2028-02-20', [c.source.endFieldId]: '2028-03-05' });
  f.repo.permissions.push = false; f.otherRepo.permissions.push = false;
  const r = await check(f, [b, c, a]), v = r.json(); assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.deepEqual(v.coverage, { projects: 3, totalCards: 14, matchedCards: 14 }); assert.equal(v.complete, true); assert.equal(v.nonAtomic, true);
  assert.deepEqual(v.groups.map((g: any) => [g.repository.id, g.projectId]), [[10, 9], [20, 8], [10, 4]]);
  assert.deepEqual(v.groups.map((g: any) => g.roadmap.timeline.bars[0].startDate), ['2028-03-01', '2028-02-20', '2028-02-28']);
  assert.ok(v.groups.every((g: any) => JSON.stringify(g.roadmap.timeline.buckets) === JSON.stringify(v.groups[0].roadmap.timeline.buckets)));
  assert.equal(v.groups[1].roadmap.view.cards.find((c: any) => c.id === 124).kind, 'pull'); assert.equal(v.groups[0].roadmap.view.cards.find((c: any) => c.id === 25).columnId, null);
  assert.equal(f.writes().length, 0); assert.doesNotMatch(r.body, /PRIVATE-|fixture-editing-token/);
});
test('manual and recurring sources share an axis but not same-name identities', async t => {
  const f = await fixture(t), date = await f.target(), it = await f.field(10, 9, 'iteration', 'Start', { iterations: [{ name: 'Sprint', startDate: '2028-02-28', endDate: '2028-03-02' }] }), rec = await f.field(20, 8, 'recurring_iteration', 'Start', { recurrence: { startDate: '2028-02-27', durationDays: 3, gapDays: 0 } });
  await f.set(10, 9, 21, { [it.id]: it.iterations[0].id }); await f.set(20, 8, 124, { [rec.id]: 0 });
  const v = (await check(f, [date, { repositoryId: 10, projectId: 9, source: { iterationFieldId: it.id } }, { repositoryId: 20, projectId: 8, source: { iterationFieldId: rec.id } }])).json();
  assert.equal(v.groups[1].roadmap.timeline.bars[0].iteration.id, it.iterations[0].id); assert.equal(v.groups[2].roadmap.timeline.bars[0].iteration.index, 0);
  await check(f, [{ ...date, source: { iterationFieldId: it.id } }], 404);
});
test('query filters native custom mixed and unassigned only after complete validation', async t => {
  const f = await fixture(t), a = await f.target(), b = await f.target(20, 8); await f.set(10, 4, 25, { [a.source.startFieldId]: '2028-02-28', [a.source.endFieldId]: '2028-03-01' });
  const query = { placement: 'unassigned', customWhere: JSON.stringify({ fieldId: a.source.startFieldId, op: 'eq', value: '2028-02-28' }), combinedWhere: JSON.stringify({ any: [{ field: 'kind', value: 'issue' }, { field: 'state', value: 'closed' }] }), customSort: a.source.startFieldId + ':desc' };
  const v = (await check(f, [{ ...a, query }, { ...b, query: { q: 'none' } }])).json(); assert.deepEqual(v.coverage, { projects: 2, totalCards: 8, matchedCards: 1 }); assert.deepEqual(v.groups[0].roadmap.timeline.bars.map((r: any) => r.cardId), [25]); assert.deepEqual(v.groups[1].roadmap.view.cards, []);
});
for (const mutation of ['empty', 'six', 'duplicate', 'repo-string', 'project-zero', 'unknown', 'target-window', 'query-window', 'query-scale', 'placed-only', 'query-number', 'query-array', 'source-both', 'source-extra', 'same-date', 'window', 'scale']) test('strict portfolio input rejects ' + mutation, async t => {
  const f = await fixture(t), a = await f.target(); const body: any = { ...window, targets: [a] };
  if (mutation === 'empty') body.targets = []; if (mutation === 'six') body.targets = Array.from({ length: 6 }, (_, i) => ({ ...a, projectId: i + 1 })); if (mutation === 'duplicate') body.targets.push(a);
  if (mutation === 'repo-string') body.targets[0].repositoryId = '10'; if (mutation === 'project-zero') body.targets[0].projectId = 0;
  if (mutation === 'unknown') body.extra = 1; if (mutation === 'target-window') body.targets[0].windowStart = window.windowStart;
  if (mutation === 'query-window') body.targets[0].query = { windowStart: window.windowStart }; if (mutation === 'query-scale') body.targets[0].query = { scale: 'day' };
  if (mutation === 'placed-only') body.targets[0].query = { includeUnassigned: 'false' }; if (mutation === 'query-number') body.targets[0].query = { columnId: 5 }; if (mutation === 'query-array') body.targets[0].query = [];
  if (mutation === 'source-both') body.targets[0].source.iterationFieldId = a.source.startFieldId; if (mutation === 'source-extra') body.targets[0].source.extra = 'x'; if (mutation === 'same-date') body.targets[0].source.endFieldId = a.source.startFieldId;
  if (mutation === 'window') body.windowEnd = '2030-01-01'; if (mutation === 'scale') body.scale = 'quarter';
  const r = await f.preview(body); assert.equal(r.statusCode, 400, r.body);
});
test('HTTP preview requires session Origin CSRF no query and enforces body limit', async t => {
  const f = await fixture(t), a = await f.target(), body = { ...window, targets: [a] };
  assert.equal((await f.preview(body, {} as any)).statusCode, 403);
  const anonymous = await f.app.inject('/api/portal/v1/me');
  assert.equal((await f.preview(body, { ...f.headers, cookie: String(anonymous.headers['set-cookie']).split(';')[0], 'x-csrf-token': anonymous.json().csrfToken })).statusCode, 401);
  assert.equal((await f.preview(body, { ...f.headers, origin: 'http://evil.invalid' })).statusCode, 403);
  assert.equal((await f.preview(body, { ...f.headers, 'x-csrf-token': 'bad' })).statusCode, 403); assert.equal((await f.request('POST', portfolioRoute + '?q=x', body)).statusCode, 400);
  assert.equal((await f.preview({ ...body, padding: 'x'.repeat(32768) })).statusCode, 413); assert.equal((await f.request('GET', portfolioRoute)).statusCode, 404);
});
for (const change of ['revoke', 'project', 'issue', 'pull', 'wrong-project']) test('all targets preauthorized before first card read: ' + change, async t => {
  const f = await fixture(t), a = await f.target(), b = await f.target(20, 8); f.calls.splice(0);
  if (change === 'revoke') f.portfolio.denied.add(20); if (change === 'project') f.otherRepo.has_projects = false; if (change === 'issue') f.otherRepo.has_issues = false; if (change === 'pull') f.otherRepo.has_pull_requests = false; if (change === 'wrong-project') f.otherProject.repo_id = 10;
  await check(f, [a, b], change === 'revoke' ? 404 : 422);
  assert.ok(!f.calls.some(c => /\/columns|\/issues/.test(c.path)), JSON.stringify(f.calls));
});
for (const change of ['schema', 'value', 'title', 'member', 'repo', 'issue', 'pull', 'revoke', 'actor', 'logout']) test('later target cannot hide earlier target change: ' + change, async t => {
  const f = await fixture(t), a = await f.target(), b = await f.target(20, 8); let changed = false;
  f.portfolio.before = async p => { if (!changed && p === '/api/v1/repos/owner/other/issues') { changed = true;
    if (change === 'schema') await f.field(10, 4, 'text', 'New field'); if (change === 'value') await f.set(10, 4, 25, { [a.source.startFieldId]: '2028-02-28' });
    if (change === 'title') f.membership.rows.find(r => r.id === 25)!.title = 'Changed'; if (change === 'member') f.membership.rows.find(r => r.id === 25)!.projects = [];
    if (change === 'repo') f.repo.name = 'renamed'; if (change === 'issue') f.repo.has_issues = false; if (change === 'pull') f.repo.has_pull_requests = false;
    if (change === 'revoke') f.portfolio.denied.add(10); if (change === 'actor') f.state.actor = 3; if (change === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
  } };
  const r = await check(f, [{ ...a, query: { q: 'zero-match' } }, b], change === 'revoke' ? 404 : change === 'actor' || change === 'logout' ? 401 : change === 'issue' || change === 'pull' ? 422 : 409);
  assert.ok(changed); if (['schema', 'value', 'title', 'member'].includes(change)) assert.equal(r.json().error.code, 'PROJECT_PORTFOLIO_CHANGED'); assert.doesNotMatch(r.body, /"groups"|"cards"/);
});
test('unmatched invalid dates in any group reject the whole portfolio', async t => {
  const f = await fixture(t), a = await f.target(), b = await f.target(20, 8); await f.set(20, 8, 121, { [b.source.startFieldId]: '2028-03-03', [b.source.endFieldId]: '2028-03-01' });
  const r = await check(f, [a, { ...b, query: { q: 'none' } }], 409); assert.equal(r.json().error.code, 'PROJECT_ROADMAP_DATES_INVALID');
});
for (const phase of ['second-round', 'final-project', 'final-authority']) test('synchronous all-target SQL proof catches earlier revision changed during ' + phase, async t => {
  const f = await fixture(t), a = await f.target(), b = await f.target(20, 8); f.calls.splice(0); await check(f, [a, b]);
  const projectPath = '/api/v1/repos/owner/other/projects/8', repoPath = '/api/v1/repositories/20';
  const path = phase === 'final-authority' ? repoPath : projectPath, total = f.calls.filter(c => c.path === path).length; let count = 0, changed = false;
  f.portfolio.before = async p => { if (p === path && ++count === (phase === 'second-round' ? total - 1 : total)) { changed = true; await f.field(10, 4, 'text', 'Late revision'); } };
  const r = await check(f, [a, b], 409); assert.ok(changed); assert.equal(r.json().error.code, 'PROJECT_FIELDS_CHANGED'); assert.doesNotMatch(r.body, /"groups"/);
});
for (const change of ['revoke', 'issue', 'project-title']) test('final all-target authority recheck rejects ' + change, async t => {
  const f = await fixture(t), a = await f.target(), b = await f.target(20, 8); f.calls.splice(0); await check(f, [a, b]);
  const p = '/api/v1/repos/owner/other/projects/8', total = f.calls.filter(c => c.path === p).length; let count = 0, changed = false;
  f.portfolio.before = async path => { if (path === p && ++count === total - 1) { changed = true; if (change === 'revoke') f.portfolio.denied.add(10); if (change === 'issue') f.repo.has_issues = false; if (change === 'project-title') f.data.project.title = 'Final title'; } };
  await check(f, [a, b], change === 'revoke' ? 404 : change === 'issue' ? 422 : 409); assert.ok(changed);
});
test('combined limit counts Project memberships rather than deduplicating shared Issues and cannot be filtered away', async t => {
  const f = await fixture(t), a = await f.target(), b = await f.target(10, 9), rows = Array.from({ length: 50 }, (_, i) => ({ ...viewCard(100 + i), projects: [{ id: 4, type: 'repository', repo_id: 10 }, { id: 9, type: 'repository', repo_id: 10 }] }));
  f.membership.rows.splice(0, f.membership.rows.length, ...rows); f.data.cards.set(5, rows); f.data.cards.set(6, []);
  const v = (await check(f, [a, b])).json(); assert.equal(v.coverage.totalCards, 100); assert.equal(v.coverage.matchedCards, 100);
  f.membership.rows.push({ ...viewCard(200), projects: [{ id: 4, type: 'repository', repo_id: 10 }] });
  const r = await check(f, [{ ...a, query: { q: 'none' } }, { ...b, query: { q: 'none' } }], 413); assert.equal(r.json().error.code, 'PROJECT_PORTFOLIO_LIMIT');
});
test('combined unfiltered byte budget rejects even when each full roadmap fits and every filter has zero matches', async t => {
  const f = await fixture(t), a = await f.target(), b = await f.target(10, 9), rows = Array.from({ length: 50 }, (_, i) => ({ ...viewCard(100 + i, [7, 8]), title: 't'.repeat(1024), labels: [{ id: 7, name: 'L'.repeat(1024), color: 'abcdef' }, { id: 8, name: 'M'.repeat(1024), color: '123456' }], projects: [{ id: 4, type: 'repository', repo_id: 10 }, { id: 9, type: 'repository', repo_id: 10 }] }));
  f.membership.rows.splice(0, f.membership.rows.length, ...rows); f.data.cards.set(5, rows); f.data.cards.set(6, []);
  for (const target of [a, b]) { const q = new URLSearchParams({ ...window, ...target.source }); const r = await f.send('GET', `/projects/${target.projectId}/roadmap?` + q); assert.equal(r.statusCode, 200, r.body.slice(0, 100)); }
  const r = await check(f, [{ ...a, query: { q: 'none' } }, { ...b, query: { q: 'none' } }], 413); assert.equal(r.json().error.code, 'PROJECT_PORTFOLIO_LIMIT');
});
test('portfolio restart preserves stored schema and values and flag off does not change SQL', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'portfolio-')), env = { PROJECT_FIELDS_DB_PATH: path.join(folder, 'fields.sqlite') };
  const f = await fixture(t, env), a = await f.target(), b = await f.target(10, 9); await f.set(10, 9, 21, { [b.source.startFieldId]: '2028-02-28', [b.source.endFieldId]: '2028-03-01' });
  const before = (await check(f, [a, b])).json(); const schema = await f.schema(10, 9); await f.app.close();
  const g = await fixture(t, env); assert.deepEqual((await check(g, [a, b])).json(), before); assert.deepEqual(await g.schema(10, 9), schema); await g.app.close();
  const h = await fixture(t, { ...env, WEB_PROJECTS_PORTFOLIO_ENABLED: 'false' }); await check(h, [a, b], 503); assert.deepEqual(await h.schema(10, 9), schema); await h.app.close(); rmSync(folder, { recursive: true, force: true });
});
for (const [type, flag, extra] of [['multi_select', 'WEB_PROJECTS_MULTI_SELECT_ENABLED', { options: ['One'] }], ['iteration', 'WEB_PROJECTS_ITERATIONS_ENABLED', { iterations: [{ name: 'Sprint', startDate: '2028-02-28', endDate: '2028-03-01' }] }], ['recurring_iteration', 'WEB_PROJECTS_RECURRING_ENABLED', { recurrence: { startDate: '2028-02-28', durationDays: 2, gapDays: 0 } }], ['formula', 'WEB_PROJECTS_FORMULAS_ENABLED', { formula: 1 }]] as const) test('portfolio cannot bypass disabled active ' + type + ' gate with zero matches', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'portfolio-gate-')), env = { PROJECT_FIELDS_DB_PATH: path.join(folder, 'fields.sqlite'), WEB_PROJECTS_FORMULAS_ENABLED: 'true', WEB_PROJECTS_MULTI_SELECT_ENABLED: 'true' }, f = await fixture(t, env), a = await f.target();
  await f.field(10, 4, type, 'Guard', extra); await f.app.close(); const g = await fixture(t, { ...env, [flag]: 'false' }); await check(g, [{ ...a, query: { q: 'none' } }], 503); await g.app.close(); rmSync(folder, { recursive: true, force: true });
});
test('portfolio retains required missing counters before zero-match selection and disabled required refuses downgrade', async t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'portfolio-required-')), env = { PROJECT_FIELDS_DB_PATH: path.join(folder, 'fields.sqlite'), WEB_PROJECTS_REQUIRED_ENABLED: 'true' }, f = await fixture(t, env), a = await f.target(), required = await f.field(10, 4, 'number', 'Required');
  for (const n of [21, 22, 23, 24, 25, 26]) await f.set(10, 4, n, { [required.id]: 0 }); const s = await f.schema();
  const rule = await f.send('POST', '/projects/4/custom-fields/' + required.id + '/required', { revision: s.revision, required: true }); assert.equal(rule.statusCode, 200, rule.body);
  const row = f.membership.rows.find(r => r.id === 27)!; row.projects = [{ id: 4, type: 'repository', repo_id: 10 }];
  const v = (await check(f, [{ ...a, query: { q: 'none' } }])).json(); assert.deepEqual(v.groups[0].roadmap.view.requiredValidation, { scope: 'project-members', missingCards: 1, missingValues: 1 }); await f.app.close();
  const g = await fixture(t, { ...env, WEB_PROJECTS_REQUIRED_ENABLED: 'false' }); const r = await check(g, [{ ...a, query: { q: 'none' } }], 503); assert.equal(r.json().error.code, 'PROJECT_REQUIRED_DISABLED'); await g.app.close(); rmSync(folder, { recursive: true, force: true });
});
test('five explicit same-repo and cross-repo targets are accepted including empty Projects', async t => {
  const f = await fixture(t), targets = [await f.target(), await f.target(10, 9), await f.target(20, 8)];
  f.portfolio.before = async p => { const m = p.match(/^\/api\/v1\/repos\/owner\/target\/projects\/(11|12)(\/columns)?$/); if (m) return Response.json(m[2] ? [] : { ...f.data.project, id: Number(m[1]) }); };
  targets.push(await f.target(10, 11), await f.target(10, 12)); const v = (await check(f, targets)).json(); assert.equal(v.groups.length, 5); assert.equal(v.coverage.totalCards, 14); assert.deepEqual(v.groups[4].roadmap.view.cards, []);
});
