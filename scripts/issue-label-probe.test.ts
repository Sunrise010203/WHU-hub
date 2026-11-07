import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectLabelSet, inspectLabelPagination } from './issue-label-probe';

const row = { id: 1, name: 'bug', color: '00aabb', description: '', exclusive: false, is_archived: false, url: 'not-for-report' };
test('label probe verifies exact IDs and strips native extras', () => {
  assert.deepEqual(inspectLabelSet(200, [row], [1]), [{ id: 1, name: 'bug', color: '00aabb', description: '', exclusive: false, archived: false }]);
  assert.deepEqual(inspectLabelSet(200, [], []), []);
});
test('label probe does not treat an error as an empty set', () => {
  for (const status of [201, 204, 403, 404, 500]) assert.throws(() => inspectLabelSet(status, [], []));
});
test('label probe rejects malformed arrays and rows', () => {
  for (const value of [null, {}, [null], [{ ...row, id: '1' }], [{ ...row, color: 'bad' }], [{ ...row, exclusive: undefined }], [{ ...row, is_archived: undefined }], [{ ...row, description: null }]]) assert.throws(() => inspectLabelSet(200, value, [1]));
});
test('label probe rejects omissions, extra rows and duplicate IDs', () => {
  for (const value of [[], [row, row], [row, { ...row, id: 2 }]]) assert.throws(() => inspectLabelSet(200, value, [1]));
});
test('label probe preserves advanced flags rather than filtering rows', () => {
  assert.deepEqual(inspectLabelSet(200, [{ ...row, exclusive: true, is_archived: true }], [1]).map(r => [r.exclusive, r.archived]), [[true, true]]);
});

const page = (ids: number[]) => ({ status: 200, data: ids.map(id => ({ ...row, id })) });
test('pagination probe accepts complete distinct one-item pages and an empty terminal page', () => {
  assert.deepEqual(inspectLabelPagination([page([2]), page([1]), page([])], [1, 2]), { supported: true, pageIds: [[2], [1], []] });
});
test('pagination probe reports ignored page/limit as unsupported, not an empty result', () => {
  assert.deepEqual(inspectLabelPagination([page([1, 2]), page([1, 2]), page([1, 2])], [1, 2]), { supported: false, pageIds: [[1, 2], [1, 2], [1, 2]] });
});
test('pagination probe rejects repeats, omissions and nonempty terminal pages as unsupported', () => {
  for (const pages of [[page([1]), page([1]), page([])], [page([1]), page([]), page([])], [page([1]), page([2]), page([2])]]) assert.equal(inspectLabelPagination(pages, [1, 2]).supported, false);
});
test('pagination probe rejects failed, malformed and foreign-row responses', () => {
  for (const first of [{ status: 404, data: [] }, { status: 200, data: null }, page([3]), page([1, 1])]) assert.throws(() => inspectLabelPagination([first, page([2]), page([])], [1, 2]));
});
