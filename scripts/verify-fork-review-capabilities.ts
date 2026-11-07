// Native capability probes use only the fresh disposable harness fixture. No portal writes are enabled.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import { PortalError, type Identity } from '../server/domain';

export async function verifyForkReviewCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, reader: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, unknown> = {};
  let readDecision = 'NO_GO', writeDecision = 'NO_GO';
  const send = async (root: string, suffix: string, actor: Identity, body?: unknown) => adapter.request<any>(root + suffix, actor, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const rootOf = (repo: { owner: string; name: string }) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log(`PASS B Fork reviews: ${name}`); };
  const summary = (r: any) => ({ id: r.id, actorId: r.user?.id, state: r.state, commitSha: r.commit_id, submittedAt: r.submitted_at, updatedAt: r.updated_at, dismissed: r.dismissed, stale: r.stale, official: r.official, commentsCount: r.comments_count });
  const status = async (run: () => Promise<unknown>) => { try { await run(); return 200; } catch (e) { if (e instanceof PortalError) return e.upstreamStatus ?? e.status; throw e; } };
  const valid = (r: any) => {
    assert.ok(Number.isSafeInteger(r.id) && r.id > 0); assert.ok(Number.isSafeInteger(r.user?.id) && r.user.id > 0); assert.equal(typeof r.user.login, 'string');
    assert.ok(['COMMENT', 'APPROVED', 'REQUEST_CHANGES'].includes(r.state)); assert.match(r.commit_id, /^[a-f0-9]{40}$/);
    for (const k of ['dismissed', 'stale', 'official']) assert.equal(typeof r[k], 'boolean');
    assert.ok(Number.isSafeInteger(r.comments_count) && r.comments_count >= 0);
    for (const k of ['submitted_at', 'updated_at']) assert.ok(typeof r[k] === 'string' && Number.isFinite(Date.parse(r[k])));
  };
  try {
    observations.version = (await send('', '/api/v1/version', owner)).data.version;
    const schema = (await send('', '/swagger.v1.json', owner)).data;
    await step('current native schema declares review lifecycle fields and POST200', async () => {
      const p = schema.paths['/repos/{owner}/{repo}/pulls/{index}/reviews']; assert.ok(p.get && p.post.responses['200']);
      for (const k of ['dismissed', 'stale', 'official', 'comments_count', 'updated_at']) assert.ok(schema.definitions.PullReview.properties[k]);
    });
    const repo = await service.create(owner, { name: 'isolated-review-native', description: 'Disposable review capability', visibility: 'private' }), root = rootOf(repo);
    await service.setMember(owner, repo, contributor.user.login, 'read'); await service.setMember(owner, repo, reader.user.login, 'read');
    const fork = await adapter.repo(contributor, (await send(root, '/forks', contributor, { name: 'isolated-review-source' })).data.id), source = rootOf(fork);
    for (let i = 0; i < 40; i++) { if (await status(() => send(source, '/branches/main', contributor)) === 200) break; await new Promise(resolve => setTimeout(resolve, 250)); }
    const change = (await send(source, '/contents/contribution.txt', contributor, { branch: 'main', message: 'Review fixture', content: Buffer.from('review line sentinel\n').toString('base64') })).data;
    const pull = (await send(root, '/pulls', contributor, { title: 'Review capability', base: 'main', head: `${fork.owner}:main`, allow_maintainer_edit: false })).data;
    const reviews = `/pulls/${pull.number}/reviews`, head = change.commit.sha;
    observations.fixture = { repoId: repo.id, forkId: fork.id, pullNumber: pull.number, baseSha: pull.base.sha, headSha: head };
    await service.setMember(contributor, fork, owner.user.login, 'read'); await service.setMember(contributor, fork, reader.user.login, 'read');
    const create = async (actor: Identity, event: string, body: string, commit = head, extra = {}) => {
      const r = await send(root, reviews, actor, { event, body, commit_id: commit, ...extra }); assert.equal(r.status, 200); return r.data;
    };
    const approved = await create(owner, 'APPROVED', 'Approval fixture');
    await step('submitted events preserve explicit head and complete native lifecycle fields', async () => {
      const changes = await create(owner, 'REQUEST_CHANGES', 'Changes fixture'), comment = await create(reader, 'COMMENT', 'Read-only comment fixture');
      for (const r of [approved, changes, comment]) { valid(r); assert.equal(r.commit_id, head); }
      observations.initial = [approved, changes, comment].map(summary);
      observations.authorSelfApproveStatus = await status(() => create(contributor, 'APPROVED', 'Author fixture'));
      observations.readerApproveStatus = await status(() => create(reader, 'APPROVED', 'Read-only approval fixture'));
    });
    await step('native review detail is scoped to its PR rather than just a review ID', async () => {
      await send(source, '/branches', contributor, { new_branch_name: 'second', old_branch_name: 'main' });
      await send(source, '/contents/second.txt', contributor, { branch: 'second', message: 'Other PR', content: Buffer.from('other PR\n').toString('base64') });
      const second = (await send(root, '/pulls', contributor, { title: 'Other review PR', base: 'main', head: `${fork.owner}:second`, allow_maintainer_edit: false })).data;
      const correct = (await send(root, `${reviews}/${approved.id}`, reader)).data; assert.equal(correct.id, approved.id);
      const wrong = await status(() => send(root, `/pulls/${second.number}/reviews/${approved.id}`, reader)); observations.wrongPullDetailStatus = wrong;
      assert.equal(wrong, 404, 'review detail must not allow another PR index');
    });
    await step('dismiss/undismiss are observed flags and do not replace the original event or commit', async () => {
      const dismissed = (await send(root, `${reviews}/${approved.id}/dismissals`, owner, { message: 'Disposable dismissal' })).data;
      const restored = (await send(root, `${reviews}/${approved.id}/undismissals`, owner, {})).data;
      valid(dismissed); valid(restored); assert.equal(dismissed.dismissed, true); assert.equal(restored.dismissed, false);
      assert.equal(dismissed.state, 'APPROVED'); assert.equal(restored.commit_id, head);
      observations.lifecycle = [dismissed, restored].map(summary);
    });
    await step('twenty-item native pagination includes read-only users and has no silent cap in the fixture', async () => {
      for (let i = 0; i < 21; i++) await create(owner, 'COMMENT', `Pagination fixture ${i}`);
      const first = (await send(root, `${reviews}?page=1&limit=20`, reader)).data, next = (await send(root, `${reviews}?page=2&limit=20`, reader)).data;
      assert.equal(first.length, 20); assert.ok(next.length > 0 && next.length <= 20); for (const r of [...first, ...next]) valid(r);
      assert.equal(new Set([...first, ...next].map(r => r.id)).size, first.length + next.length);
      observations.pagination = { first: first.length, second: next.length };
    });
    await step('new head retains historical commit IDs; stale/official are observations, not inferred approval counts', async () => {
      const next = (await send(source, '/contents/later.txt', contributor, { branch: 'main', message: 'New review head', content: Buffer.from('later\n').toString('base64') })).data;
      const old = (await send(root, `${reviews}/${approved.id}`, owner)).data; valid(old); assert.equal(old.commit_id, head);
      const latest = (await send(root, `/pulls/${pull.number}`, owner)).data; assert.equal(latest.head.sha, next.commit.sha);
      const oldCommit = await create(owner, 'COMMENT', 'Explicit prior head fixture', head); assert.equal(oldCommit.commit_id, head);
      observations.movedHead = { currentHead: latest.head.sha, oldReview: summary(old), explicitOldCommitReview: summary(oldCommit) };
    });
    await step('pending reviews are distinguishable; existing line draft is tested before any portal write decision', async () => {
      const pending = await create(contributor, 'PENDING', 'Private pending fixture', head, { comments: [{ path: 'contribution.txt', new_position: 1, old_position: 0, body: 'HIDDEN-LINE-DRAFT-SENTINEL' }] });
      assert.equal(pending.state, 'PENDING'); assert.equal(pending.comments_count, 1);
      const list = (await send(root, `${reviews}?page=2&limit=20`, contributor)).data;
      observations.pendingVisibleToAuthor = list.some((r: any) => r.id === pending.id && r.state === 'PENDING');
      const created = await create(contributor, 'COMMENT', 'Explicit create while draft exists', head);
      const after = (await send(root, `${reviews}/${pending.id}`, contributor)).data;
      observations.draftIsolation = { pendingBefore: summary(pending), created: summary(created), pendingAfter: summary(after), reusedId: created.id === pending.id, hiddenCommentsPublished: after.state !== 'PENDING' && after.comments_count > 0 };
      observations.writeReason = created.id === pending.id || created.comments_count > 0 || after.state !== 'PENDING'
        ? 'NO_GO: native create reused/submitted an existing pending review or its unseen line comments.'
        : 'NO_GO: fixture did not show reuse, but atomic isolation from concurrently created native drafts is not established; no portal write implementation.';
    });
    await step('revocation denies next native list while the retained source Fork is not deleted', async () => {
      await service.setMember(owner, repo, reader.user.login, null); assert.equal(await status(() => send(root, reviews, reader)), 404);
      assert.equal((await adapter.repo(contributor, fork.id)).id, fork.id);
    });
    readDecision = 'GO';
    return `B Fork reviews: ${checks.length} native capability checks; read=${readDecision}, write=${writeDecision} (no portal review writes)`;
  } finally {
    writeFileSync(path.join(work, 'b-fork-review-capabilities.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, readDecision, writeDecision, checks, observations, modelOrRunnerUsed: false, scope: 'Fresh native fixture only; NOT portal/OAuth acceptance' }, null, 2));
  }
}
