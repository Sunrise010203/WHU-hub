// Fresh fictional native instance only. Review POSTs here prepare explicit fixtures, never product writes.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyPrReviewThreads(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, reader: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, unknown> = {}; let complete = false;
  const send = async (suffix: string, actor = owner, body?: unknown, method = body === undefined ? 'GET' : 'POST') => adapter.request<any>('/api/v1' + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const status = async (suffix: string, actor: Identity, method = 'POST') => { const r = await fetch(adapter.config.giteaUrl + '/api/v1' + suffix, { method, headers: { Authorization: `Bearer ${actor.accessToken}` }, redirect: 'error', signal: AbortSignal.timeout(10000) }); await r.body?.cancel(); return r.status; };
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS review threads native: ' + label); };
  try {
    const schema = (await adapter.request<any>('/swagger.v1.json', owner)).data;
    const paths = Object.fromEntries(Object.entries(schema.paths).filter(([p]) => /pulls.*(comments|reviews)/.test(p)));
    const definitions = Object.fromEntries(Object.entries(schema.definitions).filter(([name]) => /Review|Comment/.test(name)));
    writeFileSync(path.join(work, 'pr-thread-schema.json'), JSON.stringify({ paths, definitions }, null, 2));
    const repo = await service.create(owner, { name: 'threads-native', description: 'Disposable submitted review threads', visibility: 'private' }), root = `/repos/${repo.owner}/${repo.name}`;
    await service.setMember(owner, repo, contributor.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    const base = (await send(root + '/branches/main')).data.commit.id;
    await send(root + '/branches', owner, { new_branch_name: 'topic', old_ref_name: base });
    const head = (await send(root + '/contents/review.txt', owner, { branch: 'topic', message: 'Synthetic multiline fixture', content: Buffer.from('first\nsecond\nthird\n').toString('base64') })).data.commit.sha;
    const pull = (await send(root + '/pulls', owner, { title: 'Native submitted threads', body: '', base: 'main', head: 'topic' })).data, pr = root + '/pulls/' + pull.number;
    const review = (await send(pr + '/reviews', contributor, { event: 'COMMENT', commit_id: head, body: 'Explicit submitted review fixture', comments: [{ path: 'review.txt', new_position: 1, old_position: 0, body: 'Submitted first line fixture' }, { path: 'review.txt', new_position: 2, old_position: 0, body: 'Submitted second line fixture' }] })).data;
    assert.equal(review.state, 'COMMENT'); assert.equal(review.comments_count, 2);
    const comments = (await send(pr + `/reviews/${review.id}/comments?page=1&limit=50`)).data;
    assert.ok(Array.isArray(comments)); assert.equal(comments.length, 2);
    observations.commentFields = Object.keys(comments[0]); observations.commentShape = comments[0];
    console.log('Thread comment fields: ' + Object.keys(comments[0]).join(','));
    const pending = (await send(pr + '/reviews', reader, { event: 'PENDING', commit_id: head, body: 'Private unrelated native draft', comments: [{ path: 'review.txt', new_position: 3, old_position: 0, body: 'UNPUBLISHED-THREAD-FIXTURE' }] })).data;
    assert.equal(pending.state, 'PENDING');
    const selected = comments[0].id;
    await step('submitted per-review comments provide bounded native thread fields', async () => {
      assert.ok(Number.isSafeInteger(selected) && selected > 0); assert.equal(comments[0].pull_request_review_id, review.id);
      const page1 = (await send(pr + `/reviews/${review.id}/comments?page=1&limit=1`)).data, page2 = (await send(pr + `/reviews/${review.id}/comments?page=2&limit=1`)).data;
      observations.pagination = { page1: page1.map((v: any) => v.id), page2: page2.map((v: any) => v.id) };
      const byId = (items: any[]) => [...items].sort((a, b) => a.id - b.id);
      assert.deepEqual(byId(page1), byId(comments)); assert.deepEqual(byId(page2), byId(comments)); // Native ignores pagination and does not promise collection ordering; retain every record and field.
    });
    await step('resolve/unresolve changes selected thread without publishing another pending draft', async () => {
      observations.resolveStatus = (await send(root + `/pulls/comments/${selected}/resolve`, owner, undefined, 'POST')).status;
      observations.resolvedComments = (await send(pr + `/reviews/${review.id}/comments?page=1&limit=50`)).data;
      observations.unresolveStatus = (await send(root + `/pulls/comments/${selected}/unresolve`, owner, undefined, 'POST')).status;
      observations.reopenedComments = (await send(pr + `/reviews/${review.id}/comments?page=1&limit=50`)).data;
      assert.equal(observations.resolveStatus, 204); assert.equal(observations.unresolveStatus, 204);
      const resolved = observations.resolvedComments as any[], reopened = observations.reopenedComments as any[];
      assert.equal(resolved.find(c => c.id === selected).resolver.id, owner.user.id);
      assert.equal(resolved.find(c => c.id !== selected).resolver, null);
      assert.ok(reopened.every(c => c.resolver === null));
      const content = (items: any[]) => items.map(({ resolver, updated_at, ...v }) => v).sort((a, b) => a.id - b.id);
      assert.deepEqual(content(resolved), content(comments)); assert.deepEqual(content(reopened), content(comments));
      const after = (await send(pr + '/reviews/' + pending.id, reader)).data; assert.equal(after.state, 'PENDING'); assert.equal(after.comments_count, 1);
    });
    observations.readOnlyResolve = await status(root + `/pulls/comments/${selected}/resolve`, reader);
    if (observations.readOnlyResolve === 200 || observations.readOnlyResolve === 204) await send(root + `/pulls/comments/${selected}/unresolve`, owner, undefined, 'POST');
    await send(root + '/branches', owner, { new_branch_name: 'other', old_ref_name: head });
    const other = (await send(root + '/pulls', owner, { title: 'Other PR identity fixture', body: '', base: 'main', head: 'other' })).data;
    observations.wrongPrReviewGet = await status(root + `/pulls/${other.number}/reviews/${review.id}`, owner, 'GET');
    observations.wrongPrCommentsGet = await status(root + `/pulls/${other.number}/reviews/${review.id}/comments`, owner, 'GET');
    observations.reviewFields = Object.keys(review); observations.reviewShape = review;
    const replies = paths['/repos/{owner}/{repo}/pulls/{index}/comments/{id}/replies']; observations.replyDeclared = !!replies;
    await step('read-only permission and wrong-PR identity behavior recorded, no inferred binding', async () => {
      assert.equal(observations.readOnlyResolve, 403); assert.equal(observations.wrongPrReviewGet, 404); assert.equal(observations.wrongPrCommentsGet, 404);
      console.log('Thread identity observations: ' + JSON.stringify({ readOnlyResolve: observations.readOnlyResolve, wrongPrReviewGet: observations.wrongPrReviewGet, wrongPrCommentsGet: observations.wrongPrCommentsGet }));
    });
    await step('direct private Fork submitted comments resolve independently of source PR module', async () => {
      const accepted = (await send(root + '/forks', contributor, { name: 'threads-native-fork' })).data;
      const fork = await adapter.repo(contributor, accepted.id), source = `/repos/${fork.owner}/${fork.name}`;
      for (let i = 0; i < 40; i++) { try { if ((await send(source + '/branches/main', contributor)).data.commit.id) break; } catch { /* New fixture readiness only. */ } if (i === 39) throw Error('Fork fixture not ready'); await new Promise(r => setTimeout(r, 250)); }
      await send(source + '/contents/fork.txt', contributor, { branch: 'main', message: 'Fork fixture', content: Buffer.from('fork\n').toString('base64') });
      await send(source, contributor, { has_pull_requests: false }, 'PATCH');
      const fp = (await send(root + '/pulls', contributor, { title: 'Fork threads fixture', body: '', base: 'main', head: contributor.user.login + ':main' })).data;
      const fr = (await send(root + `/pulls/${fp.number}/reviews`, owner, { event: 'COMMENT', commit_id: fp.head.sha, body: '', comments: [{ path: 'fork.txt', new_position: 1, old_position: 0, body: 'Submitted Fork comment' }] })).data;
      const fc = (await send(root + `/pulls/${fp.number}/reviews/${fr.id}/comments`)).data; assert.equal(fc.length, fr.comments_count); assert.equal(fc[0].pull_request_review_id, fr.id);
      assert.equal((await send(root + `/pulls/comments/${fc[0].id}/resolve`, owner, undefined, 'POST')).status, 204);
      assert.equal((await send(root + `/pulls/${fp.number}/reviews/${fr.id}/comments`)).data[0].resolver.id, owner.user.id);
      assert.equal((await send(root + `/pulls/comments/${fc[0].id}/unresolve`, owner, undefined, 'POST')).status, 204);
      assert.equal((await send(pr + '/reviews/' + pending.id, reader)).data.state, 'PENDING');
    });
    await step('same-line other review and caller-owned pending draft remain unchanged by exact ID resolution', async () => {
      const another = (await send(pr + '/reviews', contributor, { event: 'COMMENT', commit_id: head, body: '', comments: [{ path: 'review.txt', new_position: 1, old_position: 0, body: 'Separate review same anchor' }] })).data;
      const ownDraft = (await send(pr + '/reviews', owner, { event: 'PENDING', commit_id: head, body: 'Caller private draft', comments: [{ path: 'review.txt', new_position: 1, old_position: 0, body: 'CALLER-PENDING-SAME-ANCHOR' }] })).data;
      assert.equal(ownDraft.state, 'PENDING');
      const otherBefore = (await send(pr + `/reviews/${another.id}/comments`)).data, draftBefore = (await send(pr + `/reviews/${ownDraft.id}/comments`, owner)).data;
      assert.equal((await send(root + `/pulls/comments/${selected}/resolve`, owner, undefined, 'POST')).status, 204);
      observations.sameAnchorAfter = { other: (await send(pr + `/reviews/${another.id}/comments`)).data, draft: (await send(pr + `/reviews/${ownDraft.id}/comments`, owner)).data };
      assert.deepEqual((observations.sameAnchorAfter as any).other, otherBefore); assert.deepEqual((observations.sameAnchorAfter as any).draft, draftBefore);
      assert.equal((await send(pr + `/reviews/${ownDraft.id}`, owner)).data.state, 'PENDING');
      assert.equal((await send(root + `/pulls/comments/${selected}/unresolve`, owner, undefined, 'POST')).status, 204);
      assert.deepEqual((await send(pr + `/reviews/${another.id}/comments`)).data, otherBefore); assert.deepEqual((await send(pr + `/reviews/${ownDraft.id}/comments`, owner)).data, draftBefore);
    });
    complete = true;
    return `PR submitted line comments: ${checks.length} native gates; flat comments and resolve only, no thread-tree/reply claim`;
  } finally { writeFileSync(path.join(work, 'pr-thread-native-report.json'), JSON.stringify({ isolated: true, checks, observations, decision: complete ? 'GO_SUBMITTED_LINE_COMMENTS_AND_RESOLUTION_ONLY' : 'INCOMPLETE', portalOAuth: false, unsupported: ['thread parent/root grouping', 'replies', 'new reviews', 'multiline ranges', 'suggestion apply'] }, null, 2)); }
}
