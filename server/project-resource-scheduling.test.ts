import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectPlanningNode, ProjectPlanningEdge } from '../shared/project-planning';
import type { ProjectResourceSchedulingInput, ProjectSchedulingTaskInput } from '../shared/project-resource-scheduling';
import { projectResourceScheduling } from './project-resource-scheduling';

const node = (key: string, startDate = '2028-03-03', endDate = '2028-03-04'): ProjectPlanningNode => ({ key, repositoryId: 10, issueId: Number(key.slice(1)) || 1, number: 1, title: key, state: 'open', kind: 'issue', occurrences: [{ projectId: 4, matched: true, schedule: { startDate, endDate } }] });
const task = (key: string, workDays = 2, patch: Partial<ProjectSchedulingTaskInput> = {}): ProjectSchedulingTaskInput => ({ key, calendarId: 'week', workDays, demands: [{ resourceId: 'r', units: 1 }], ...patch });
const input = (tasks: ProjectSchedulingTaskInput[]): ProjectResourceSchedulingInput => ({ horizonStart: '2028-03-01', horizonEnd: '2028-04-01', calendars: [{ id: 'week', workingWeekdays: [1, 2, 3, 4, 5], exceptions: [] }], resources: [{ id: 'r', calendarId: 'week', capacity: 1 }], tasks });
const run = (nodes: ProjectPlanningNode[], edges: ProjectPlanningEdge[], i: ProjectResourceSchedulingInput) => {
  const r = projectResourceScheduling(nodes, edges, i); assert.equal(r.status, 'ready');
  if (r.status !== 'ready') throw Error('Not ready'); return r;
};
const rejected = (nodes: ProjectPlanningNode[], i: ProjectResourceSchedulingInput, edges: ProjectPlanningEdge[] = []) => assert.throws(() => projectResourceScheduling(nodes, edges, i), (e: unknown) => !!e && typeof e === 'object' && 'code' in e && ['INVALID_PROJECT_SCHEDULING_INPUT', 'PROJECT_SCHEDULING_LIMIT', 'INVALID_PROJECT_PLANNING_GRAPH'].includes(String(e.code)));

