import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectResourceSchedulingInput } from '../shared/project-resource-scheduling';
import { recursivePlanningFixture, recursiveWindow } from './project-recursive-planning.test-fixture';
import { viewCard } from './project-view.test-fixture';

const route = '/api/portal/v1/projects/planning/resource-preview';
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = {}) {
  const f = await recursivePlanningFixture(t, { WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED: 'true', ...env });
  const scheduling: ProjectResourceSchedulingInput = {
    horizonStart: '2028-03-01', horizonEnd: '2028-04-01',
    calendars: [{ id: 'week', workingWeekdays: [1, 2, 3, 4, 5], exceptions: [] }],
    resources: [{ id: 'r', calendarId: 'week', capacity: 1 }],
    tasks: [...f.rows().values()].filter(r => r.projects?.length).map(r => ({ key: r.repository.id + ':' + r.id, calendarId: 'week', workDays: 2, demands: [{ resourceId: 'r', units: 1 }] })),
  };
  const body = (targets = f.targets) => ({ planning: { ...recursiveWindow, targets }, scheduling });
  const preview = async (status = 200, targets = f.targets) => { const r = await f.request('POST', route, body(targets)); assert.equal(r.statusCode, status, r.body.slice(0, 700)); return r; };
  return { ...f, scheduling, body, preview };
}

