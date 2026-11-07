import test from 'node:test';
import assert from 'node:assert/strict';
import examples from '../docs/contracts/dual-mode.examples.json';
import { validCommit } from './domain';
import { validateWebChange } from './web-changes';

test('A handoff fixtures preserve actual contract shapes, fixed SHAs and non-retryable errors', () => {
  const card = examples.workspaceSuccess.body.items[0];
  assert.equal(card.branch.commitSha, card.latestCommit.sha); validCommit(card.branch.commitSha);
  assert.deepEqual(examples.workspaceEmpty.body.items, []);
  for (const name of ['failure', 'forbidden', 'courseworkLocked', 'staleSha', 'staleDraft', 'upstreamFailure', 'writeUnknown', 'autoPrUnknown', 'appendUnavailable'] as const) {
    const value = examples[name]; assert.ok(value.status >= 400); assert.equal(typeof value.body.error.code, 'string'); assert.equal(typeof value.body.error.message, 'string');
  }
  const { draftSha, ...request } = examples.autoPrRequest;
  assert.equal(draftSha, null);
  validateWebChange({ ...request, newBranch: examples.autoPrNone.body.branch });
  assert.equal(examples.autoPrSuccess.body.pull.headSha, examples.autoPrSuccess.body.change.commitSha);
  assert.equal(examples.autoPrSuccess.body.appendSupported, false);
  const append = examples.autoPrAppendSuccess.body;
  assert.equal(append.appendSupported, true);
  assert.equal(append.change.baseSha, examples.autoPrAppendRequest.draftSha);
  assert.equal(append.change.commitSha, append.pull.headSha);
  assert.equal(append.pull.number, examples.autoPrSuccess.body.pull.number);
  assert.equal(append.change.branch, examples.autoPrSuccess.body.change.branch);
  assert.equal(examples.autoPrAppendOpen.body.draftSha, append.change.commitSha);
  assert.equal(examples.gitWriteRejected.body.error.code, 'GIT_WRITE_REJECTED');
  const reopen = examples.autoPrReopenRequest, closed = examples.autoPrClosed.body, reopened = examples.autoPrReopenSuccess.body;
  assert.equal(reopen.confirm, true); assert.equal(reopen.number, closed.pull.number);
  assert.equal(reopen.baseBranch, closed.pull.base); assert.equal(reopen.baseSha, closed.pull.baseSha);
  assert.equal(reopen.draftSha, closed.draftSha); assert.equal(closed.state, 'closed'); assert.equal(closed.pull.merged, false);
  assert.equal(reopened.state, 'open'); assert.equal(reopened.pull.number, reopen.number); assert.equal(reopened.draftSha, reopen.draftSha);
  assert.equal(reopened.appendSupported, false); assert.equal(examples.autoPrReopenUnknown.body.error.code, 'AUTO_PR_REOPEN_OUTCOME_UNKNOWN');
  assert.equal(examples.autoPrRecoveryRequired.status, 409);
  assert.equal(examples.conflictReadback.currentFile.size, Buffer.byteLength(examples.conflictReadback.currentFile.content));
});
