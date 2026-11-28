import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectEventStore, type ProjectEventHistory } from './project-event-store';
import { parseProjectEventPage } from './project-event-contract';
import { eventResponse, eventSelection, projectEventPageFixture, issueEventFact, memberEventFact } from './project-event.test-fixture';
import { calculateProjectBurndown } from './project-burndown';
import type { ProjectBurndownMetric } from '../shared/project-burndown';
import { ProjectCustomFields } from './project-custom-fields';

const day = 86400000, start = Date.parse('2026-11-01'), now = start + 3.5 * day;
const stream = { id: 'a'.repeat(64), binding: 'b'.repeat(64), actor: 4, repository: 1 };
function fixture(build: (p: ReturnType<typeof projectEventPageFixture>) => void = () => {}): ProjectEventHistory {
  const p = projectEventPageFixture(); p.coverage_observed_unix = start / 1000 + 3600; p.events = []; build(p);
  const store = new ProjectEventStore(':memory:'); try { store.commit(stream, 0, parseProjectEventPage(eventResponse(p), eventSelection)); return store.history(stream, 1); } finally { store.close(); }
}
const rawEvent = (key: string, kind: string, before: unknown, after: unknown, at: number, project = 0, issue = 10) => ({ key: key.repeat(64), kind, project_id: project, issue_id: issue, before_data: JSON.stringify(before), after_data: JSON.stringify(after), observed_unix: at / 1000 });
const run = (h: ProjectEventHistory, metric: ProjectBurndownMetric = { type: 'count' }) => calculateProjectBurndown(h, 2, { from: '2026-11-01', to: '2026-11-04', metric }, undefined, now).chart;

test('burndown replays real close and reopen days, never counts current closed backwards', () => {
  const issue = issueEventFact(), closed = { ...issue, is_closed: true, closed_unix: (start + day) / 1000 };
  const h = fixture(p => p.events.push(rawEvent('d', 'issue.updated', issue, closed, start + day + 3600000), rawEvent('e', 'issue.updated', closed, issue, start + 2 * day + 3600000)));
  const chart = run(h); assert.deepEqual(chart.points.map(p => p.remaining), ['1', '0', '1', '1']); assert.deepEqual(chart.points.map(p => p.completed), ['0', '1', '0', '0']);
  assert.equal(chart.points[0].partialStart, true); assert.equal(chart.points[3].partialEnd, true); assert.ok(chart.points.slice(0, 3).every(p => !p.partialEnd));
});
test('scope removal and reattachment change totals at the actual observed days, not all historical scope', () => {
  const m = memberEventFact(); const h = fixture(p => p.events.push(rawEvent('d', 'membership.deleted', m, null, start + day + 3600000, 2), rawEvent('e', 'membership.created', null, { ...m, id: 8 }, start + 2 * day + 3600000, 2)));
  const chart = run(h); assert.deepEqual(chart.points.map(p => p.total), ['1', '0', '1', '1']); assert.deepEqual(chart.points.map(p => p.members), [1, 0, 1, 1]);
});
test('native estimates and totals preserve signed-int64 tokens beyond JS safe integer exactly', () => {
  const before = issueEventFact(), after = { ...before, time_estimate: 9007199254740993n.toString() };
  const h = fixture(p => {
    const e = rawEvent('d', 'issue.updated', before, after, start + day + 3600000); e.after_data = e.after_data.replace('"9007199254740993"', '9007199254740993'); p.events.push(e);
  });
  const chart = run(h, { type: 'native-estimate' }); assert.deepEqual(chart.points.map(p => p.remaining), ['60', '9007199254740993', '9007199254740993', '9007199254740993']);
});
test('membership copied issue status is not the authority and moving a member cannot reopen a closed Issue', () => {
  const i = issueEventFact(), closed = { ...i, is_closed: true, closed_unix: start / 1000 }, m = memberEventFact();
  const h = fixture(p => p.events.push(rawEvent('d', 'issue.updated', i, closed, start + day), rawEvent('e', 'membership.updated', { ...m, is_closed: true }, { ...m, sorting: 3, is_closed: true }, start + 2 * day, 2)));
  assert.deepEqual(run(h).points.map(p => p.remaining), ['1', '0', '0', '0']);
});