test('resource preview consumes complete native recursive Issue/PR graph and explicit shared capacities', async t => {
  const f = await fixture(t), v = (await f.preview()).json();
  assert.equal(v.schedule.status, 'ready'); assert.equal(v.schedule.optimal, false); assert.equal(v.planning.graph.scope, 'selected-project-members-and-recursive-relations');
  assert.equal(v.schedule.tasks.length, v.planning.graph.nodes.length); assert.ok(v.planning.graph.nodes.some((n: any) => n.kind === 'pull'));
  const tasks = new Map<string, any>(v.schedule.tasks.map((n: any) => [n.key, n])); const used = new Set<string>();
  for (const n of v.schedule.tasks) for (const date of n.workDates) { assert.ok(!used.has(date)); used.add(date); }
  for (const e of v.planning.graph.edges) assert.ok(tasks.get(e.from).finishDate <= tasks.get(e.to).startDate);
  assert.equal(v.complete, true); assert.equal(v.nonAtomic, true); assert.equal(v.planning.complete, true);
  assert.equal(v.planning.portfolio.groups.length, 2); assert.doesNotMatch(JSON.stringify(v), /accessToken|oauthScopes/);
});
test('display zero matches cannot remove resource usage or shrink dependency graph', async t => {
  const f = await fixture(t), before = (await f.preview()).json();
  const next = (await f.preview(200, f.targets.map(x => ({ ...x, query: { q: 'no-display-match' } })))).json();
  assert.deepEqual(next.schedule, before.schedule); assert.ok(next.planning.portfolio.groups.every((g: any) => !g.roadmap.view.cards.length));
});
test('duplicate Project plans still reserve once and conflicts never silently pick the first plan', async t => {
  const f = await fixture(t), target = await f.target(10, 9);
  for (const row of f.membership.rows.filter(r => r.projects?.length)) await f.set(10, 9, row.number, { [target.source.startFieldId]: '2028-03-01', [target.source.endFieldId]: '2028-03-03' });
  const before = (await f.preview()).json().schedule; assert.deepEqual((await f.preview(200, [...f.targets, target])).json().schedule, before);
  await f.set(10, 9, 21, { [target.source.endFieldId]: '2028-03-04' });
  const v = (await f.preview(200, [...f.targets, target])).json(); assert.equal(v.schedule.status, 'unavailable'); assert.equal(v.schedule.reasons[0].code, 'conflicting_schedule');
});
test('configuration is transient and preview performs no native or field writes', async t => {
  const f = await fixture(t), schema = await f.schema(), start = f.calls.length;
  await f.preview(); const first = (await f.preview()).json().schedule;
  f.scheduling.resources[0].capacity = 20; const second = (await f.preview()).json().schedule;
  assert.notDeepEqual(first, second); assert.ok(f.calls.slice(start).every(c => c.method === 'GET')); assert.deepEqual(await f.schema(), schema);
});
for (const phase of [2, 3]) for (const change of ['edge', 'state', 'member', 'sql', 'actor', 'logout', 'revoke', 'issue', 'pull', 'project'] as const) test(`resource preview observation ${phase} rejects actual ${change} drift without partial schedule`, async t => {
  const f = await fixture(t); let reads = 0;
  f.recursive.before = async p => { if (p.endsWith('/other/issues/124/dependencies/reliable') && ++reads === phase) {
    if (change === 'edge') f.recursive.edges.pop(); if (change === 'state') f.membership.rows[0].state = 'open'; if (change === 'member') f.membership.rows[0].projects = [];
    if (change === 'sql') await f.set(10, 4, 21, { [f.targets[0].source.startFieldId]: '2028-03-02' });
    if (change === 'actor') f.state.actor = 3; if (change === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
    if (change === 'revoke') f.portfolio.denied.add(10); if (change === 'issue') f.repo.has_issues = false; if (change === 'pull') f.otherRepo.has_pull_requests = false; if (change === 'project') f.data.project.title = 'Changed project';
  } };
  const r = await f.request('POST', route, f.body()); assert.notEqual(r.statusCode, 200, r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.ok(reads >= phase);
});
test('strict bytes nested duplicates UTF8 unknown keys credentials and body budget are rejected', async t => {
  const f = await fixture(t), body = JSON.stringify(f.body());
  for (const [payload, status] of [
    [body.replace('"workDays":2', '"workDays":2,"workDays":1'), 400],
    [Buffer.from([0x7b, 0xc3, 0x28, 0x7d]), 400], [JSON.stringify({ ...f.body(), edges: [] }), 400],
    [JSON.stringify({ ...f.body(), token: 'not-a-secret' }), 400], [JSON.stringify({ padding: 'x'.repeat(33 * 1024) }), 413],
  ] as const) { const r = await f.app.inject({ method: 'POST', url: route, payload, headers: { ...f.headers, 'content-type': 'application/json' } }); assert.equal(r.statusCode, status, r.body); }
  assert.equal(f.recursive.nativeReads.length, 0);
});
test('query HEAD CSRF Origin and current-session gates precede native graph reads', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('POST', route + '?extra=1', f.body())).statusCode, 400);
  assert.equal((await f.request('HEAD', route)).statusCode, 404);
  assert.equal((await f.request('POST', route, f.body(), { ...f.headers, origin: 'https://evil.invalid' })).statusCode, 403);
  assert.equal((await f.request('POST', route, f.body(), { ...f.headers, 'x-csrf-token': 'bad' })).statusCode, 403);
  await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.request('POST', route, f.body())).statusCode, 403);
  assert.equal(f.recursive.nativeReads.length, 0);
});
test('independent resource switch defaults off and legacy recursive route remains unchanged', async t => {
  const f = await fixture(t, { WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED: undefined }); await f.preview(503); assert.equal(f.recursive.nativeReads.length, 0);
  const old = await f.request('POST', '/api/portal/v1/projects/planning/recursive-preview', f.body().planning); assert.equal(old.statusCode, 200, old.body); assert.ok(!('schedule' in old.json()));
});
test('missing task and invalid working calendar cannot generate a plausible partial schedule', async t => {
  const f = await fixture(t); f.scheduling.tasks.pop(); const r = await f.preview(422); assert.deepEqual(Object.keys(r.json()), ['error']);
});
test('infeasible fixed start is an explicit unavailable heuristic result without suggestions', async t => {
  const f = await fixture(t); f.scheduling.tasks[0].startOn = '2028-03-04'; const v = (await f.preview()).json(); assert.equal(v.schedule.status, 'unavailable'); assert.equal(v.schedule.reasons[0].code, 'priority_search_exhausted'); assert.ok(!('tasks' in v.schedule));
});
test('boundary remains visible and unavailable rather than dropping unplanned recursive work', async t => {
  const f = await fixture(t), row = f.membership.rows.find(r => r.id === 27)!; row.projects = [];
  f.recursive.edges.push(['10:24', '10:27']); f.scheduling.tasks.push({ key: '10:27', calendarId: 'week', workDays: 1, demands: [] });
  const v = (await f.preview()).json(); assert.ok(v.planning.graph.boundaryNodes); assert.equal(v.schedule.status, 'unavailable'); assert.equal(v.schedule.reasons[0].code, 'boundary');
});
test('a removed recursive boundary rejects its now-stale task config rather than ignoring unknown tasks', async t => {
  const f = await fixture(t); f.recursive.edges.push(['10:24', '10:27']); f.scheduling.tasks.push({ key: '10:27', calendarId: 'week', workDays: 1, demands: [] });
  assert.equal((await f.preview()).json().schedule.status, 'unavailable'); f.recursive.edges.pop(); await f.preview(422);
  f.scheduling.tasks.pop(); assert.equal((await f.preview()).json().schedule.status, 'ready');
});
test('full unscreened planning plus schedule share the 256KiB response budget', async t => {
  const f = await fixture(t);
  for (let id = 200; id < 260; id++) {
    f.membership.rows.push({ ...viewCard(id), projects: [{ id: 4, type: 'repository', repo_id: 10 }] });
    await f.set(10, 4, id, { [f.targets[0].source.startFieldId]: '2028-03-01', [f.targets[0].source.endFieldId]: '2028-03-03' });
    f.scheduling.tasks.push({ key: '10:' + id, calendarId: 'week', workDays: 1, demands: [{ resourceId: 'r', units: 1 }] });
  }
  for (const r of [...f.membership.rows, ...f.otherRows]) r.title = 'x'.repeat(1024);
  f.scheduling.resources[0].capacity = 100; for (const task of f.scheduling.tasks) task.workDays = Math.floor(10000 / f.scheduling.tasks.length); f.scheduling.horizonEnd = '2035-01-01';
  const targets = f.targets.map(t => ({ ...t, query: { q: 'never-match' } }));
  const old = await f.request('POST', '/api/portal/v1/projects/planning/recursive-preview', f.body(targets).planning); assert.equal(old.statusCode, 200, old.body.slice(0, 500));
  const r = await f.preview(413, targets); assert.deepEqual(Object.keys(r.json()), ['error']); assert.equal(r.json().error.code, 'PROJECT_SCHEDULING_LIMIT');
});

