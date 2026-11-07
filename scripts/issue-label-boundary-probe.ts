import assert from 'node:assert/strict';

// Observation only: HTTP success does not prove the requested label mutation occurred.
export function inspectLabelMutation(status: number, before: unknown, after: unknown, targetId: number) {
  assert.ok(Number.isInteger(status) && status >= 100 && status <= 599);
  assert.ok(Number.isSafeInteger(targetId) && targetId > 0);
  const ids = (value: unknown): number[] => {
    assert.ok(Array.isArray(value));
    assert.ok(value.every(id => Number.isSafeInteger(id) && id > 0));
    assert.equal(new Set(value).size, value.length);
    return [...value].sort((a, b) => a - b);
  };
  const previous = ids(before), current = ids(after);
  return { status, httpSuccess: status >= 200 && status < 300, addedIds: current.filter(id => !previous.includes(id)), removedIds: previous.filter(id => !current.includes(id)), targetPresent: current.includes(targetId) };
}
