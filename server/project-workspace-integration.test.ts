import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectCustomField } from '../shared/project-custom-fields';
import { checkedSchema, fieldTypeLabel, fieldTypes } from '../src/project-workspace-data';

test('main Projects UI retains its six supported types without enabling newer backend-only fields', () => {
  assert.deepEqual(Object.keys(fieldTypes), ['text', 'number', 'date', 'single_select', 'multi_select', 'iteration']);
  for (const type of Object.keys(fieldTypes) as Array<keyof typeof fieldTypes>) assert.equal(fieldTypeLabel(type), fieldTypes[type]);
  for (const type of ['formula', 'recurring_iteration'] as ProjectCustomField['type'][]) {
    assert.throws(() => fieldTypeLabel(type), /无法核验/);
    assert.throws(() => checkedSchema({ revision: 0, fields: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Unsupported', type, archived: false }] }), /无法核验/);
  }
});