test('empty network requires complete empty task configuration', () => { assert.deepEqual(projectResourceScheduling([], [], input([])), { status: 'empty' }); rejected([], input([task('n1')])); });
test('working-day effort crosses weekend and finish is exclusive next UTC day', () => {
  const r = run([node('n1')], [], input([task('n1')]));
  assert.deepEqual(r.tasks, [{ key: 'n1', startDate: '2028-03-03', finishDate: '2028-03-07', workDates: ['2028-03-03', '2028-03-06'] }]);
  assert.equal(r.algorithm, 'serial-key-order'); assert.equal(r.optimal, false);
});
test('FS dependency uses scheduled finish rather than original elapsed plan', () => {
  const r = run([node('n1'), node('n2')], [{ from: 'n1', to: 'n2' }], input([task('n1'), task('n2')]));
  assert.deepEqual(r.tasks[1].workDates, ['2028-03-07', '2028-03-08']); assert.equal(r.finishDate, '2028-03-09');
});
test('explicit effort is not guessed from old plan duration or closed state', () => {
  const n = node('n1', '2028-03-03', '2028-03-20'); n.state = 'closed';
  assert.deepEqual(run([n], [], input([task('n1', 1)])).tasks[0].workDates, ['2028-03-03']);
});
test('calendar holidays and explicit weekend make-up days override weekday pattern', () => {
  const i = input([task('n1', 3)]); i.calendars[0].exceptions = [{ date: '2028-03-03', working: false }, { date: '2028-03-04', working: true }];
  assert.deepEqual(run([node('n1')], [], i).tasks[0].workDates, ['2028-03-04', '2028-03-06', '2028-03-07']);
});
test('task and every demanded resource calendar intersect without inventing availability', () => {
  const i = input([task('n1')]); i.calendars.push({ id: 'other', workingWeekdays: [1, 3, 5], exceptions: [{ date: '2028-03-06', working: false }] }); i.resources[0].calendarId = 'other';
  assert.deepEqual(run([node('n1')], [], i).tasks[0].workDates, ['2028-03-03', '2028-03-08']);
});
test('shared resource serializes unrelated work, capacity two permits overlap', () => {
  const ns = [node('n1'), node('n2')], i = input(ns.map(n => task(n.key)));
  assert.equal(run(ns, [], i).tasks[1].startDate, '2028-03-07'); i.resources[0].capacity = 2;
  assert.equal(run(ns, [], i).tasks[1].startDate, '2028-03-03');
});
test('multi-unit demand respects remaining capacity, independent resources overlap', () => {
  const ns = [node('n1'), node('n2')], i = input([task('n1', 2, { demands: [{ resourceId: 'r', units: 2 }] }), task('n2')]); i.resources[0].capacity = 2;
  assert.equal(run(ns, [], i).tasks[1].startDate, '2028-03-07'); i.resources.push({ id: 's', calendarId: 'week', capacity: 1 }); i.tasks[1].demands[0].resourceId = 's';
  assert.equal(run(ns, [], i).tasks[1].startDate, '2028-03-03');
});
test('all resources are simultaneously reserved for every work date', () => {
  const ns = [node('n1'), node('n2')], i = input([task('n1', 1), task('n2', 2, { demands: [{ resourceId: 'r', units: 1 }, { resourceId: 's', units: 1 }] })]);
  i.resources.push({ id: 's', calendarId: 'week', capacity: 1 });
  assert.deepEqual(run(ns, [], i).tasks[1].workDates, ['2028-03-06', '2028-03-07']);
});
test('capacity conflicts cannot be skipped like holidays or preempt an activity', () => {
  const ns = [node('n1', '2028-03-06', '2028-03-07'), node('n2')], i = input([task('n1', 1, { startOn: '2028-03-06' }), task('n2', 2)]);
  assert.deepEqual(run(ns, [], i).tasks[1].workDates, ['2028-03-07', '2028-03-08']);
});
test('not-before and planned-start are both lower bounds, horizon never crops effort', () => {
  const i = input([task('n1', 2, { notBefore: '2028-03-08' })]); i.horizonStart = '2028-03-09';
  assert.equal(run([node('n1')], [], i).tasks[0].startDate, '2028-03-09');
});
test('fixed start and finish-by are exact constraints, equality deadline allowed', () => {
  const i = input([task('n1', 2, { startOn: '2028-03-06', finishBy: '2028-03-08' })]);
  assert.equal(run([node('n1')], [], i).tasks[0].finishDate, '2028-03-08');
});
for (const [name, patch] of [
  ['nonworking fixed start', { startOn: '2028-03-04' }], ['fixed start before release', { startOn: '2028-03-01' }],
  ['unmet deadline', { finishBy: '2028-03-06' }], ['outside horizon', { notBefore: '2028-04-01' }],
] as const) test(name + ' returns no partial or falsely certified infeasible result', () => {
  const r = projectResourceScheduling([node('n1')], [], input([task('n1', 2, patch)]));
  assert.deepEqual(r, { status: 'unavailable', reasons: [{ code: 'priority_search_exhausted', nodeKeys: ['n1'] }], cycles: [] });
});
test('fixed successor cannot violate a real dependency', () => {
  const r = projectResourceScheduling([node('n1'), node('n2')], [{ from: 'n1', to: 'n2' }], input([task('n1'), task('n2', 1, { startOn: '2028-03-06' })])); assert.equal(r.status, 'unavailable'); assert.ok(!('tasks' in r));
});
test('serial-key heuristic may fail where another ordering could succeed; no infeasibility claim', () => {
  const ns = [node('a'), node('b')], i = input([task('a'), task('b', 1, { startOn: '2028-03-03' })]);
  assert.equal(projectResourceScheduling(ns, [], i).status, 'unavailable');
  i.tasks[0].notBefore = '2028-03-06'; assert.equal(run(ns, [], i).status, 'ready');
});
test('multiple Project occurrences including unmatched work use one shared reservation', () => {
  const n = node('n1'); n.occurrences[0].matched = false; n.occurrences.push({ ...structuredClone(n.occurrences[0]), projectId: 7 });
  const ns = [n, node('n2')], r = run(ns, [], input(ns.map(n => task(n.key))));
  assert.equal(r.tasks.length, 2); assert.equal(r.tasks[1].startDate, '2028-03-07');
});
for (const kind of ['boundary', 'missing_schedule', 'conflicting_schedule', 'cycle'] as const) test(kind + ' remains unavailable, no invented closure or duration', () => {
  const n = node('n1'); let edges: ProjectPlanningEdge[] = [];
  if (kind === 'boundary') n.occurrences = [];
  if (kind === 'missing_schedule') n.occurrences[0].schedule = null;
  if (kind === 'conflicting_schedule') n.occurrences.push({ projectId: 8, matched: true, schedule: { startDate: '2028-03-03', endDate: '2028-03-05' } });
  if (kind === 'cycle') edges = [{ from: 'n1', to: 'n1' }];
  const r = projectResourceScheduling([n], edges, input([task('n1')])); assert.equal(r.status, 'unavailable');
  if (r.status !== 'unavailable') throw Error(); assert.equal(r.reasons[0].code, kind);
});
test('leap day, UTC and four-digit end boundary work without elapsed-CPM overflow', () => {
  const n = node('n1', '9999-12-29', '9999-12-31'), m = node('n2', '9999-12-29', '9999-12-31'), i = input([task('n1', 1), task('n2', 1)]);
  i.horizonStart = '9999-12-29'; i.horizonEnd = '9999-12-31'; i.calendars[0].workingWeekdays = [0, 1, 2, 3, 4, 5, 6];
  assert.equal(run([n, m], [{ from: 'n1', to: 'n2' }], i).finishDate, '9999-12-31');
  const j = input([task('n1', 1)]); assert.deepEqual(run([node('n1', '2028-02-29', '2028-03-01')], [], { ...j, horizonStart: '2028-02-29' }).tasks[0].workDates, ['2028-02-29']);
});
test('no resources is valid explicit calendar-only work, never default a missing resource', () => {
  const i = input([task('n1', 1, { demands: [] })]); i.resources = []; assert.equal(run([node('n1')], [], i).tasks.length, 1);
});
test('empty calendars exhaust finite search, not an infinite loop', () => {
  const i = input([task('n1')]); i.calendars[0].workingWeekdays = []; assert.equal(projectResourceScheduling([node('n1')], [], i).status, 'unavailable');
});
test('input order does not change key-priority results or mutate frozen caller objects', () => {
  const ns = [node('n2'), node('n1')], i = input([task('n2'), task('n1')]), copy = structuredClone({ ns, i });
  const expected = run(ns, [], i); assert.deepEqual(run([...ns].reverse(), [], { ...i, tasks: [...i.tasks].reverse() }), expected); assert.deepEqual({ ns, i }, copy);
});
for (const [name, mutate] of [
  ['missing task', (i: ProjectResourceSchedulingInput) => { i.tasks = []; }],
  ['unknown task', (i: ProjectResourceSchedulingInput) => { i.tasks[0].key = 'bad'; }],
  ['duplicate task', (i: ProjectResourceSchedulingInput) => { i.tasks.push(structuredClone(i.tasks[0])); }],
  ['missing calendar', (i: ProjectResourceSchedulingInput) => { i.tasks[0].calendarId = 'bad'; }],
  ['resource calendar reference', (i: ProjectResourceSchedulingInput) => { i.resources[0].calendarId = 'bad'; }],
  ['missing resource', (i: ProjectResourceSchedulingInput) => { i.tasks[0].demands[0].resourceId = 'bad'; }],
  ['duplicate resource demand', (i: ProjectResourceSchedulingInput) => { i.tasks[0].demands.push({ resourceId: 'r', units: 1 }); }],
  ['oversized demand', (i: ProjectResourceSchedulingInput) => { i.tasks[0].demands[0].units = 2; }],
  ['fractional effort', (i: ProjectResourceSchedulingInput) => { i.tasks[0].workDays = 1.5; }],
  ['zero effort', (i: ProjectResourceSchedulingInput) => { i.tasks[0].workDays = 0; }],
  ['infinite capacity', (i: ProjectResourceSchedulingInput) => { i.resources[0].capacity = Infinity; }],
  ['zero capacity', (i: ProjectResourceSchedulingInput) => { i.resources[0].capacity = 0; }],
  ['negative units', (i: ProjectResourceSchedulingInput) => { i.tasks[0].demands[0].units = -1; }],
  ['invalid weekday', (i: ProjectResourceSchedulingInput) => { i.calendars[0].workingWeekdays = [7]; }],
  ['duplicate weekday', (i: ProjectResourceSchedulingInput) => { i.calendars[0].workingWeekdays = [1, 1]; }],
  ['duplicate exception', (i: ProjectResourceSchedulingInput) => { i.calendars[0].exceptions = [{ date: '2028-03-04', working: false }, { date: '2028-03-04', working: true }]; }],
  ['nonboolean exception', (i: ProjectResourceSchedulingInput) => { i.calendars[0].exceptions = [{ date: '2028-03-04', working: 'false' as unknown as boolean }]; }],
  ['invalid real date', (i: ProjectResourceSchedulingInput) => { i.tasks[0].finishBy = '2028-02-30'; }],
  ['year zero', (i: ProjectResourceSchedulingInput) => { i.horizonStart = '0000-01-01'; }],
  ['date timestamp', (i: ProjectResourceSchedulingInput) => { i.horizonStart = '2028-03-01T00:00:00Z'; }],
  ['reversed horizon', (i: ProjectResourceSchedulingInput) => { i.horizonEnd = i.horizonStart; }],
  ['oversized horizon', (i: ProjectResourceSchedulingInput) => { i.horizonEnd = '2040-01-01'; }],
  ['duplicate calendar', (i: ProjectResourceSchedulingInput) => { i.calendars.push(structuredClone(i.calendars[0])); }],
  ['duplicate resource', (i: ProjectResourceSchedulingInput) => { i.resources.push(structuredClone(i.resources[0])); }],
  ['too many resources', (i: ProjectResourceSchedulingInput) => { i.resources = Array.from({ length: 101 }, (_, n) => ({ id: 'r' + n, calendarId: 'week', capacity: 1 })); }],
  ['too many calendars', (i: ProjectResourceSchedulingInput) => { i.calendars = Array.from({ length: 51 }, (_, n) => ({ id: 'c' + n, workingWeekdays: [], exceptions: [] })); }],
  ['unknown input property', (i: ProjectResourceSchedulingInput) => { Object.assign(i, { edges: [] }); }],
  ['unknown task property', (i: ProjectResourceSchedulingInput) => { Object.assign(i.tasks[0], { effort: 1 }); }],
  ['unknown calendar property', (i: ProjectResourceSchedulingInput) => { Object.assign(i.calendars[0], { timezone: 'local' }); }],
  ['unknown resource property', (i: ProjectResourceSchedulingInput) => { Object.assign(i.resources[0], { login: 'user' }); }],
  ['unknown demand property', (i: ProjectResourceSchedulingInput) => { Object.assign(i.tasks[0].demands[0], { preemptible: true }); }],
  ['unknown exception property', (i: ProjectResourceSchedulingInput) => { i.calendars[0].exceptions = [Object.assign({ date: '2028-03-04', working: false }, { hours: 2 })]; }],
  ['explicit undefined constraint', (i: ProjectResourceSchedulingInput) => { Object.assign(i.tasks[0], { startOn: undefined }); }],
  ['ambiguous calendar id', (i: ProjectResourceSchedulingInput) => { i.calendars[0].id = ' week '; }],
  ['oversized exception list', (i: ProjectResourceSchedulingInput) => { i.calendars[0].exceptions = Array.from({ length: 3661 }, () => ({ date: '2028-03-04', working: true })); }],
  ['too many demands', (i: ProjectResourceSchedulingInput) => { i.tasks[0].demands = Array.from({ length: 21 }, () => ({ resourceId: 'r', units: 1 })); }],
] as const) test('strict scheduling config rejects ' + name, () => { const i = input([task('n1')]); mutate(i); rejected([node('n1')], i); });
test('graph shape and edge limits remain enforced before allocation', () => {
  const n = node('n1'), i = input([task('n1')]); rejected([n, n], i); rejected([n], i, [{ from: 'n1', to: 'missing' }]);
  rejected([n], i, [{ from: 'n1', to: 'n1' }, { from: 'n1', to: 'n1' }]);
  rejected(Array.from({ length: 201 }, (_, k) => node('n' + k)), i);
  rejected([n], i, Array.from({ length: 1001 }, () => ({ from: 'n1', to: 'n1' })));
});

