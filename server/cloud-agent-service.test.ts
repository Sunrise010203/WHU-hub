import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createAiBudget } from './ai-budget';
import { cloudDraftCapability, textHash } from './cloud-agent-draft';
import type { Collaboration } from './collaboration';
import { pullSelection } from './cloud-agent-review';
import { cloudAgentService, loadCloudConfig, repositoryKey } from './cloud-agent-service';
import { CloudAgentStore } from './cloud-agent-store';
import type { Identity } from './domain';
import { GiteaAdapter } from './gitea';

const baseSha = 'a'.repeat(40), headSha = 'b'.repeat(40), repoId = 7, issueBot = 'i'.repeat(32), reviewBot = 'r'.repeat(32);
const draftToken = 'd'.repeat(32), draftActor = { id: 10, login: 'draft-bot', active: true };
const verifierToken = 'v'.repeat(32), origin = 'https://forge.test', ai = { baseUrl: 'https://ai.test', apiKey: 'fixture-only', model: 'fixture' };
const actor = { user: { id: 12, login: 'alice', name: 'Alice' }, accessToken: 'alice' };
const names = { base: 'main', head: 'topic' };
const rawPull = { number: 3, id: 4, title: 'change', state: 'open', merged: false, user: { id: 12, login: 'alice' },
  base: { ref: names.base, repo: { id: repoId }, sha: baseSha }, head: { ref: names.head, repo: { id: repoId }, sha: headSha } };
const rawRepo = { id: repoId, owner: { id: 21, login: 'team', type: 'Organization' }, name: 'sample', private: true, archived: false, empty: false,
  default_branch: 'main', created_at: '2026-12-01T00:00:00Z', has_issues: true, has_pull_requests: true };
const issue = { id: 9, number: 2, title: 'Handle empty values', body: '', state: 'open', updated_at: '2026-12-01T00:00:00Z' };
const diff = 'diff --git a/app.js b/app.js\n--- a/app.js\n+++ b/app.js\n@@ -1 +1 @@\n-old();\n+use(value);\n';
const modelReview = [{ path: 'app.js', line: 1, quote: 'use(value);', suggestion: 'Handle an empty value before calling use.' }];
const modelIssue = { summary: 'Handle missing value', changes: [{ path: 'app.js', content: 'use(value || 0);\n' }] };
const json = (value: unknown) => Response.json(value);

