import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { reviewEvidence, reviewFindings, signedPullEvent } from './cloud-agent-review';

const sha = 'a'.repeat(40);
const pull = { id: 8, number: 3, title: '', state: 'open', merged: false, user: { id: 2, login: 'author' },
  head: { repo: { id: 7 }, ref: 'topic', sha }, base: { repo: { id: 7 }, ref: 'main', sha } };
const event = { action: 'opened', number: 3, repository: { id: 7 }, pull_request: pull };
const secret = 'repository-specific-key';
const sign = (raw: Buffer) => createHmac('sha256', secret).update(raw).digest('hex');
const ingest = (input: unknown, repo = 7) => {
  const raw = Buffer.from(JSON.stringify(input));
  return signedPullEvent(raw, sign(raw), 'pull_request', secret, repo);
};

test('trusted PR event binds the repository and version; rejects forks and raw-byte tampering', () => {
  assert.equal(ingest(event)?.id, 8);
  assert.equal(ingest({ ...event, action: 'synchronized' })?.headSha, sha);
  assert.equal(ingest({ ...event, action: 'edited' }), null);
  assert.throws(() => ingest(event, 9));
  assert.throws(() => ingest({ ...event, pull_request: { ...pull, head: { ...pull.head, repo: { id: 9 } } } }));
  const raw = Buffer.from(JSON.stringify(event));
  assert.throws(() => signedPullEvent(Buffer.concat([raw, Buffer.from(' ')]), sign(raw), 'pull_request', secret, 7));
  assert.equal(signedPullEvent(raw, sign(raw), 'issue_comment', secret, 7), null);
});

test('findings must quote actual changed lines, not hunk context, secrets, or made-up paths', () => {
  const evidence = reviewEvidence('diff --git a/new.js b/new.js\n--- a/new.js\n+++ b/new.js\n@@ -18,2 +18,3 @@\n unchanged\n+use(value);\n+api_key = supersecret\n-old()\n');
  assert.deepEqual(evidence, [{ path: 'new.js', line: 19, text: 'use(value);' }]);
  const found = { path: 'new.js', line: 19, quote: 'use(value);', suggestion: 'Handle the empty value.' };
  assert.equal(reviewFindings(JSON.stringify([found, { ...found, line: 18 }, { ...found, quote: 'fabricated' }, found]), evidence).length, 1);
});
