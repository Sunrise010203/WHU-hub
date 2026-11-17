// Disposable native prerequisite, not a portal write or OAuth acceptance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';

export async function verifyForkReviewIsolationGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, peer: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const native = async (r: Repository, suffix: string, actor: Identity, body?: unknown) => (await adapter.request<any>(root(r) + suffix, actor, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).data;
  const attempt = async (r: Repository, suffix: string, actor: Identity, body: unknown) => {
    const response = await fetch(adapter.config.giteaUrl + root(r) + suffix, { method: 'POST', headers: { Authorization: 'Bearer ' + actor.accessToken, 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(10000) });
    const bytes = await response.arrayBuffer(); assert.ok(bytes.byteLength <= 4 * 1024 * 1024);
    return { status: response.status, data: response.ok ? JSON.parse(Buffer.from(bytes).toString('utf8')) : undefined };
  };
  const summary = (r: any) => ({ id: r.id, actorId: r.user?.id, state: r.state, commitSha: r.commit_id, commentsCount: r.comments_count, stale: r.stale, official: r.official });
  const step = async (label: string, run: () => Promise<void>) => { await run(); checks.push(label); console.log('PASS review isolation observation: ' + label); };
  try {
    observations.version = (await adapter.request<any>('/api/v1/version', owner)).data.version;
    const schema = (await adapter.request<any>('/swagger.v1.json', owner)).data;
    assert.ok(schema.paths['/repos/{owner}/{repo}/pulls/{index}/reviews/{id}'].post);
    observations.submitFields = Object.keys(schema.definitions.SubmitPullReviewOptions.properties).sort();
    const target = await service.create(owner, { name: 'review-isolation-target', description: 'Disposable explicit review ID probe', visibility: 'private' });
    await service.setMember(owner, target, contributor.user.login, 'read'); await service.setMember(owner, target, peer.user.login, 'write');
    const accepted = await native(target, '/forks', contributor, { name: 'review-isolation-source' });
    let fork = await adapter.repo(contributor, accepted.id);
    for (let n = 0; n < 40 && fork.empty; n++) { await new Promise(r => setTimeout(r, 250)); fork = await adapter.repo(contributor, accepted.id); }
    assert.equal(fork.empty, false); assert.equal(fork.parentId, target.id);
    await service.setMember(contributor, fork, owner.user.login, 'read'); await service.setMember(contributor, fork, peer.user.login, 'read');
    const content = (branch: string, text: string) => ({ branch, message: 'Synthetic review change', content: Buffer.from(text).toString('base64') });
    const firstHead = (await native(fork, '/contents/review.txt', contributor, content('main', 'SYNTHETIC-REVIEW-LINE\n'))).commit.sha;
    const first = await native(target, '/pulls', contributor, { title: 'Existing hidden draft isolation', base: 'main', head: `${fork.owner}:main`, allow_maintainer_edit: false });
    await native(fork, '/branches', contributor, { new_branch_name: 'second', old_branch_name: 'main' });
    const secondHead = (await native(fork, '/contents/second.txt', contributor, content('second', 'SECOND-SYNTHETIC-LINE\n'))).commit.sha;
    const second = await native(target, '/pulls', contributor, { title: 'Clean explicit review ID', base: 'main', head: `${fork.owner}:second`, allow_maintainer_edit: false });
    const reviews = (number: number) => `/pulls/${number}/reviews`;
    const draftBody = (commit: string, body: string, comments: unknown[] = []) => ({ event: 'PENDING', commit_id: commit, body, comments });
    observations.context = { targetRepoId: target.id, forkRepoId: fork.id, firstPull: first.number, secondPull: second.number, firstHead, secondHead, reviewerIsPullAuthor: owner.user.id === contributor.user.id };
    assert.notEqual(owner.user.id, contributor.user.id);

    const hidden = await native(target, reviews(first.number), owner, draftBody(firstHead, 'SYNTHETIC-OLD-HIDDEN-BODY', [{ path: 'review.txt', old_position: 0, new_position: 1, body: 'SYNTHETIC-OLD-HIDDEN-LINE' }]));
    assert.equal(hidden.state, 'PENDING'); assert.equal(hidden.comments_count, 1);
    const hiddenBefore = await native(target, `${reviews(first.number)}/${hidden.id}`, owner);
    const hiddenLinesBefore = await native(target, `${reviews(first.number)}/${hidden.id}/comments`, owner);
    let candidate: any;
    await step('PENDING creation with an existing hidden line draft records actual ID reuse and prior draft mutation', async () => {
      candidate = await native(target, reviews(first.number), owner, draftBody(firstHead, 'SYNTHETIC-NEW-EXPLICIT-BODY'));
      const after = await native(target, `${reviews(first.number)}/${hidden.id}`, owner), linesAfter = await native(target, `${reviews(first.number)}/${hidden.id}/comments`, owner);
      observations.pendingCreation = { before: summary(hiddenBefore), candidate: summary(candidate), after: summary(after), distinctId: candidate.id !== hidden.id, oldBodyUnchanged: hiddenBefore.body === after.body, oldLinesUnchanged: JSON.stringify(hiddenLinesBefore) === JSON.stringify(linesAfter) };
      assert.equal(candidate.state, 'PENDING');
    });
    await step('explicit candidate ID submit observes whether the old unseen line becomes published', async () => {
      const result = await attempt(target, `${reviews(first.number)}/${candidate.id}`, owner, { event: 'COMMENT', body: 'SYNTHETIC-EXPLICIT-SUBMIT' });
      assert.equal(result.status, 200);
      const after = await native(target, `${reviews(first.number)}/${hidden.id}`, owner), lines = await native(target, `${reviews(first.number)}/${hidden.id}/comments`, owner);
      observations.hiddenPublication = { submitted: summary(result.data), oldAfter: summary(after), hiddenLinePublished: after.state !== 'PENDING' && lines.some((c: any) => c.body === 'SYNTHETIC-OLD-HIDDEN-LINE') };
    });
    await step('clean explicit ID enforces PR and actor provenance before a correct submit', async () => {
      const clean = await native(target, reviews(second.number), owner, draftBody(secondHead, 'SYNTHETIC-CLEAN-DRAFT'));
      assert.equal(clean.state, 'PENDING'); assert.equal(clean.commit_id, secondHead); assert.equal(clean.comments_count, 0);
      const wrongPull = await attempt(target, `${reviews(first.number)}/${clean.id}`, owner, { event: 'COMMENT', body: 'WRONG-PR' });
      const wrongActor = await attempt(target, `${reviews(second.number)}/${clean.id}`, peer, { event: 'COMMENT', body: 'WRONG-ACTOR' });
      const afterWrong = await native(target, `${reviews(second.number)}/${clean.id}`, owner);
      assert.equal(wrongPull.status, 404); assert.ok([403, 404].includes(wrongActor.status)); assert.equal(afterWrong.state, 'PENDING'); assert.equal(afterWrong.body, clean.body);
      const submitted = await attempt(target, `${reviews(second.number)}/${clean.id}`, owner, { event: 'COMMENT', body: 'SYNTHETIC-CLEAN-SUBMIT' });
      assert.equal(submitted.status, 200); assert.equal(submitted.data.id, clean.id); assert.equal(submitted.data.commit_id, secondHead); assert.equal(submitted.data.comments_count, 0);
      const repeat = await attempt(target, `${reviews(second.number)}/${clean.id}`, owner, { event: 'COMMENT', body: 'SYNTHETIC-REPEAT' });
      const afterRepeat = await native(target, `${reviews(second.number)}/${clean.id}`, owner);
      observations.cleanSubmit = { submitted: summary(submitted.data), wrongPullStatus: wrongPull.status, wrongActorStatus: wrongActor.status, repeatStatus: repeat.status, repeatChangedBody: afterRepeat.body !== submitted.data.body };
    });
    let concurrentCandidate: any;
    await step('same-actor concurrent PENDING creation observes native isolation without a process lock', async () => {
      const results = await Promise.all([attempt(target, reviews(second.number), owner, draftBody(secondHead, 'SYNTHETIC-CONCURRENT-A')), attempt(target, reviews(second.number), owner, draftBody(secondHead, 'SYNTHETIC-CONCURRENT-B'))]);
      const accepted = results.filter(r => r.status === 200).map(r => r.data);
      assert.ok(accepted.length > 0);
      concurrentCandidate = accepted[0];
      observations.concurrentDrafts = { statuses: results.map(r => r.status), accepted: accepted.map(summary), distinctAcceptedIds: new Set(accepted.map(r => r.id)).size === accepted.length };
    });
    await step('a hidden line added after candidate creation is observed at explicit ID submit without client confirmation', async () => {
      assert.equal(concurrentCandidate.comments_count, 0);
      const injected = await native(target, reviews(second.number), owner, draftBody(secondHead, 'SYNTHETIC-LATE-DRAFT', [{ path: 'second.txt', old_position: 0, new_position: 1, body: 'SYNTHETIC-LATE-HIDDEN-LINE' }]));
      const submitted = await attempt(target, `${reviews(second.number)}/${concurrentCandidate.id}`, owner, { event: 'COMMENT', body: 'SYNTHETIC-ORIGINAL-INTENT' });
      assert.equal(submitted.status, 200);
      const after = await native(target, `${reviews(second.number)}/${concurrentCandidate.id}`, owner), lines = await native(target, `${reviews(second.number)}/${concurrentCandidate.id}/comments`, owner);
      observations.lateDraft = { selected: summary(concurrentCandidate), injected: summary(injected), submitted: summary(after), hiddenLinePublished: after.state !== 'PENDING' && lines.some((c: any) => c.body === 'SYNTHETIC-LATE-HIDDEN-LINE') };
    });
    await step('explicit submit after source head advance records original review head and native stale flags', async () => {
      const pending = await native(target, reviews(second.number), peer, draftBody(secondHead, 'SYNTHETIC-PRIOR-HEAD'));
      const latestHead = (await native(fork, '/contents/later.txt', contributor, content('second', 'LATER-SYNTHETIC-LINE\n'))).commit.sha;
      const pull = await native(target, `/pulls/${second.number}`, owner); assert.equal(pull.head.sha, latestHead); assert.notEqual(latestHead, secondHead);
      const result = await attempt(target, `${reviews(second.number)}/${pending.id}`, peer, { event: 'APPROVED', body: 'SYNTHETIC-OLD-HEAD-SUBMIT' });
      const after = await native(target, `${reviews(second.number)}/${pending.id}`, peer);
      observations.headAdvance = { pendingBefore: summary(pending), selectedHead: secondHead, latestHead, submitStatus: result.status, after: summary(after), actualCurrentHead: (await native(target, `/pulls/${second.number}`, owner)).head.sha, headPreserved: after.commit_id === secondHead };
    });
    await step('an undeclared commit_id cannot be assumed to make explicit ID submission compare-and-swap', async () => {
      const priorHead = (await native(target, `/pulls/${second.number}`, owner)).head.sha;
      const pending = await native(target, reviews(second.number), peer, draftBody(priorHead, 'SYNTHETIC-EXPECTED-HEAD'));
      const latestHead = (await native(fork, '/contents/last.txt', contributor, content('second', 'LAST-SYNTHETIC-LINE\n'))).commit.sha;
      assert.equal((await native(target, `/pulls/${second.number}`, owner)).head.sha, latestHead);
      const submitted = await attempt(target, `${reviews(second.number)}/${pending.id}`, peer, { event: 'APPROVED', body: 'SYNTHETIC-EXPLICIT-PRIOR-HEAD', commit_id: priorHead });
      const after = await native(target, `${reviews(second.number)}/${pending.id}`, peer);
      observations.undeclaredCommit = { pendingBefore: summary(pending), suppliedCommitSha: priorHead, latestHead, submitStatus: submitted.status, after: summary(after), headPreserved: after.commit_id === priorHead, commitFieldDeclared: observations.submitFields.includes('commit_id') };
    });
    const isolation = observations.pendingCreation.distinctId && observations.pendingCreation.oldBodyUnchanged && observations.pendingCreation.oldLinesUnchanged && !observations.hiddenPublication.hiddenLinePublished && observations.concurrentDrafts.distinctAcceptedIds && !observations.lateDraft.hiddenLinePublished && observations.headAdvance.headPreserved && observations.undeclaredCommit.headPreserved;
    observations.decision = isolation ? 'REQUIRES_FURTHER_HEAD_ATOMICITY_PROOF' : 'NO_GO';
    completed = true;
    return `Review explicit ID: ${checks.length} native observation groups; write=${observations.decision}; NOT product acceptance`;
  } finally {
    writeFileSync(path.join(work, 'fork-review-isolation-native.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: false, completed, checks, observations, productWriteEnabled: false, scope: 'DISPOSABLE_NATIVE_PAT_PREREQUISITE_ONLY' }, null, 2));
  }
}