test('unmerged PR merged_unix is an auto-updated non-merge timestamp, not a missing merge or estimate transition', () => {
  const pull = { ...issueEventFact(), is_pull: true, pull_known: true, merged_unix: start / 1000 }, before = { ...pull, merged_unix: (start + day) / 1000 }, after = { ...before, time_estimate: 90 };
  const h = fixture(p => { p.baseline.find(b => b.kind === 'issue')!.data = JSON.stringify(pull); p.baseline.find(b => b.kind === 'membership')!.data = JSON.stringify({ ...memberEventFact(), is_pull: true }); p.events.push(rawEvent('d', 'issue.updated', before, after, start + day)); });
  assert.deepEqual(run(h, { type: 'native-estimate' }).points.map(p => p.remaining), ['60', '90', '90', '90']);
});

test('the unmerged timestamp exception never relaxes merged time, actual closed state or assignee before-proof', () => {
  const pull = { ...issueEventFact(), is_pull: true, pull_known: true, is_closed: true, has_merged: true, closed_unix: start / 1000, merged_unix: start / 1000 };
  for (const drift of [{ merged_unix: (start + day) / 1000 }, { is_closed: false }, { assignee_ids: [4] }]) {
    const h = fixture(p => { p.baseline.find(b => b.kind === 'issue')!.data = JSON.stringify(pull); p.baseline.find(b => b.kind === 'membership')!.data = JSON.stringify({ ...memberEventFact(), is_pull: true }); p.events.push(rawEvent('d', 'issue.updated', { ...pull, ...drift }, { ...pull, time_estimate: 90 }, start + day)); });
    assert.throws(() => run(h));
  }
});
test('missing earlier coverage and nonmonotone observation time refuse computation instead of sorting into a fictitious past', () => {
  const h = fixture(); assert.throws(() => calculateProjectBurndown(h, 2, { from: '2026-10-31', to: '2026-11-04', metric: { type: 'count' } }, undefined, now), /覆盖/);
  const bad = fixture(p => p.events.push(rawEvent('d', 'issue.updated', issueEventFact(), { ...issueEventFact(), time_estimate: 90 }, start + 2 * day), rawEvent('e', 'issue.updated', { ...issueEventFact(), time_estimate: 90 }, issueEventFact(), start + day)));
  assert.throws(() => run(bad), /时间/);
});

test('new Issue/PR membership, actual PR merge and closed-unmerged PR follow explicit closed semantics', () => {
  const i = { ...issueEventFact(), id: 11, index: 4, is_pull: true, pull_known: true }, member = { ...memberEventFact(), id: 8, issue_id: 11, issue_index: 4, is_pull: true };
  const closed = { ...i, is_closed: true, closed_unix: (start + 2 * day) / 1000 }, merged = { ...closed, has_merged: true, merged_unix: (start + 3 * day) / 1000 };
  const h = fixture(p => p.events.push(rawEvent('d', 'issue.created', null, i, start + day, 0, 11), rawEvent('e', 'membership.created', null, member, start + day, 2, 11), rawEvent('f', 'issue.updated', i, closed, start + 2 * day, 0, 11), rawEvent('1', 'issue.updated', closed, merged, start + 3 * day, 0, 11)));
  const chart = run(h); assert.deepEqual(chart.points.map(p => p.total), ['1', '2', '2', '2']); assert.deepEqual(chart.points.map(p => p.remaining), ['1', '2', '1', '1']); assert.equal(chart.completion, 'native-closed-including-closed-unmerged-pulls');
});