function fixture(t: TestContext) {
  const control = { mode: 'review' as 'review' | 'issue', change: '' as string, lose: false, failVerify: false, allow: true,
    mayRead: true, native: true, pull: structuredClone(rawPull), issue: structuredClone(issue), comments: [] as any[], apiWrites: [] as string[],
    verifyRequest: null as any, modelInput: null as any, evidenceChanged: false,
    draftNative: true, draft: null as any, draftReads: 0 };
  const db = new CloudAgentStore(':memory:', Buffer.alloc(32, 6));
  t.after(() => db.close());
  let repoBinding: string;
  const ensurePolicy = (key: string) => {
    if (repoBinding) return;
    repoBinding = key;
    db.setPolicy(repoId, 0, { issues: true, reviews: true, drafts: true }, repoBinding);
  };
  const adapter = new GiteaAdapter({ giteaUrl: origin, portalOrigin: 'https://portal.test', clientId: 'fixture', clientSecret: 'fixture' }, async (url, init) => {
    const path = new URL(String(url)).pathname, token = new Headers(init?.headers).get('authorization')?.slice(7), canWrite = token !== reviewBot;
    if (path === '/api/v1/user') return json(token === reviewBot ? { id: 9, login: 'review-bot', active: control.mayRead }
      : token === draftToken ? draftActor : { id: 8, login: 'issue-bot', active: true });
    if (path === '/api/v1/repositories/7') return json({ ...rawRepo, permissions: { pull: true, push: canWrite, admin: canWrite && token !== draftToken } });
    if (path.endsWith('/collaborators/review-bot')) return new Response(null, { status: 204 });
    if (path.endsWith('/collaborators/alice/permission')) return json({ user: { id: 12, login: 'alice', active: false }, permission: control.allow ? 'write' : 'read' });
    if (path.endsWith('/issues/2')) return json(control.issue);
    if (path.endsWith('/pulls/3')) return json(control.pull);
    if (path.endsWith('/branches/main')) return json({ name: names.base, commit: { id: control.pull.base.sha } });
    if (path.endsWith('/branches/topic')) return json({ name: names.head, commit: { id: control.pull.head.sha } });
    if (path.endsWith('/pulls/cloud-drafts')) return json({ capability: control.draftNative ? cloudDraftCapability : 'unsupported', repoId, botId: draftActor.id });
    if (path.includes('/pulls/cloud-drafts/')) {
      assert.equal(token, draftToken);
      const id = path.split('/').at(-1)!;
      if (init?.method !== 'POST') {
        ++control.draftReads;
        assert.equal(new URL(String(url)).searchParams.get('base'), names.base);
        return control.draft ? json(control.draft) : new Response(null, { status: 404 });
      }
      control.apiWrites.push(path);
      const payload = JSON.parse(String(init.body));
      assert.deepEqual({ ...payload, digest: 'digest' }, {
        repoId, repoOwnerId: 21, repoCreated: Date.parse(rawRepo.created_at) / 1000, repoOwner: 'team', repoName: 'sample',
        actorId: actor.user.id, actorLogin: actor.user.login,
        issueNumber: issue.number, issueId: issue.id, issueUpdated: Date.parse(issue.updated_at) / 1000, titleHash: textHash(issue.title),
        bodyHash: textHash(issue.body), base: names.base, baseSha, digest: 'digest',
        changes: [{ path: 'app.js', blobSha: '1d2b56d154b94d8ec4843ac1872e120ca561b09e', content: Buffer.from(modelIssue.changes[0].content).toString('base64') }]
      });
      assert.match(payload.digest, /^[0-9a-f]{64}$/);
      control.draft = { ...rawPull, number: 5, id: 6, draft: true, user: draftActor, title: 'Draft for Issue 2',
        body: 'Source Issue: `#2`\n\nTask: ' + id + '\nProposal-SHA256: ' + payload.digest, head: { ...rawPull.head, ref: 'agent/task-' + id } };
      if (control.lose) throw new Error('Lost draft response after creation');
      return Response.json(control.draft, { status: 201 });
    }
    if (path.endsWith('/pulls/5/draft-state')) return json({
      capability: 'independent-pr-draft-v1', issue_id: 13, index: 5, context_id: 'c'.repeat(64),
      selection: { pull_request_id: 6, base_repo_id: repoId, head_repo_id: repoId, base_branch: names.base, head_branch: control.draft.head.ref },
      repositories: [{ id: repoId, owner_id: 21, owner_name: 'team', name: 'sample', created_unix: Date.parse(rawRepo.created_at) / 1000,
        is_fork: false, fork_id: 0, is_private: true, is_archived: false }],
      head_commit_id: headSha, base_commit_id: baseSha, draft: true, legacy_wip: false, merge_blocked: true,
      merge_intent_pending: false, is_closed: false, has_merged: false, can_transition: true, draft_revision: 0
    });
    if (path.endsWith('/git/commits/' + headSha)) {
      const [, task, digest] = control.draft.body.split('\n\n')[1].match(/^Task: (.+)\nProposal-SHA256: (.+)$/);
      return json({ sha: headSha, parents: [{ sha: baseSha }], commit: { message: 'WHU-hub task ' + task + '\n\nProposal-SHA256: ' + digest + '\n' },
        files: [{ filename: 'app.js', status: 'modified' }] });
    }
    if (path.endsWith('/reviews/isolated') && init?.method !== 'POST') return json({ capability: control.native ? 'isolated-review-v2' : 'unsupported' });
    if (path.endsWith('/reviews/isolated') && init?.method === 'POST') {
      control.apiWrites.push(path);
      assert.equal(token, reviewBot);
      const payload = JSON.parse(String(init.body));
      assert.deepEqual({ ...payload, body: 'body' }, { event: 'COMMENT', body: 'body', commit_id: headSha, base_commit_id: baseSha, comments: [],
        selection: { pull_request_id: 4, head_repo_id: repoId, base_repo_id: repoId, base_branch: names.base, head_branch: names.head } });
      assert.match(payload.body, /app\.js:1/);
      const entry = { id: 15, state: 'COMMENT', commit_id: headSha, commit_bound: true, stale: false, dismissed: false,
        comments_count: 0, user: { id: 9, login: 'review-bot' }, body: payload.body };
      if (control.lose && control.change === 'no-record') throw new Error('network write outcome unknown');
      control.comments.push(entry);
      if (control.lose) throw new Error('network lost response after commit');
      return Response.json(entry, { status: 201 });
    }
    if (path.endsWith('/reviews')) return json(control.comments);
    if (path.endsWith('/reviews/15')) return json(control.comments[0]);
    throw Error('Unexpected upstream: ' + path);
  });
  t.mock.method(adapter, 'file', async (_identity: Identity, _id: number, commit: string, path: string) => ({ path, commitSha: commit, binary: false, truncated: false,
    content: control.evidenceChanged ? 'not the same line' : control.draft ? modelIssue.changes[0].content : 'use(value);\n' }));
  t.mock.method(adapter, 'snapshot', async () => {
    const paths = ['app.js', 'approved.test.js', 'other.test.js'];
    return { entries: paths.map(path => ({ path, type: 'file', size: 13 })), truncated: false,
      readFile: async (path: string) => ({ path, commitSha: baseSha, binary: false, truncated: false, content: 'use(value);\n' }) };
  });
  const collaboration = { diff: async () => ({ text: diff }) } as unknown as Collaboration;
  const service = cloudAgentService(adapter, collaboration, db, {
    issues: true, reviews: true, origin, path: ':memory:', key: Buffer.alloc(32, 6),
    configs: new Map([[repoId, { issue: { id: 8, token: issueBot }, review: { id: 9, token: reviewBot },
      draft: { id: 10, token: draftToken }, tests: ['approved.test.js'] }]]),
    verifier: { url: 'https://verifier.test/check', token: verifierToken }
  }, { ai, budget: createAiBudget(), actorBlocked: () => false, aiFetch: async (_url, init) => {
    control.modelInput = JSON.parse(JSON.parse(String(init?.body)).messages[1].content);
    if (control.change === 'head') control.pull.head.sha = 'c'.repeat(40);
    if (control.change === 'policy') db.setPolicy(repoId, 1, { issues: true, reviews: false }, repoBinding);
    if (control.change === 'permission') control.mayRead = false;
    if (control.change === 'issue') control.issue.title = 'Different Issue revision';
    if (control.change === 'write-revoked') control.allow = false;
    return json({ choices: [{ message: { content: JSON.stringify(control.mode === 'review' ? modelReview : modelIssue) } }] });
  }, verifierFetch: async (_url, init) => {
    const payload = control.verifyRequest = JSON.parse(String(init?.body));
    return json({ ...payload, files: undefined, passed: !control.failVerify });
  } });
  const dispatch = async () => service.dispatch(db.claim(Date.now(), 300_000)!);
  const queueReview = async () => {
    const access = await service.readBot(repoId, 'review');
    ensurePolicy(access.repository);
    return db.enqueue({ kind: 'review', repo: repoId, owner: 9, pull: pullSelection(control.pull, repoId, 3),
      repository: access.repository, policy: 1, binding: service.binding(repoId, 'review') }, 'review-dedup');
  };
  const queueIssue = async (publish = false) => {
    control.mode = 'issue';
    const repository = await adapter.repo(actor, repoId);
    ensurePolicy(repositoryKey(repository));
    const { job, preview } = await service.prepareIssue(actor, repository, { number: 2, base: names.base, instruction: 'Fix the app', paths: ['app.js'], verify: true, publish });
    return db.enqueue(job, preview);
  };
  return { control, db, dispatch, queueReview, queueIssue };
}

