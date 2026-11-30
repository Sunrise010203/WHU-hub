import assert from 'node:assert/strict';
import test from 'node:test';
import { fixedCommit, fixedTreeFixture } from './fixed-tree-test-support';

test('commit comparison uses the signed-in user and rechecks repository access before returning the diff', async t => {
  const { app, headers, state } = await fixedTreeFixture();
  t.after(() => app.close());
  const target = 'c'.repeat(40);
  const route = '/api/portal/v1/repos/1/commit-comparison';
  const url = route + '?' + new URLSearchParams({ from: fixedCommit, to: target });
  const compared = '/api/v1/repos/owner/fixture/compare/' + fixedCommit + '..' + target;
  const diff = 'diff --git a/readme.md b/readme.md\n--- a/readme.md\n+++ b/readme.md\n@@ -1 +1 @@\n-old\n+new\n';
  let revokeDuringComparison = false;
  let rawDiffSupported = true;
  const upstreamCalls: string[] = [];

  state.hook = async (request, init) => {
    const commit = request.pathname.match(/\/git\/commits\/([a-f0-9]{40})$/)?.[1];
    if (!commit && request.pathname !== compared) return;
    upstreamCalls.push(request.pathname);
    assert.equal(init?.method ?? 'GET', 'GET');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer synthetic-fixed-tree');
    if (commit) return Response.json({ sha: commit });
    assert.equal(request.searchParams.get('output'), 'diff');
    if (!rawDiffSupported) return Response.json({ total_commits: 1, commits: [] });
    state.revoked = revokeDuringComparison;
    return new Response(diff, { headers: { 'content-type': 'text/plain' } });
  };

  assert.equal((await app.inject(url)).statusCode, 401);
  assert.equal((await app.inject({ url: route + '?from=main&to=' + target, headers })).statusCode, 400);
  assert.equal(upstreamCalls.length, 0);

  const result = await app.inject({ url, headers });
  assert.equal(result.statusCode, 200, result.body);
  assert.deepEqual(result.json(), { text: diff });
  assert.deepEqual(upstreamCalls, [
    '/api/v1/repos/owner/fixture/git/commits/' + fixedCommit,
    '/api/v1/repos/owner/fixture/git/commits/' + target,
    compared,
  ]);

  rawDiffSupported = false;
  const unexpected = await app.inject({ url, headers });
  assert.equal(unexpected.statusCode, 502);
  assert.equal(unexpected.json().error.code, 'GITEA_COMPARISON_DIFF_UNAVAILABLE');

  rawDiffSupported = true;
  revokeDuringComparison = true;
  const revoked = await app.inject({ url, headers });
  assert.equal(revoked.statusCode, 404);
  assert.equal(revoked.json().text, undefined);
});