test('real Issue tombstone after membership removal cannot erase its earlier contribution or create a negative scope', () => {
  const h = fixture(p => p.events.push(rawEvent('d', 'membership.deleted', memberEventFact(), null, start + day, 2), rawEvent('e', 'issue.deleted', issueEventFact(), null, start + day)));
  assert.deepEqual(run(h).points.map(p => p.remaining), ['1', '0', '0', '0']);
});

for (const corruption of ['before', 'duplicate-member', 'missing-issue', 'ordinal', 'duplicate-key', 'future-time', 'negative-estimate'] as const) test('burndown refuses '+corruption+' without silently reducing the scope', () => {
  let h = fixture();
  if (corruption === 'before') h = fixture(p => p.events.push(rawEvent('d', 'issue.updated', { ...issueEventFact(), time_estimate: 99 }, issueEventFact(), start + day)));
  if (corruption === 'duplicate-member') h = fixture(p => p.events.push(rawEvent('d', 'membership.created', null, { ...memberEventFact(), id: 8 }, start + day, 2)));
  if (corruption === 'missing-issue') h = fixture(p => p.events.push(rawEvent('d', 'issue.deleted', issueEventFact(), null, start + day)));
  if (corruption === 'ordinal' || corruption === 'duplicate-key') { h = fixture(p => p.events.push(rawEvent('d', 'issue.updated', issueEventFact(), { ...issueEventFact(), time_estimate: 99 }, start + day))); if (corruption === 'ordinal') h.events[0].ordinal = 2; else h.events[0].event.key = h.baseline[0].key; }
  if (corruption === 'future-time') h = fixture(p => p.events.push(rawEvent('d', 'issue.updated', issueEventFact(), { ...issueEventFact(), time_estimate: 99 }, now + day)));
  if (corruption === 'negative-estimate') h = fixture(p => p.events.push(rawEvent('d', 'issue.updated', issueEventFact(), { ...issueEventFact(), time_estimate: -1 }, start + day)));
  assert.throws(() => run(h, { type: 'native-estimate' }));
});

function sqlFixture(t: import('node:test').TestContext) {
  let time = start + 7200000; t.mock.method(Date, 'now', () => time);
  const fields = new ProjectCustomFields(':memory:', 'native'), scope = { key: 'repo', projectId: 2 }, card = { id: 10, number: 3, kind: 'issue' as const };
  t.after(() => fields.close()); let state = fields.field(scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }); const id = state.fields[0].id;
  const change = (values: Record<string, unknown>) => { state = fields.values(scope, state.revision, card, values); };
  const plot = (h: ProjectEventHistory, metric: ProjectBurndownMetric = { type: 'field', fieldId: id }) => calculateProjectBurndown(h, 2, { from: '2026-11-01', to: '2026-11-04', metric }, fields.history(scope), now).chart;
  return { fields, scope, card, id, change, plot, get state() { return state; }, set state(s: typeof state) { state = s; }, at(ms: number) { time = ms; } };
}

test('SQL estimates follow actual historical values and native status independently at UTC day boundaries', t => {
  const f = sqlFixture(t); f.change({ [f.id]: 3 }); f.at(start + day + 3600000); f.change({ [f.id]: 8 }); f.at(start + 2 * day + 3600000); f.change({ [f.id]: 5 });
  const closed = { ...issueEventFact(), is_closed: true, closed_unix: (start + day) / 1000 }, h = fixture(p => p.events.push(rawEvent('d', 'issue.updated', issueEventFact(), closed, start + day + 3600000), rawEvent('e', 'issue.updated', closed, issueEventFact(), start + 2 * day + 3600000)));
  const chart = f.plot(h); assert.deepEqual(chart.points.map(p => p.total), ['3', '8', '5', '5']); assert.deepEqual(chart.points.map(p => p.remaining), ['3', '0', '5', '5']); assert.equal(chart.coverage.fields!.fromRevision, 0); assert.equal(chart.nonAtomic, true);
  assert.deepEqual(f.plot(h), chart);
});

