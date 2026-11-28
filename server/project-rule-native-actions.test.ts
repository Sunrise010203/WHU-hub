import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { automaticProjectRulePatch, projectFieldRules } from './project-field-rules';
import type { ProjectFieldRule } from '../shared/project-field-rules';
import type { ProjectCustomState } from '../shared/project-custom-fields';

const card = { id: 10, number: 3, kind: 'issue' as const }, state: ProjectCustomState = { revision: 0, fields: [], cards: {} };
const rule = (extra: Partial<ProjectFieldRule> = {}): ProjectFieldRule => ({ id: randomUUID(), name: 'Assign on close', trigger: 'closed', kind: 'any', actions: [], assignee: { id: 7, login: 'target' }, ...extra });

test('native-only rule is explicit stable ID/login and does not require a dummy field action', () => {
  const r = rule(); assert.deepEqual(projectFieldRules([r], state), [r]); assert.deepEqual(automaticProjectRulePatch(state, card, [r], 'closed'), { values: {}, ruleIds: [r.id], assignee: r.assignee });
});
test('native rules use actual selected trigger and Issue/PR kind rather than defaulting every event', () => {
  const r = rule(); assert.deepEqual(automaticProjectRulePatch(state, card, [r], 'reopened'), { values: {}, ruleIds: [] }); r.trigger = 'merged'; r.kind = 'pull'; assert.deepEqual(automaticProjectRulePatch(state, { ...card, kind: 'pull' }, [r], ['closed', 'merged']), { values: {}, ruleIds: [r.id], assignee: r.assignee });
});
test('same native intent deduplicates while different assignee or login conflicts across simultaneous triggers', () => {
  const a = rule(), b = rule({ trigger: 'merged', kind: 'pull' }); assert.deepEqual(automaticProjectRulePatch(state, { ...card, kind: 'pull' }, [a, b], ['closed', 'merged']).ruleIds, [a.id, b.id]);
  for (const assignee of [{ id: 8, login: 'other' }, { id: 7, login: 'renamed' }]) assert.throws(() => automaticProjectRulePatch(state, { ...card, kind: 'pull' }, [a, { ...b, assignee }], ['closed', 'merged']), (e: any) => e.code === 'PROJECT_FIELD_RULE_CONFLICT');
});
test('native intent and typed field patch share prestate, preserving zero and manual clear', () => {
  const id = randomUUID(), s: ProjectCustomState = { revision: 1, fields: [{ id, name: 'Points', type: 'number', archived: false }], cards: { 10: { ...card, values: { [id]: 0 }, cleared: [] } } }, r = rule({ actions: [{ fieldId: id, mode: 'fill-missing', value: 5 }] });
  assert.deepEqual(automaticProjectRulePatch(s, card, [r], 'closed'), { values: {}, ruleIds: [r.id], assignee: r.assignee }); s.cards[10].values = {}; s.cards[10].cleared = [id]; assert.deepEqual(automaticProjectRulePatch(s, card, [r], 'closed').values, {});
});
test('native actions count toward total 20 and reject implicit or credential-bearing assignment', () => {
  const id = randomUUID(), s: ProjectCustomState = { revision: 1, fields: [{ id, name: 'Points', type: 'number', archived: false }], cards: {} }, rules = Array.from({ length: 20 }, () => rule()); assert.equal(projectFieldRules(rules, s).length, 20); rules[0].actions.push({ fieldId: id, mode: 'fill-missing', value: 1 }); assert.throws(() => projectFieldRules(rules, s));
  for (const assignee of [null, { id: 0, login: 'target' }, { id: 7 }, { id: 7, login: 'target', token: 'SECRET' }]) assert.throws(() => projectFieldRules([{ ...rule(), assignee }], state)); assert.throws(() => projectFieldRules([rule({ assignee: undefined })], state));
});