test('all declared node, calendar, resource, demand, effort and horizon limits can be used without truncation', () => {
  const ns = Array.from({ length: 200 }, (_, k) => node('n' + String(k).padStart(3, '0')));
  const i = input(ns.map(n => task(n.key, 50, { demands: Array.from({ length: 20 }, (_, k) => ({ resourceId: 'r' + k, units: 1 })) })));
  i.horizonEnd = new Date(Date.parse(i.horizonStart) + 3660 * 86400000).toISOString().slice(0, 10);
  i.calendars = Array.from({ length: 50 }, (_, k) => ({ id: k ? 'c' + k : 'week', workingWeekdays: [1, 2, 3, 4, 5], exceptions: [] }));
  // Distinct resource calendars may share the same weekday pattern.
  i.resources = Array.from({ length: 100 }, (_, k) => ({ id: 'r' + k, calendarId: i.calendars[k % 50].id, capacity: 200 }));
  const r = run(ns, [], i); assert.equal(r.tasks.length, 200); assert.equal(r.tasks.reduce((n, t) => n + t.workDates.length, 0), 10000);
  assert.equal(new Set(r.tasks.map(t => t.startDate)).size, 1);
});

test('minimum supported date is a UTC day, not JavaScript year-zero remapping', () => {
  const i = input([task('n1', 1)]); i.horizonStart = '0001-01-01'; i.horizonEnd = '0001-01-10';
  assert.deepEqual(run([node('n1', '0001-01-01', '0001-01-02')], [], i).tasks[0].workDates, ['0001-01-01']);
});

