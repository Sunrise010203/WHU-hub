import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectSyncComparison } from './fork-sync-probe';

const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40);
const result = (shas: string[]) => ({ total_commits: shas.length, commits: shas.map(sha => ({ sha })) });

test('probe recognizes a complete exact commit set independent of ordering', () => {
  assert.deepEqual(inspectSyncComparison(200, result([b, a]), [a, b]), { status: 200, valid: true, total: 2, commits: [b, a], matchesExpected: true });
});
test('only an explicit successful empty array/count is an empty comparison', () => {
  assert.equal(inspectSyncComparison(200, result([]), []).matchesExpected, true);
  for (const code of [202, 204, 302, 403, 404, 422, 500]) { const r = inspectSyncComparison(code, result([]), []); assert.equal(r.valid, false); assert.equal(r.matchesExpected, false); assert.equal(r.commits, undefined); }
});
test('missing or coerced count, null arrays, truncated lists and duplicate SHAs never count as complete', () => {
  for (const raw of [null, [], {}, { commits: [] }, { commits: [], total_commits: '0' }, { commits: null, total_commits: 0 }, { commits: [], total_commits: 1 }, { commits: [{ sha: a }, { sha: a }], total_commits: 2 }, { commits: [{ sha: 'main' }], total_commits: 1 }, { commits: [{ sha: a }], total_commits: -1 }, { commits: [{ sha: a }], total_commits: 0.5 }]) {
    const r = inspectSyncComparison(200, raw, []); assert.equal(r.valid, false); assert.equal(r.matchesExpected, false);
  }
});
test('a syntactically valid but wrong commit set is not a passing comparison', () => {
  const r = inspectSyncComparison(200, result([c]), [a]); assert.equal(r.valid, true); assert.equal(r.matchesExpected, false); assert.equal(r.reason, 'UNEXPECTED_COMMIT_SET');
});
test('empty Diff or matching trees cannot stand in for a commit set', () => {
  for (const raw of ['', { text: '' }, { total_commits: 0, commits: [{ sha: b }] }]) assert.equal(inspectSyncComparison(200, raw, [b]).valid, false);
  assert.equal(inspectSyncComparison(200, result([b]), []).matchesExpected, false);
});
test('probe retains only status/count/SHAs, never native messages, authors, tokens or file text', () => {
  const r = inspectSyncComparison(200, { ...result([a]), secret: 'DO-NOT-STORE', commits: [{ sha: a, message: 'DO-NOT-STORE', author: { token: 'DO-NOT-STORE' } }] }, [a]); assert.ok(!JSON.stringify(r).includes('DO-NOT-STORE'));
  assert.ok(!JSON.stringify(inspectSyncComparison(500, { message: 'DO-NOT-STORE' }, [])).includes('DO-NOT-STORE'));
});