test('resource preview remains available to current ordinary readers and archived repository reads', async t => {
  const f = await fixture(t); f.repo.permissions.push = false; f.otherRepo.permissions.push = false; f.repo.archived = true; f.otherRepo.archived = true;
  const r = await f.preview(); assert.equal(r.headers['cache-control'], 'no-store, private');
});
for (const env of [{ WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED: 'yes' }, { WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED: 'false' }]) test('resource configuration fails closed at startup for ' + JSON.stringify(env), async t => {
  await assert.rejects(fixture(t, env), /WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED/);
});
for (const change of ['edge', 'member', 'sql'] as const) test('resource final Project await cannot conceal earlier ' + change + ' changes', async t => {
  const f = await fixture(t), path = '/api/v1/repos/owner/other/projects/8', before = f.calls.filter(c => c.path === path).length;
  await f.preview(); const count = f.calls.filter(c => c.path === path).length - before; let visits = 0;
  f.recursive.before = async p => { if (p === path && ++visits === count) {
    if (change === 'edge') f.recursive.edges.pop();
    if (change === 'member') f.membership.rows.find(r => r.id === 27)!.projects = [{ id: 4, type: 'repository', repo_id: 10 }];
    if (change === 'sql') await f.set(10, 4, 21, { [f.targets[0].source.startFieldId]: '2028-03-02' });
  } };
  const r = await f.preview(409); assert.deepEqual(Object.keys(r.json()), ['error']); assert.ok(visits >= count);
});