test('formula history evaluates the definition and inputs that existed on each day, not today formula over old inputs', t => {
  const f = sqlFixture(t); f.state = f.fields.field(f.scope, undefined, 'create', { revision: f.state.revision, name: 'Computed', type: 'formula', formula: { op: 'multiply', left: { fieldId: f.id }, right: 2 } });
  const id = f.state.fields[1].id; f.change({ [f.id]: 3 }); f.at(start + day); f.state = f.fields.field(f.scope, id, 'update', { revision: f.state.revision, name: 'Computed', formula: { op: 'multiply', left: { fieldId: f.id }, right: 3 } }); f.at(start + 2 * day); f.change({ [f.id]: 5 });
  assert.deepEqual(f.plot(fixture(), { type: 'field', fieldId: id }).points.map(p => p.remaining), ['6', '9', '15', '15']);
});

test('decimal custom weights sum exactly without adding JS rounding or losing a tiny real value', t => {
  const f = sqlFixture(t); f.change({ [f.id]: 0.1 }); f.state = f.fields.values(f.scope, f.state.revision, { id: 11, number: 4, kind: 'issue' }, { [f.id]: 0.2 });
  const h = fixture(p => { const i = { ...issueEventFact(), id: 11, index: 4 }, m = { ...memberEventFact(), id: 8, issue_id: 11, issue_index: 4 }; p.baseline.push({ key: 'e'.repeat(64), kind: 'issue', entity_id: 11, project_id: 0, issue_id: 11, data: JSON.stringify(i) }, { key: 'f'.repeat(64), kind: 'membership', entity_id: 8, project_id: 2, issue_id: 11, data: JSON.stringify(m) }); });
  assert.equal(f.plot(h).points[0].remaining, '0.3'); f.at(start + day); f.change({ [f.id]: 5e-324 });
  const expected = '0.2' + '0'.repeat(322) + '5'; assert.equal(f.plot(h).points[1].remaining, expected);
});

for (const missing of ['unset', 'default-only', 'explicit-clear', 'negative', 'wrong-card', 'archived', 'clock-reversal', 'SQL-gap'] as const) test('SQL '+missing+' cannot be replaced with zero or a current default', t => {
  const f = sqlFixture(t);
  if (missing === 'default-only') f.state = f.fields.default(f.scope, f.id, f.state.revision, 5, () => {});
  if (missing !== 'unset' && missing !== 'default-only') { f.change({ [f.id]: 3 }); f.at(start + day); }
  if (missing === 'explicit-clear') f.change({ [f.id]: null });
  if (missing === 'negative') f.change({ [f.id]: -1 });
  if (missing === 'archived') f.state = f.fields.field(f.scope, f.id, 'archive', { revision: f.state.revision });
  if (missing === 'clock-reversal') { f.at(start + 3600000); f.change({ [f.id]: 4 }); }
  const h = f.fields.history(f.scope); if (missing === 'wrong-card') { h.baseline.state.cards[10] = { id: 10, number: 99, kind: 'pull', values: { [f.id]: 3 } }; } if (missing === 'SQL-gap') h.events.splice(1, 1);
  assert.throws(() => calculateProjectBurndown(fixture(), 2, { from: '2026-11-01', to: '2026-11-04', metric: { type: 'field', fieldId: f.id } }, h, now));
});

test('UTC range bounds, zero and empty project are explicit; no requirement to have a state-changing event to use an authentic baseline', () => {
  const h = fixture(p => { p.baseline = p.baseline.filter(b => b.kind === 'project'); }); assert.ok(run(h).points.every(p => p.total === '0'));
  for (const [from, to] of [['2026-11-02', '2026-11-01'], ['2026-11-01', '2026-11-05'], ['2025-01-01', '2026-11-04']]) assert.throws(() => calculateProjectBurndown(h, 2, { from, to, metric: { type: 'count' } }, undefined, now));
  const zero = fixture(p => { p.baseline.find(b => b.kind === 'issue')!.data = JSON.stringify({ ...issueEventFact(), time_estimate: 0 }); }); assert.equal(run(zero, { type: 'native-estimate' }).points[0].remaining, '0');
});
