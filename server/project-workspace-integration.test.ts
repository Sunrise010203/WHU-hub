import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedSchema, fieldTypeLabel, fieldTypes } from '../src/project-workspace-data';

test('Projects UI accepts only its eight supported types and validates extended field definitions', () => {
  assert.deepEqual(Object.keys(fieldTypes), ['text', 'number', 'date', 'single_select', 'multi_select', 'iteration', 'recurring_iteration', 'formula']);
  for (const type of Object.keys(fieldTypes) as Array<keyof typeof fieldTypes>) assert.equal(fieldTypeLabel(type), fieldTypes[type]);
  const check = (field: Record<string, unknown>) => checkedSchema({ revision: 0, fields: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Example', archived: false, ...field }] }).fields[0];
  for (const type of ['formula', 'recurring_iteration', 'unsupported']) assert.throws(() => check({ type }), /无法核验/);
  const recurrence = { startDate: '2026-12-01', durationDays: 7, gapDays: 0 };
  assert.deepEqual(check({ type: 'recurring_iteration', recurrence }).recurrence, recurrence);
  assert.equal(check({ type: 'formula', formula: 42 }).formula, 42);
});
