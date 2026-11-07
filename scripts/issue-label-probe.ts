import assert from 'node:assert/strict';

// Probe-only: strict observations, never infer an empty label set from an upstream error.
export function inspectLabelSet(status: number, data: unknown, expectedIds: number[]) {
  assert.equal(status, 200); assert.ok(Array.isArray(data));
  const rows = data.map(value => {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    assert.ok(Number.isSafeInteger(value.id) && value.id > 0);
    assert.equal(typeof value.name, 'string'); assert.ok(value.name.length > 0);
    assert.match(value.color, /^[a-f0-9]{6}$/i);
    assert.equal(typeof value.description, 'string');
    assert.equal(typeof value.exclusive, 'boolean'); assert.equal(typeof value.is_archived, 'boolean');
    return { id: value.id as number, name: value.name as string, color: value.color as string, description: value.description as string, exclusive: value.exclusive as boolean, archived: value.is_archived as boolean };
  });
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  assert.deepEqual(rows.map(r => r.id).sort((a, b) => a - b), [...expectedIds].sort((a, b) => a - b));
  return rows;
}

export function inspectLabelPagination(pages: Array<{ status: number; data: unknown }>, expectedIds: number[]) {
  assert.ok(expectedIds.length >= 2); assert.equal(new Set(expectedIds).size, expectedIds.length);
  assert.equal(pages.length, expectedIds.length + 1);
  const pageIds = pages.map(p => {
    assert.ok(Array.isArray(p.data));
    const rows = inspectLabelSet(p.status, p.data, p.data.map((v: { id: number } | null) => v?.id as number));
    assert.ok(rows.every(r => expectedIds.includes(r.id)));
    return rows.map(r => r.id);
  });
  const populated = pageIds.slice(0, -1), combined = populated.flat();
  const supported = populated.every(ids => ids.length === 1) && pageIds.at(-1)!.length === 0 && new Set(combined).size === expectedIds.length && combined.length === expectedIds.length;
  return { supported, pageIds };
}
