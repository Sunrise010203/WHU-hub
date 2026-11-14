import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';

export async function prepareCommentSearchFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const repos: Repository[] = [], needle = 'commentneedle-7f2';
  for (const name of ['comment-alpha', 'comment-beta', 'comment-hidden']) { const repo = await service.create(owner, { name, description: '', visibility: 'private' }); repos.push(repo); if (repos.length < 3) await service.setMember(owner, repo, member.user.login, 'read'); }
  const root = (n: number) => `/api/v1/repos/${repos[n].owner}/${repos[n].name}`;
  const send = async (n: number, suffix: string, method = 'GET', body?: unknown) => { const r = await adapter.request<any>(root(n) + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }); return r.data; };
  const issues: any[] = [], comments: any[] = [];
  for (let n = 0; n < 3; n++) { const issue = await send(n, '/issues', 'POST', { title: 'Ordinary discussion ' + n, body: 'No search keyword in title or description' }); issues.push(issue); comments.push(await send(n, `/issues/${issue.number}/comments`, 'POST', { body: `Synthetic ${needle} comment ${n}\r\n中文 <fake>markup</fake>` })); }
  const closed = await send(0, '/issues', 'POST', { title: 'Closed context', body: 'No keyword here' }); const closedComment = await send(0, `/issues/${closed.number}/comments`, 'POST', { body: needle + ' closed comment' }); await send(0, '/issues/' + closed.number, 'PATCH', { state: 'closed' });
  await send(0, '/branches', 'POST', { new_branch_name: 'topic', old_branch_name: 'main' }); await send(0, '/contents/fixture.txt', 'POST', { branch: 'topic', message: 'Synthetic comment fixture', content: Buffer.from('fixture\n').toString('base64') });
  const pull = await send(0, '/pulls', 'POST', { title: 'Pull context', body: 'No keyword here', base: 'main', head: 'topic' }), pullComment = await send(0, `/issues/${pull.number}/comments`, 'POST', { body: needle + ' PR conversation' });
  const unrelated = await send(1, `/issues/${issues[1].number}/comments`, 'POST', { body: 'Unrelated authored conversation' });
  const get = async (suffix: string, actor = member) => { const r = await fetch(adapter.config.giteaUrl + '/api/v1' + suffix, { headers: { Authorization: 'Bearer ' + actor.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null, total: r.headers.get('x-total-count') }; };
  return { repos, issues, comments, closed, closedComment, pull, pullComment, unrelated, needle, root, send, get };
}
export async function verifyCommentSearchGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  try {
    const spec = await fetch(adapter.config.giteaUrl + '/swagger.v1.json').then(r => r.json()); observations.schema = { paths: Object.fromEntries(Object.entries(spec.paths).filter(([p]) => p === '/repos/issues/search' || p.includes('/issues/comments') || p.includes('/issues/{index}/comments'))), definitions: Object.fromEntries(Object.entries(spec.definitions).filter(([name]) => ['Comment', 'Issue', 'PullRequestMeta'].includes(name))) };
    const f = await prepareCommentSearchFixture(adapter, service, owner, member);
    observations.inlineReview = await f.send(0, `/pulls/${f.pull.number}/reviews`, 'POST', { event: 'COMMENT', commit_id: f.pull.head.sha, body: 'Synthetic submitted review summary', comments: [{ path: 'fixture.txt', new_position: 1, old_position: 0, body: 'inline-only-x83' }] });
    observations.inlineReviewComments = await f.send(0, `/pulls/${f.pull.number}/reviews/${observations.inlineReview.id}/comments`); assert.ok(observations.inlineReviewComments.some((r: any) => r.body === 'inline-only-x83'));
    observations.search = {}; for (const type of ['issues', 'pulls', 'all']) observations.search[type] = await f.get(`/repos/issues/search?q=${f.needle}&type=${type}&state=all&page=1&limit=20`);
    observations.pages = []; for (let page = 1; page <= 3; page++) observations.pages.push(await f.get(f.root(0).slice(7) + `/issues/comments?page=${page}&limit=2`));
    observations.repoBeta = await f.get(f.root(1).slice(7) + '/issues/comments?page=1&limit=20'); observations.query = await f.get(f.root(1).slice(7) + `/issues/comments?q=${f.needle}&page=1&limit=20`);
    assert.ok(observations.pages.every((p: any) => p.status === 200)); assert.deepEqual(observations.pages.map((p: any) => p.data.length), [2, 1, 0]);
    const rows = observations.pages.flatMap((p: any) => p.data); assert.deepEqual(rows.map((r: any) => r.id).sort((a: number,b: number) => a-b), [f.comments[0].id, f.closedComment.id, f.pullComment.id].sort((a,b)=>a-b));
    assert.deepEqual(observations.query, observations.repoBeta);
    assert.ok(observations.search.issues.data.some((r: any) => r.id === f.issues[0].id)); assert.ok(observations.search.issues.data.some((r: any) => r.id === f.issues[1].id)); assert.ok(observations.search.issues.data.every((r: any) => !r.title.includes(f.needle) && !r.body.includes(f.needle)));
    observations.comment = await f.get(f.root(0).slice(7) + '/issues/comments/' + f.comments[0].id); assert.equal(observations.comment.status, 200); assert.equal(observations.comment.data.id, f.comments[0].id);
    observations.wrongRepo = await f.get(f.root(1).slice(7) + '/issues/comments/' + f.comments[0].id); observations.wrongIssue = await f.get(f.root(0).slice(7) + '/issues/' + f.pull.number); assert.equal(observations.wrongRepo.status, 404);
    checks.push('actual comment-only keyword search coverage and paginated repo conversation catalog with Issue PR closed-context system-event exclusion recorded');
    await f.send(0, '/issues/comments/' + f.comments[0].id, 'PATCH', { body: f.needle + ' edited' }); observations.edited = await f.get(f.root(0).slice(7) + '/issues/comments/' + f.comments[0].id); assert.equal(observations.edited.data.body, f.needle + ' edited');
    observations.searchAfterOtherReads = await f.get(`/repos/issues/search?q=${f.needle}&type=pulls&state=all&page=1&limit=20`);
    const refs = await f.send(0, '/git/refs'), issueIds = (await f.send(0, '/issues?type=all&state=all')).map((r: any) => r.id); await f.get(f.root(0).slice(7) + '/issues/comments?page=1&limit=20'); assert.deepEqual(await f.send(0, '/git/refs'), refs); assert.deepEqual((await f.send(0, '/issues?type=all&state=all')).map((r: any) => r.id), issueIds); observations.refsAndIssueSetPreserved = true;
    checks.push('comment edits are current, wrong repository comment IDs404 and direct comment GET/read catalog preserve refs and discussion set');
    await f.send(0, '', 'PATCH', { archived: true }); observations.archived = await f.get(f.root(0).slice(7) + '/issues/comments?page=1&limit=20'); await f.send(0, '', 'PATCH', { archived: false }); await f.send(0, '', 'PATCH', { has_issues: false }); observations.disabledIssue = await f.get(f.root(0).slice(7) + '/issues/comments?page=1&limit=20'); observations.disabledIssueDetail = await f.get(f.root(0).slice(7) + '/issues/' + f.issues[0].number); await f.send(0, '', 'PATCH', { has_issues: true }); await f.send(0, '', 'PATCH', { has_pull_requests: false }); observations.disabledPull = await f.get(f.root(0).slice(7) + '/issues/comments?page=1&limit=20'); observations.disabledPullAlias = await f.get(f.root(0).slice(7) + '/issues/' + f.pull.number); await f.send(0, '', 'PATCH', { has_pull_requests: true });
    observations.hidden = await f.get(f.root(2).slice(7) + '/issues/comments?page=1&limit=20'); await service.setMember(owner, f.repos[0], member.user.login, null); observations.revoked = await f.get(f.root(0).slice(7) + '/issues/comments?page=1&limit=20'); observations.revokedComment = await f.get(f.root(0).slice(7) + '/issues/comments/' + f.comments[0].id); assert.equal(observations.hidden.status, 404); assert.equal(observations.revoked.status, 404); assert.equal(observations.revokedComment.status, 404);
    checks.push('native archive per-kind unit behavior and actual hidden or revoked private repository access recorded independently of search results'); completed = true; return `Comment search native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'comment-search-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY', realOAuth: false, productionEnabled: false }, null, 2)); }
}