test('one native COMMENT after duplicate delivery; a lost response is read back, never replayed', async t => {
  const f = fixture(t);
  f.control.lose = true;
  const job = await f.queueReview();
  assert.equal((await f.queueReview()).id, job.id);
  await f.dispatch();
  assert.equal(f.db.get(job.id, repoId)?.state, 'publishing');
  await f.dispatch();
  assert.equal(f.db.get(job.id, repoId)?.result?.reviewId, 15);
  assert.equal((await f.queueReview()).state, 'reviewed');
  assert.equal(f.control.apiWrites.length, 1);
  assert.equal(f.db.claim(Date.now(), 300_000), null);
});

test('unknown publish without a matching receipt remains uncertain and is never replayed', async t => {
  const f = fixture(t);
  f.control.lose = true; f.control.change = 'no-record';
  const job = await f.queueReview();
  await f.dispatch(); await f.dispatch();
  assert.equal((await f.queueReview()).id, job.id);
  assert.equal(f.db.get(job.id, repoId)?.state, 'uncertain');
  assert.equal(f.control.apiWrites.length, 1);
});

for (const change of ['head', 'policy', 'permission', 'non-native', 'evidence'] as const) {
  test('automatic review stays read-only on ' + change, async t => {
    const f = fixture(t);
    if (change === 'non-native') f.control.native = false;
    else if (change === 'evidence') f.control.evidenceChanged = true;
    else f.control.change = change;
    const job = await f.queueReview();
    await f.dispatch();
    assert.equal(f.db.get(job.id, repoId)?.state, change === 'evidence' ? 'no-findings' : 'failed');
    assert.equal(f.control.apiWrites.length, 0);
    if (change === 'non-native') assert.equal(f.control.modelInput, null);
  });
}

