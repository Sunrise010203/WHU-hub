// Native observations in a disposable fictional instance, never product writes.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyPrThreadReplyGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const send = async (url: string, actor: Identity = owner, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>('/api/v1' + url, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const attempt = async (url: string, actor: Identity, body: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + '/api/v1' + url, { method: 'POST', headers: { Authorization: 'Bearer ' + actor.accessToken, 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(10000) });
    const bytes = await r.arrayBuffer(); assert.ok(bytes.byteLength <= 4 * 1024 * 1024);
    return { status: r.status, data: r.ok ? JSON.parse(Buffer.from(bytes).toString('utf8')) : undefined };
  };
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('OBSERVED thread reply: ' + label); };
  try {
    observations.version = (await send('/version')).version;
    const schema = (await adapter.request<any>('/swagger.v1.json', owner)).data;
    observations.contract = {
      replyDeclared: !!schema.paths['/repos/{owner}/{repo}/pulls/{index}/comments/{id}/replies']?.post,
      createCommentFields: Object.keys(schema.definitions.CreatePullReviewComment.properties).sort(),
      returnedCommentFields: Object.keys(schema.definitions.PullReviewComment.properties).sort(),
      suggestionPaths: Object.keys(schema.paths).filter(p => /suggest/i.test(p))
    };
    assert.equal(observations.contract.replyDeclared, true);
    const repo = await service.create(owner, { name: 'r01-thread-reply-native', description: 'Disposable reply isolation and anchor observations', visibility: 'private' });
    await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    const root = `/repos/${repo.owner}/${repo.name}`;
    await send(root + '/branches', owner, { new_branch_name: 'topic', old_branch_name: 'main' });
    const head = (await send(root + '/contents/review.txt', writer, { branch: 'topic', message: 'Synthetic thread lines', content: Buffer.from('first\nsecond\nthird\n').toString('base64') })).commit.sha;
    const pull = await send(root + '/pulls', writer, { title: 'Explicit thread reply native probe', head: 'topic', base: 'main' }), pr = root + '/pulls/' + pull.number;
    const submitted = await send(pr + '/reviews', owner, { event: 'COMMENT', commit_id: head, body: 'Synthetic root review', comments: [{ path: 'review.txt', old_position: 0, new_position: 2, body: '```suggestion\nreplacement\n```' }, { path: 'review.txt', old_position: 0, new_position: 2, body: 'SYNTHETIC-SEPARATE-ROOT-SAME-ANCHOR' }] });
    assert.equal(submitted.state, 'COMMENT'); assert.equal(submitted.comments_count, 2);
    const list = (id: number, actor = owner) => send(pr + `/reviews/${id}/comments`, actor);
    const roots = await list(submitted.id); assert.equal(roots.length, 2);
    const selected = roots.find((c: any) => c.body.startsWith('```suggestion')), otherRoot = roots.find((c: any) => c.id !== selected?.id); assert.ok(selected && otherRoot);
    observations.roots = roots;
    const pending = await send(pr + '/reviews', writer, { event: 'PENDING', commit_id: head, body: 'SYNTHETIC-PRIVATE-DRAFT', comments: [{ path: 'review.txt', old_position: 0, new_position: 1, body: 'SYNTHETIC-UNCONFIRMED-HIDDEN-LINE' }] });
    const before = { review: await send(pr + '/reviews/' + pending.id, writer), lines: await list(pending.id, writer) };
    assert.equal(before.review.state, 'PENDING'); assert.equal(before.lines.length, 1);
    let reply: any;
    await step('replies to two same-anchor roots record exact membership and existing caller draft isolation', async () => {
      const result = await attempt(pr + `/comments/${selected.id}/replies`, writer, { body: 'SYNTHETIC-EXPLICIT-REPLY' });
      observations.secondRootReply = await attempt(pr + `/comments/${otherRoot.id}/replies`, writer, { body: 'SYNTHETIC-OTHER-ROOT-REPLY' });
      const after = { review: await send(pr + '/reviews/' + pending.id, writer), lines: await list(pending.id, writer) };
      reply = result.data;
      observations.reply = { ...result, pendingUnchanged: JSON.stringify(before) === JSON.stringify(after), pendingAfter: after, rootReviewAfter: await list(submitted.id) };
    });
    await step('reply-to-reply records whether a durable parent or root identity is exposed', async () => {
      if (!reply?.id) { observations.nestedReply = { skipped: 'Initial native reply not accepted' }; return; }
      const nested = await attempt(pr + `/comments/${reply.id}/replies`, owner, { body: 'SYNTHETIC-NESTED-REPLY' });
      observations.nestedReply = nested;
      observations.replyReviewComments = await list(reply.pull_request_review_id);
      if (nested.data?.pull_request_review_id && nested.data.pull_request_review_id !== reply.pull_request_review_id) observations.nestedReviewComments = await list(nested.data.pull_request_review_id);
    });
    await step('wrong-PR target and read-only actor replies are observed independently', async () => {
      await send(root + '/branches', owner, { new_branch_name: 'other', old_branch_name: 'topic' });
      const other = await send(root + '/pulls', writer, { title: 'Wrong PR boundary', head: 'other', base: 'main' });
      observations.wrongPullReply = await attempt(root + `/pulls/${other.number}/comments/${selected.id}/replies`, owner, { body: 'SYNTHETIC-WRONG-PR' });
      observations.readOnlyReply = await attempt(pr + `/comments/${selected.id}/replies`, reader, { body: 'SYNTHETIC-READ-MEMBER-REPLY' });
    });
    await step('resolving one root records actual reply propagation without guessing a thread tree', async () => {
      await adapter.request('/api/v1' + root + `/pulls/comments/${selected.id}/resolve`, owner, { method: 'POST' });
      observations.resolution = { rootReview: await list(submitted.id), replyReview: reply?.pull_request_review_id ? await list(reply.pull_request_review_id) : null, pending: await send(pr + '/reviews/' + pending.id, writer) };
    });
    await step('source advancement preserves actual historical anchors and does not apply suggestion text', async () => {
      const old = await send(root + '/contents/review.txt?ref=topic', writer);
      const next = await send(root + '/contents/review.txt', writer, { branch: 'topic', sha: old.sha, message: 'Move synthetic anchor', content: Buffer.from('inserted\nfirst\nsecond\nthird\n').toString('base64') }, 'PUT');
      const current = await send(root + '/contents/review.txt?ref=topic', writer);
      assert.equal(Buffer.from(current.content.replace(/\s/g, ''), 'base64').toString(), 'inserted\nfirst\nsecond\nthird\n');
      observations.anchorAdvance = { originalHead: head, currentHead: next.commit.sha, rootReview: await list(submitted.id), replyReview: reply?.pull_request_review_id ? await list(reply.pull_request_review_id) : null, suggestionApplied: false };
      observations.finalRefs = await send(root + '/git/refs');
    });
    completed = true;
    observations.actualReplyFields = reply ? Object.keys(reply).sort() : [];
    observations.decision = 'FULL_THREADS_MULTILINE_SUGGESTION_NOT_PROVEN';
    return `R01.3 thread replies: ${checks.length} native observation groups; NOT product acceptance or full thread/suggestion delivery`;
  } finally { writeFileSync(path.join(work, 'pr-thread-reply-native.json'), JSON.stringify({ completed, isolated: true, realOAuth: false, checks, observations, productWritesAdded: false }, null, 2)); }
}
