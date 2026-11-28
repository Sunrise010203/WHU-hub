import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { ProjectCustomState, ProjectCustomField } from '../shared/project-custom-fields';
import type { ProjectFieldRule } from '../shared/project-field-rules';
import { projectFieldRules, automaticProjectRulePatch } from './project-field-rules';

const card = { id: 10, number: 3, kind: 'issue' as const };
function state(): ProjectCustomState { return { revision: 1, fields: [{ id: randomUUID(), name: 'Points', type: 'number', archived: false }], cards: {} }; }
function fill(s: ProjectCustomState, value: any = 5): ProjectFieldRule { return { id: randomUUID(), name: 'Seed', trigger: 'member-added', kind: 'any', actions: [{ fieldId: s.fields[0].id, mode: 'fill-missing', value }] }; }
const patch = (s: ProjectCustomState, rules: ProjectFieldRule[], trigger: ProjectFieldRule['trigger'] = 'member-added') => automaticProjectRulePatch(s, card, rules, trigger);

test('typed rule fills fresh missing cell, preserves existing zero, and leaves input unchanged', () => {
  const s = state(), r = fill(s), id = s.fields[0].id, before = structuredClone(s);
  assert.deepEqual(patch(s, [r]), { values: { [id]: 5 }, ruleIds: [r.id] }); assert.deepEqual(s, before);
  s.cards[10] = { ...card, values: { [id]: 0 }, cleared: [] }; assert.deepEqual(patch(s, [r]).values, {});
});

test('rule preserves explicit clear and legacy unknown missing, but tracked never-assigned may fill', () => {
  const s = state(), r = fill(s), id = s.fields[0].id;
  s.cards[10] = { ...card, values: {}, cleared: [id] }; assert.deepEqual(patch(s, [r]).values, {});
  s.cards[10] = { ...card, values: {} }; assert.deepEqual(patch(s, [r]).values, {});
  s.cards[10].cleared = []; assert.deepEqual(patch(s, [r]).values, { [id]: 5 });
});

test('closed conditional conversion checks current value, not merely configured trigger', () => {
  const s = state(), id = s.fields[0].id, r = { ...fill(s), trigger: 'closed' as const, actions: [{ fieldId: id, mode: 'transition' as const, from: 2, to: 8 }] };
  s.cards[10] = { ...card, values: { [id]: 2 }, cleared: [] }; assert.deepEqual(patch(s, [r], 'closed').values, { [id]: 8 });
  s.cards[10].values[id] = 3; assert.deepEqual(patch(s, [r], 'closed').values, {});
  delete s.cards[10].values[id]; assert.deepEqual(patch(s, [r], 'closed').values, {});
});

test('rules independently match trigger and Issue/PR kind, merged is never an Issue rule', () => {
  const s = state(), r = { ...fill(s), trigger: 'merged' as const, kind: 'pull' as const };
  assert.deepEqual(patch(s, [r], 'closed'), { values: {}, ruleIds: [] }); assert.deepEqual(patch(s, [r], 'merged'), { values: {}, ruleIds: [] });
  assert.equal(automaticProjectRulePatch(s, { ...card, kind: 'pull' }, [r], 'merged').values[s.fields[0].id], 5);
  assert.throws(() => projectFieldRules([{ ...r, kind: 'issue' }], s));
});

test('same-prestate evaluation never chains transitions and records stable matching rule IDs', () => {
  const s = state(), id = s.fields[0].id, a = { ...fill(s), actions: [{ fieldId: id, mode: 'transition' as const, from: 1, to: 2 }] }, b = { ...fill(s), actions: [{ fieldId: id, mode: 'transition' as const, from: 2, to: 3 }] };
  s.cards[10] = { ...card, values: { [id]: 1 }, cleared: [] };
  assert.deepEqual(patch(s, [a, b]), { values: { [id]: 2 }, ruleIds: [a.id, b.id] });
  assert.deepEqual(patch(s, [b, a]).values, { [id]: 2 });
});

