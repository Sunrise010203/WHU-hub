import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProjectCombinedExpression as parse, validateProjectCombinedExpression as validate, matchesProjectCombinedExpression as matches } from './project-combined-expression';
import type { ProjectCustomField } from '../shared/project-custom-fields';
import type { ProjectViewCard } from '../shared/project-view';

const id = '11111111-1111-4111-8111-111111111111', option = '22222222-2222-4222-8222-222222222222';
const native = { field: 'kind', value: 'pull' }, custom = { fieldId: id, op: 'gt', value: 5 };
const parseValue = (v: unknown) => parse(JSON.stringify(v));
const number: ProjectCustomField = { id, name: 'Effort', type: 'number', archived: false };
const card: ProjectViewCard = { id: 21, number: 21, kind: 'issue', title: 'Literal <b>Task</b>', state: 'closed', updatedAt: '2026-11-15T00:00:00Z', columnId: 5, labels: [{ id: 8, name: 'Label', color: 'abcdef' }], assignees: [], milestone: null, customValues: { [id]: 8 } };
const invalid: Record<string, unknown> = {
  null: null, array: [], empty: {}, multipleGroups: { all: [native], any: [custom] }, extraGroup: { not: native, fieldId: id }, emptyAll: { all: [] }, emptyAny: { any: [] }, arrayNot: { not: [custom] },
  oversizedGroup: { any: Array.from({ length: 11 }, () => native) }, mixedLeafKeys: { ...native, ...custom }, unknownNative: { field: 'author', value: 'x' }, invalidKind: { field: 'kind', value: 'all' },
  duplicateIds: { field: 'labels', op: 'any', ids: [1, 1] }, noIds: { field: 'assignees', op: 'all' }, tooManyIds: { field: 'labels', op: 'any', ids: Array.from({ length: 11 }, (_, i) => i + 1) },
  stringColumn: { field: 'columnId', value: '5' }, longTitle: { field: 'title', value: 'x'.repeat(257) }, brokenUnicode: { field: 'title', value: '\ud800' }, controlText: { fieldId: id, op: 'eq', value: 'x\n' },
  unsafeNumber: { ...custom, value: Number.MAX_SAFE_INTEGER + 1 }, missingValue: { fieldId: id, op: 'eq' }, unknownOp: { ...custom, op: 'eval' }, extraEmpty: { fieldId: id, op: 'empty', value: null },
  wrongUUID: { fieldId: 'x', op: 'empty' }, pathLeaf: { fieldId: id, op: 'eq', value: { path: 'constructor' } }
};
for (const [name, value] of Object.entries(invalid)) test('combined parser rejects ' + name, () => assert.throws(() => parseValue(value), (e: any) => e.status === 400));
test('whole mixed tree shares exact depth6 nodes50 and4096 byte limits', () => {
  const depth = (n: number) => { let v: any = custom; for (let i = 1; i < n; i++) v = { not: v }; return v; };
  assert.ok(parseValue(depth(6))); assert.throws(() => parseValue(depth(7)));
  const nodes = (last: number) => ({ all: Array.from({ length: 10 }, (_, i) => ({ any: Array.from({ length: i === 9 ? last : 4 }, (_, j) => j % 2 ? custom : native) })) });
  assert.ok(parseValue(nodes(3))); assert.throws(() => parseValue(nodes(4)));
  const raw = JSON.stringify({ field: 'title', value: '中文' }); assert.ok(parse(raw + ' '.repeat(4096 - Buffer.byteLength(raw)))); assert.throws(() => parse(raw + ' '.repeat(4097 - Buffer.byteLength(raw))));
  for (const raw of [undefined, {}, 1, '\ud800', JSON.stringify({ fieldId: id, op: 'eq', value: '中'.repeat(1000) })]) assert.throws(() => parse(raw));
});
test('duplicates including escaped names inside native custom and mixed groups rejected', () => {
  for (const raw of ['{"field":"kind","field":"state","value":"closed"}', '{"any":[{"fieldId":"' + id + '","op":"gt","value":5,"v\\u0061lue":6}]}', '{"all":[],"a\\u006cl":[{"field":"kind","value":"pull"}]}']) assert.throws(() => parse(raw));
});
test('mixed tree canonicalizes native sets and both text leaves without losing group order', () => {
  assert.deepEqual(parseValue({ any: [{ field: 'labels', op: 'any', ids: [8, 7] }, { field: 'title', value: '  task  ' }, { fieldId: id, op: 'contains', value: '  literal  ' }] }), { any: [{ field: 'labels', op: 'any', ids: [7, 8] }, { field: 'title', value: 'task' }, { fieldId: id, op: 'contains', value: 'literal' }] });
});
test('all native leaf kinds compose with custom leaves and literal title does not execute', () => {
  const leaves = [{ field: 'kind', value: 'issue' }, { field: 'state', value: 'closed' }, { field: 'columnId', value: 5 }, { field: 'title', value: '<B>task</B>' }, { field: 'labels', op: 'all', ids: [8] }, { field: 'assignees', op: 'none' }, { field: 'milestone', op: 'none' }];
  for (const leaf of leaves) { const expr = parseValue({ all: [leaf, custom] }); validate(expr, [number]); assert.equal(matches(expr, card), true); }
  const expr = parseValue({ any: [native, custom] }); validate(expr, [number]); assert.equal(matches(expr, card), true);
  assert.equal(matches(parseValue({ not: { any: [native, custom] } }), card), false);
});
test('text number date select and empty semantics retain strict existing types', () => {
  for (const [type, value, op, wanted] of [['text', 'Literal <b>note</b>', 'contains', '<B>NOTE'], ['number', 8, 'gte', 8], ['date', '2028-02-29', 'lt', '2029-01-01'], ['single_select', option, 'eq', option]] as const) {
    const field: ProjectCustomField = { id, name: type, type, archived: false, ...(type === 'single_select' ? { options: [{ id: option, name: 'Archived choice', archived: true }] } : {}) };
    const expr = parseValue({ all: [{ field: 'kind', value: 'issue' }, { fieldId: id, op, value: wanted }] }); validate(expr, [field]); assert.equal(matches(expr, { ...card, customValues: { [id]: value } }), true);
    assert.equal(matches(parseValue({ fieldId: id, op: 'empty' }), { ...card, customValues: {} }), true);
    assert.equal(matches(expr, { ...card, customValues: {} }), false);
  }
});
test('schema validation visits hidden branches before any matching short circuit', () => {
  for (const expr of [parseValue({ any: [{ field: 'kind', value: 'issue' }, custom] }), parseValue({ all: [native, { not: custom }] })]) {
    assert.throws(() => validate(expr, []), (e: any) => e.status === 404);
    assert.throws(() => validate(expr, [{ ...number, archived: true }]), (e: any) => e.status === 409);
    assert.throws(() => validate(expr, [{ ...number, type: 'text' }]), (e: any) => e.status === 400);
  }
});
test('De Morgan laws hold across native and custom missing values', () => {
  for (const row of [card, { ...card, kind: 'pull' as const }, { ...card, customValues: {} }]) {
    assert.equal(matches(parseValue({ not: { all: [native, custom] } }), row), matches(parseValue({ any: [{ not: native }, { not: custom }] }), row));
    assert.equal(matches(parseValue({ not: { any: [native, custom] } }), row), matches(parseValue({ all: [{ not: native }, { not: custom }] }), row));
  }
});
test('base view and disabled custom reader cannot silently drop combined selectors', async () => {
  const { projectView, projectViewQuery } = await import('./project-view'), { projectCustomView } = await import('./project-custom-view'), { ProjectCustomFields } = await import('./project-custom-fields');
  const filters = { ...projectViewQuery({}), combinedWhere: parseValue(native) };
  await assert.rejects(projectView({} as any, 4, filters), (e: any) => e.status === 503 && e.code === 'PROJECT_CUSTOM_FIELDS_DISABLED');
  const store = new ProjectCustomFields(':memory:', 'origin'); try { await assert.rejects(projectCustomView(store)({} as any, 4, filters), (e: any) => e.status === 503 && e.code === 'PROJECT_COMBINED_FILTERS_DISABLED'); } finally { store.close(); }
});
test('saved normalization shares mixed syntax but retains total8192 byte query budget', async () => {
  const { savedViewQuery } = await import('./project-saved-views');
  const raw = { combinedWhere: JSON.stringify({ any: [native, custom] }) }, canonical = savedViewQuery(raw, true, true);
  assert.deepEqual(canonical.filters.combinedWhere, parseValue({ any: [native, custom] })); assert.equal(canonical.query.combinedWhere, raw.combinedWhere);
  assert.throws(() => savedViewQuery(raw, true)); assert.throws(() => savedViewQuery(raw, false, true));
  const text = { fieldId: id, op: 'eq', value: 'x'.repeat(1000) }, nativeText = { field: 'title', value: 'x'.repeat(256) };
  const combinedWhere = JSON.stringify({ any: [text, text, text] }), customWhere = combinedWhere, where = JSON.stringify({ any: Array.from({ length: 10 }, () => nativeText) });
  assert.ok(Buffer.byteLength(combinedWhere) < 4096 && Buffer.byteLength(where) < 4096); assert.throws(() => savedViewQuery({ combinedWhere, customWhere, where }, true, true), (e: any) => e.code === 'INVALID_SAVED_VIEW');
});
