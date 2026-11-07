import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectLabelMutation } from './issue-label-boundary-probe';

test('mutation probe records actual additions separately from HTTP success', () => {
  assert.deepEqual(inspectLabelMutation(200, [1], [1, 2], 2), { status: 200, httpSuccess: true, addedIds: [2], removedIds: [], targetPresent: true });
});
test('HTTP 200 no-op does not become a successful attachment', () => {
  assert.deepEqual(inspectLabelMutation(200, [1], [1], 2), { status: 200, httpSuccess: true, addedIds: [], removedIds: [], targetPresent: false });
});
test('removal and exclusive replacement retain all observed deltas', () => {
  assert.deepEqual(inspectLabelMutation(204, [1, 2], [1], 2).removedIds, [2]);
  assert.deepEqual(inspectLabelMutation(200, [1, 2], [1, 3], 3), { status: 200, httpSuccess: true, addedIds: [3], removedIds: [2], targetPresent: true });
});
test('denied writes remain HTTP failures even if target was already present', () => {
  assert.deepEqual(inspectLabelMutation(403, [2], [2], 2), { status: 403, httpSuccess: false, addedIds: [], removedIds: [], targetPresent: true });
});
test('mutation probe rejects duplicate, unsafe and malformed IDs', () => {
  for (const value of [null, {}, [0], [-1], ['1'], [1, 1], [Number.MAX_SAFE_INTEGER + 1]]) {
    assert.throws(() => inspectLabelMutation(200, value, [], 1));
    assert.throws(() => inspectLabelMutation(200, [], value, 1));
  }
  for (const id of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => inspectLabelMutation(200, [], [], id));
});
test('mutation probe rejects invalid HTTP statuses and preserves empty sets', () => {
  for (const status of [0, 99, 600, 200.5, NaN]) assert.throws(() => inspectLabelMutation(status, [], [], 1));
  assert.deepEqual(inspectLabelMutation(404, [], [], 1), { status: 404, httpSuccess: false, addedIds: [], removedIds: [], targetPresent: false });
});