test('SCC members are preserved rather than incorrectly marking downstream blocked nodes as cyclic', () => {
  const ns = [node('n1'), node('n2'), node('n3')], edges = [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n1' }, { from: 'n2', to: 'n3' }];
  assert.deepEqual(projectResourceScheduling(ns, edges, input(ns.map(n => task(n.key)))), { status: 'unavailable', reasons: [{ code: 'cycle', nodeKeys: ['n1', 'n2'] }], cycles: [['n1', 'n2']] });
});

test('freeze all input recursively: successful scheduling does not sort or annotate caller facts', () => {
  function freeze(value: unknown) { if (value && typeof value === 'object') { for (const item of Object.values(value)) freeze(item); Object.freeze(value); } }
  const ns = [node('n2'), node('n1')], edges = [{ from: 'n1', to: 'n2' }], i = input(ns.map(n => task(n.key)));
  freeze(ns); freeze(edges); freeze(i); assert.equal(run(ns, edges, i).tasks.length, 2);
});
test('full work-day allocation budget is checked before search, including unschedulable work', () => {
  const ns = Array.from({ length: 3 }, (_, k) => node('n' + k)), i = input(ns.map(n => task(n.key, 3660))); rejected(ns, i);
});

test('seeded networks satisfy independently checked FS, calendars, capacities and exact effort', () => {
  let seed = 17; const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let trial = 0; trial < 30; trial++) {
    const ns = Array.from({ length: 12 }, (_, k) => node('n' + String(k).padStart(2, '0'))), edges: ProjectPlanningEdge[] = [];
    for (let a = 0; a < ns.length; a++) for (let b = a + 1; b < ns.length; b++) if (random() < .08) edges.push({ from: ns[a].key, to: ns[b].key });
    const i = input(ns.map(n => task(n.key, 1 + Math.floor(random() * 4), { demands: [{ resourceId: random() < .5 ? 'r' : 's', units: 1 }] })));
    i.horizonEnd = '2028-07-01'; i.resources[0].capacity = 2; i.resources.push({ id: 's', calendarId: 'week', capacity: 1 });
    const r = run(ns, edges, i), byKey = new Map(r.tasks.map(t => [t.key, t])), used = new Map<string, number>();
    for (const e of edges) assert.ok(byKey.get(e.from)!.finishDate <= byKey.get(e.to)!.startDate);
    for (const t of r.tasks) {
      const requested = i.tasks.find(v => v.key === t.key)!; assert.equal(t.workDates.length, requested.workDays);
      assert.ok(t.startDate >= '2028-03-03'); assert.ok(t.finishDate <= i.horizonEnd); assert.equal(t.startDate, t.workDates[0]);
      assert.equal(Date.parse(t.finishDate), Date.parse(t.workDates.at(-1)!) + 86400000);
      for (const [n, d] of t.workDates.entries()) {
        assert.ok([1, 2, 3, 4, 5].includes(new Date(d).getUTCDay()));
        if (n) { let next = Date.parse(t.workDates[n - 1]) + 86400000; while ([0, 6].includes(new Date(next).getUTCDay())) next += 86400000; assert.equal(Date.parse(d), next); }
        for (const demand of requested.demands) { const key = demand.resourceId + ':' + d, count = (used.get(key) ?? 0) + demand.units; used.set(key, count); assert.ok(count <= i.resources.find(v => v.id === demand.resourceId)!.capacity); }
      }
    }
  }
});