for (const fail of [true, false]) {
  test('Issue verification ' + (fail ? 'failure' : 'success') + ' retains a proposal, uses only the approved test entry and never writes a branch', async t => {
    const f = fixture(t);
    f.control.failVerify = fail;
    const job = await f.queueIssue();
    await f.dispatch();
    const result = f.db.get(job.id, repoId);
    assert.equal(result?.state, 'proposal');
    assert.equal(result?.result?.verification?.passed, !fail);
    assert.deepEqual(f.control.verifyRequest.tests, ['approved.test.js']);
    assert.deepEqual(Object.keys(f.control.modelInput.files), ['app.js']);
    assert.equal(result?.reason, fail ? 'VERIFICATION_FAILED' : 'DRAFT_PUBLICATION_UNAVAILABLE');
    assert.equal(f.control.apiWrites.length, 0);
  });
}

test('Issue edits and revoked author permissions stop the queued task', async t => {
  const f = fixture(t);
  const job = await f.queueIssue();
  f.control.change = 'issue';
  await f.dispatch();
  assert.equal(f.db.get(job.id, repoId)?.state, 'failed');
  assert.equal(f.control.verifyRequest, null);
  const another = await f.queueIssue();
  f.control.allow = false; f.control.modelInput = null;
  await f.dispatch();
  assert.equal(f.db.get(another.id, repoId)?.state, 'failed');
  assert.equal(f.control.modelInput, null);
});

for (const scenario of ['confirmed', 'lost-response', 'mismatch'] as const) {
  test('verified draft: ' + scenario, async t => {
    const f = fixture(t);
    f.control.lose = scenario !== 'confirmed';
    const job = await f.queueIssue(true);
    await f.dispatch();
    assert.equal(f.control.apiWrites.length, 1);
    if (f.control.lose) {
      assert.equal(f.db.get(job.id, repoId)?.state, 'publishing');
      f.control.evidenceChanged = scenario === 'mismatch';
      await f.dispatch();
    }
    const read = f.db.get(job.id, repoId);
    assert.equal(read?.state, scenario === 'mismatch' ? 'uncertain' : 'published');
    assert.equal(read?.result?.pullNumber, scenario === 'mismatch' ? undefined : 5);
    assert.equal(f.control.draftReads, f.control.lose ? 1 : 0);
    assert.equal(f.control.apiWrites.length, 1);
    assert.equal(f.db.claim(Date.now(), 300_000), null);
  });
}

for (const scenario of ['unsupported', 'verification-failed', 'policy', 'write-revoked', 'cancelled'] as const) {
  test('draft does not write when ' + scenario, async t => {
    const f = fixture(t);
    f.control.draftNative = scenario !== 'unsupported';
    f.control.failVerify = scenario === 'verification-failed';
    f.control.change = scenario;
    const job = await f.queueIssue(true);
    if (scenario === 'cancelled') {
      assert.equal(f.db.cancel(job.id, repoId, actor.user.id), true);
      assert.equal(f.db.claim(Date.now(), 300_000), null);
    } else await f.dispatch();
    assert.equal(f.db.get(job.id, repoId)?.state, scenario === 'cancelled' ? 'cancelled' :
      scenario === 'policy' || scenario === 'write-revoked' ? 'failed' : 'proposal');
    assert.equal(f.control.apiWrites.length, 0);
  });
}

test('global flags and explicit per-repository credentials are required', () => {
  assert.equal(loadCloudConfig({}, origin), null);
  assert.throws(() => loadCloudConfig({ CLOUD_AGENT_REVIEWS_ENABLED: 'true' }, origin), /HTTPS|persistent/);
});
