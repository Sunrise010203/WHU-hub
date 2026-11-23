import test from 'node:test';
import assert from 'node:assert/strict';
import { observeProjectRuleEvent } from './project-field-rule-events';
import { ruleHistory, ruleEvent, issueEventFact, memberEventFact } from './project-field-rule-events.test-fixture';

const opened = () => issueEventFact(), closed = () => ({ ...opened(), is_closed: true, closed_unix: 101 });
test('actual close uses member present at event ordinal and final current facts', () => {
  const h = ruleHistory([ruleEvent('issue.updated', opened(), closed())]), r = observeProjectRuleEvent(h, 2, 1);
  assert.deepEqual(r.target, { id: 10, number: 3, kind: 'issue' }); assert.deepEqual(r.triggers, ['closed']); assert.equal(r.current.members[0].id, 7); assert.equal(r.current.issues[0].is_closed, true);
});
test('issue close before joining Project is ignored, not retroactively applied to new member', () => {
  const h = ruleHistory([ruleEvent('issue.updated', opened(), closed()), ruleEvent('membership.created', null, { ...memberEventFact(), is_closed: true }, 102)], false);
  assert.equal(observeProjectRuleEvent(h, 2, 1).target, 'ignored'); assert.equal(typeof observeProjectRuleEvent(h, 2, 2).target, 'object'); assert.deepEqual(observeProjectRuleEvent(h, 2, 2).triggers, ['member-added']);
});
test('removed/readded original member row cannot receive an old close or join effect', () => {
  const m = memberEventFact(), next = { ...m, id: 8 }, h = ruleHistory([ruleEvent('issue.updated', opened(), closed()), ruleEvent('membership.deleted', m, null, 102), ruleEvent('membership.created', null, next, 103)]);
  assert.equal(observeProjectRuleEvent(h, 2, 1).target, 'stale'); assert.equal(observeProjectRuleEvent(h, 2, 3).current.members[0].id, 8);
});
test('backlogged closed/reopened and close-reopen-close ABA stale prior state triggers', () => {
  const c = closed(), o = { ...c, is_closed: false, closed_unix: 0 }, later = { ...c, closed_unix: 103 }, h = ruleHistory([ruleEvent('issue.updated', opened(), c), ruleEvent('issue.updated', c, o, 102), ruleEvent('issue.updated', o, later, 103)]);
  assert.equal(observeProjectRuleEvent(h, 2, 1).target, 'stale'); assert.equal(observeProjectRuleEvent(h, 2, 2).target, 'stale'); assert.deepEqual(observeProjectRuleEvent(h, 2, 3).triggers, ['closed']);
});
test('latest real reopen is a trigger, ordinary estimate/assignee edits do not stale it', () => {
  const c = closed(), o = { ...c, is_closed: false, closed_unix: 0 }, h = ruleHistory([ruleEvent('issue.updated', c, o), ruleEvent('issue.updated', o, { ...o, time_estimate: 120, assignee_ids: [4] }, 102)], true, c);
  assert.deepEqual(observeProjectRuleEvent(h, 2, 1).triggers, ['reopened']); assert.equal(typeof observeProjectRuleEvent(h, 2, 1).target, 'object'); assert.equal(observeProjectRuleEvent(h, 2, 2).target, 'ignored');
});
test('one real PR transition can trigger both closed and merged, never infer merge from closed', () => {
  const p = { ...opened(), is_pull: true, pull_known: true }, merged = { ...p, is_closed: true, closed_unix: 101, has_merged: true, merged_unix: 101 };
  const r = observeProjectRuleEvent(ruleHistory([ruleEvent('issue.updated', p, merged)], true, p), 2, 1); assert.deepEqual(r.triggers, ['closed', 'merged']); assert.deepEqual(r.target, { id: 10, number: 3, kind: 'pull' });
  assert.deepEqual(observeProjectRuleEvent(ruleHistory([ruleEvent('issue.updated', p, { ...p, is_closed: true, closed_unix: 101 })], true, p), 2, 1).triggers, ['closed']);
});
test('learning an imported PR already merged does not certify a real merge transition', () => {
  const p = { ...closed(), is_pull: true }, known = { ...p, pull_known: true, has_merged: true, merged_unix: 1 };
  assert.equal(observeProjectRuleEvent(ruleHistory([ruleEvent('issue.updated', p, known)], true, p), 2, 1).target, 'ignored');
});
test('baseline and imported/created already-closed issues do not invent closed triggers', () => {
  const fresh = { ...closed(), id: 11, index: 4 }, h = ruleHistory([ruleEvent('issue.imported', null, fresh)]);
  assert.equal(observeProjectRuleEvent(h, 2, 1).target, 'ignored'); assert.throws(() => observeProjectRuleEvent(h, 2, 0));
});
test('full history before-chain mismatch, gap and duplicate entity ID are rejected before selection', () => {
  const h = ruleHistory([ruleEvent('issue.updated', opened(), closed())]);
  const wrong = structuredClone(h); (wrong.events[0].event.before as any).is_closed = true; assert.throws(() => observeProjectRuleEvent(wrong, 2, 1));
  const gap = structuredClone(h); gap.events[0].ordinal = 2; assert.throws(() => observeProjectRuleEvent(gap, 2, 1));
  const duplicate = structuredClone(h); duplicate.baseline.push(duplicate.baseline[0]); assert.throws(() => observeProjectRuleEvent(duplicate, 2, 1));
});
test('unmerged native auto-updated merged_unix is not treated as a historical merge time', () => {
  const p = { ...opened(), is_pull: true, pull_known: true, merged_unix: 100 }, before = { ...p, merged_unix: 101 }, after = { ...before, is_closed: true, closed_unix: 101 };
  assert.deepEqual(observeProjectRuleEvent(ruleHistory([ruleEvent('issue.updated', before, after)], true, p), 2, 1).triggers, ['closed']);
});
