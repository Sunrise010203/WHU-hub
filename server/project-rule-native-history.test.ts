import test from 'node:test';
import assert from 'node:assert/strict';
import { ruleHistory, ruleEvent, issueEventFact } from './project-field-rule-events.test-fixture';
import { observeProjectRuleEvent } from './project-field-rule-events';
import { proveProjectRuleAssignmentHistory } from './project-rule-native-history';

const intent = { expected_revision: 'a'.repeat(64), member_id: 7, target_id: 10, assignee_id: 8, assignee_login: 'target', number: 3, kind: 'issue' as const }, proof = { applied: true, assigneeIds: [8], nativeRevision: 'b'.repeat(64) };
function fixture(pull = false, merged = false) {
  const open = { ...issueEventFact(), is_pull: pull, pull_known: pull }, closed = { ...open, is_closed: true, closed_unix: 101, has_merged: merged, merged_unix: merged ? 101 : 0 }, assigned = { ...closed, assignee_ids: [8] }, close = ruleEvent('issue.updated', open, closed), assign = ruleEvent('issue.updated', closed, assigned, 102);
  const before = ruleHistory([close], true, open), after = ruleHistory([close, assign], true, open), current = observeProjectRuleEvent(before, 2, 1).current.issues[0], selected = { ...intent, kind: pull ? 'pull' as const : 'issue' as const };
  return { before, after, current, selected, close, assign, open, closed, assigned };
}

test('exact one-event Issue assignment append and preserved non-assignee facts is provable', () => { const f = fixture(); proveProjectRuleAssignmentHistory(f.before, f.after, f.current, f.selected, proof); });
test('nonmerged PR ignores only native nonmerge-time conversion; merged PR timestamps remain exact', () => {
  const f = fixture(true), b = f.after.events[1].event.before as any, a = f.after.events[1].event.after as any; b.merged_unix = 102; a.merged_unix = 103; proveProjectRuleAssignmentHistory(f.before, f.after, f.current, f.selected, proof);
  const m = fixture(true, true); proveProjectRuleAssignmentHistory(m.before, m.after, m.current, m.selected, proof); (m.after.events[1].event.after as any).merged_unix = 103; assert.throws(() => proveProjectRuleAssignmentHistory(m.before, m.after, m.current, m.selected, proof));
});
test('unchanged manual full assignee set is provable only with identical head and no append', () => {
  const f = fixture(), current = { ...f.current, assignee_ids: [4, 9] }, noWrite = { ...proof, applied: false, assigneeIds: [4, 9] };
  proveProjectRuleAssignmentHistory(f.before, f.before, current, intent, noWrite); assert.throws(() => proveProjectRuleAssignmentHistory(f.before, f.after, current, intent, noWrite)); assert.throws(() => proveProjectRuleAssignmentHistory(f.before, f.before, current, intent, { ...noWrite, assigneeIds: [9] }));
});
test('epoch baseline prefix stream identity or target changes cannot be hidden behind own assignment append', () => {
  const f = fixture();
  for (const edit of [(h: typeof f.after) => { h.stream.actor++; }, (h: typeof f.after) => { h.checkpoint.epoch = 'B'.repeat(26); }, (h: typeof f.after) => { h.checkpoint.coverageObservedUnix++; }, (h: typeof f.after) => { h.checkpoint.caughtUp = false; }, (h: typeof f.after) => { h.baseline.pop(); }, (h: typeof f.after) => { h.events[0].event.observed_unix++; }]) { const h = structuredClone(f.after); edit(h); assert.throws(() => proveProjectRuleAssignmentHistory(f.before, h, f.current, intent, proof)); }
  assert.throws(() => proveProjectRuleAssignmentHistory(f.before, f.after, undefined, intent, proof)); assert.throws(() => proveProjectRuleAssignmentHistory(f.before, f.after, f.current, { ...intent, target_id: 11 }, proof));
});
test('no event, altered non-assignee fact, wrong issue or multiple ABA/unrelated appends are not proof', () => {
  const f = fixture(); assert.throws(() => proveProjectRuleAssignmentHistory(f.before, f.before, f.current, intent, proof));
  for (const key of ['time_estimate', 'is_closed', 'closed_unix', 'pull_known', 'has_merged', 'index', 'repo_id']) { const h = structuredClone(f.after), a = h.events[1].event.after as any; a[key] = typeof a[key] === 'boolean' ? !a[key] : typeof a[key] === 'string' ? '120' : a[key] + 1; assert.throws(() => proveProjectRuleAssignmentHistory(f.before, h, f.current, intent, proof)); }
  for (const extra of [ruleEvent('issue.updated', f.assigned, { ...f.assigned, time_estimate: 120 }, 103), ruleEvent('issue.updated', f.assigned, f.closed, 103)]) { const h = ruleHistory([f.close, f.assign, extra], true, f.open); assert.throws(() => proveProjectRuleAssignmentHistory(f.before, h, f.current, intent, proof)); }
  const h = structuredClone(f.after); h.events[1].event.issue_id = 11; assert.throws(() => proveProjectRuleAssignmentHistory(f.before, h, f.current, intent, proof)); assert.throws(() => proveProjectRuleAssignmentHistory(f.before, f.after, { ...f.current, assignee_ids: [9] }, intent, proof));
});