test('conflicting same-field outputs reject entire patch, identical outputs coalesce', () => {
  const s = state(), a = fill(s, 5), b = fill(s, 6), before = structuredClone(s);
  assert.throws(() => patch(s, [a, b]), (e: any) => e.code === 'PROJECT_FIELD_RULE_CONFLICT'); assert.deepEqual(s, before);
  b.actions = structuredClone(a.actions); assert.deepEqual(patch(s, [a, b]).values, { [s.fields[0].id]: 5 });
});

test('strict bounded config rejects unknown/missing keys, duplicates, invalid primitives and untyped targets', () => {
  const s = state(), r = fill(s), id = s.fields[0].id;
  for (const bad of [null, {}, [], [null], [{ ...r, extra: true }], [{ ...r, id: 'x' }], [{ ...r, name: '' }], [{ ...r, trigger: 'edited' }], [{ ...r, kind: 'all' }], [{ ...r, actions: [] }], [r, r], Array.from({ length: 21 }, () => fill(s)), [{ ...r, actions: [{ fieldId: id, mode: 'fill-missing', value: '5' }] }], [{ ...r, actions: [{ fieldId: id, mode: 'fill-missing', value: null }] }], [{ ...r, actions: [{ fieldId: id, mode: 'fill-missing', value: NaN }] }], [{ ...r, actions: [{ fieldId: id, mode: 'transition', to: 5 }] }], [{ ...r, actions: [r.actions[0], r.actions[0]] }], [{ ...r, actions: [{ fieldId: randomUUID(), mode: 'fill-missing', value: 5 }] }]]) assert.throws(() => projectFieldRules(bad, s), JSON.stringify(bad));
});

test('aggregate action limit applies across distinct rules, not just per rule', () => {
  const s = state(), rules = Array.from({ length: 11 }, () => { const a = randomUUID(), b = randomUUID(); s.fields.push({ id: a, name: a, type: 'number', archived: false }, { id: b, name: b, type: 'number', archived: false }); return { ...fill(s), actions: [a, b].map(fieldId => ({ fieldId, mode: 'fill-missing' as const, value: 1 })) }; });
  assert.throws(() => projectFieldRules(rules, s));
});

test('archived field, formula writes and stale card identity are rejected', () => {
  const s = state(), r = fill(s); s.fields[0].archived = true; assert.throws(() => patch(s, [r]));
  s.fields[0].archived = false; s.fields[0].type = 'formula'; s.fields[0].formula = 2; assert.throws(() => patch(s, [r]));
  s.fields[0].type = 'number'; s.cards[10] = { ...card, number: 99, values: {} }; assert.throws(() => patch(s, [r]));
});

test('required values validate aggregate outcome and are never synthesized', () => {
  const s = state(), r = fill(s); s.fields.push({ id: randomUUID(), name: 'Required', type: 'text', archived: false, required: true }); assert.throws(() => patch(s, [r]));
  r.actions.push({ fieldId: s.fields[1].id, mode: 'fill-missing', value: 'given' }); assert.equal(patch(s, [r]).values[s.fields[1].id], 'given');
});

test('all writable types use field canonicalization, including order-independent multi-select transitions', () => {
  const s = state(), a = randomUUID(), b = randomUUID(), period = randomUUID();
  const fields: Array<[Partial<ProjectCustomField>, any]> = [
    [{ type: 'text' }, ' trimmed '], [{ type: 'date' }, '2028-02-29'], [{ type: 'single_select', options: [{ id: a, name: 'A', archived: false }] }, a],
    [{ type: 'multi_select', options: [{ id: a, name: 'A', archived: false }, { id: b, name: 'B', archived: false }] }, [b, a]],
    [{ type: 'iteration', iterations: [{ id: period, name: 'S1', startDate: '2028-01-01', endDate: '2028-01-15', archived: false }] }, period],
    [{ type: 'recurring_iteration', recurrence: { startDate: '2028-01-01', durationDays: 7, gapDays: 1 } }, 0]
  ];
  for (const [field, value] of fields) { s.fields[0] = { ...s.fields[0], ...field }; const r = fill(s, value), result = patch(s, [r]); assert.deepEqual(result.values[s.fields[0].id], Array.isArray(value) ? [a, b].sort() : typeof value === 'string' ? value.trim() : value); }
  s.fields[0] = { ...s.fields[0], type: 'multi_select', options: [{ id: a, name: 'A', archived: false }, { id: b, name: 'B', archived: false }] };
  const id = s.fields[0].id; s.cards[10] = { ...card, values: { [id]: [a, b].sort() }, cleared: [] };
  const r = { ...fill(s), actions: [{ fieldId: id, mode: 'transition' as const, from: [b, a], to: [a] }] }; assert.deepEqual(patch(s, [r]).values[id], [a]);
});

test('transition may read archived historical selection but cannot write archived destination', () => {
  const s = state(), a = randomUUID(), b = randomUUID(), id = s.fields[0].id; s.fields[0] = { id, name: 'State', type: 'single_select', archived: false, options: [{ id: a, name: 'Old', archived: true }, { id: b, name: 'New', archived: false }] };
  s.cards[10] = { ...card, values: { [id]: a }, cleared: [] }; const r = { ...fill(s), actions: [{ fieldId: id, mode: 'transition' as const, from: a, to: b }] };
  assert.deepEqual(patch(s, [r]).values, { [id]: b }); r.actions[0].to = a; assert.throws(() => patch(s, [r]));
});

test('reopened rule actually matches and same-value transition produces no false effect', () => {
  const s = state(), id = s.fields[0].id, r = { ...fill(s), trigger: 'reopened' as const, actions: [{ fieldId: id, mode: 'transition' as const, from: 1, to: 1 }] };
  s.cards[10] = { ...card, values: { [id]: 1 }, cleared: [] }; assert.deepEqual(patch(s, [r], 'reopened'), { values: {}, ruleIds: [r.id] });
});

test('a matched same-value transition still conflicts with a different result on the same prestate', () => {
  const s = state(), id = s.fields[0].id; s.cards[10] = { ...card, values: { [id]: 1 }, cleared: [] };
  const a = { ...fill(s), actions: [{ fieldId: id, mode: 'transition' as const, from: 1, to: 1 }] }, b = { ...fill(s), actions: [{ fieldId: id, mode: 'transition' as const, from: 1, to: 2 }] };
  assert.throws(() => patch(s, [a, b]), (e: any) => e.code === 'PROJECT_FIELD_RULE_CONFLICT');
  assert.throws(() => patch(s, [b, a]), (e: any) => e.code === 'PROJECT_FIELD_RULE_CONFLICT');
});

test('simultaneous closed and merged triggers share one prestate and reject cross-trigger conflicts', () => {
  const s = state(), id = s.fields[0].id, closed = { ...fill(s), trigger: 'closed' as const }, merged = { ...fill(s, 6), trigger: 'merged' as const, kind: 'pull' as const }, pull = { ...card, kind: 'pull' as const };
  assert.throws(() => automaticProjectRulePatch(s, pull, [closed, merged], ['closed', 'merged']), (e: any) => e.code === 'PROJECT_FIELD_RULE_CONFLICT');
  merged.actions = structuredClone(closed.actions); assert.deepEqual(automaticProjectRulePatch(s, pull, [closed, merged], ['closed', 'merged']), { values: { [id]: 5 }, ruleIds: [closed.id, merged.id] });
  assert.throws(() => automaticProjectRulePatch(s, pull, [closed], ['closed', 'closed'])); assert.throws(() => automaticProjectRulePatch(s, pull, [closed], []));
});
