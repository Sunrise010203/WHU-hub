import { createHash } from 'node:crypto';
import type { Repository, User } from '../shared/contracts';
import type { ReviewerContext } from '../shared/pr-reviewer-requests';
import type { ReviewComments, ReviewLineComment, ReviewResolution } from '../shared/pr-review-comments';
import type { GiteaAdapter } from './gitea';
import { mapPull } from './collaboration';
import { missing, PortalError, validCommit, validPath, type Identity } from './domain';
import { newName } from './refs';
import { writeFlag } from './management-auth';
import { forkReadAuthority } from './fork-read-authority';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type ResolutionAudit = (event: string, repo: number, actor: number, head: string, detail: string) => void;
const invalid = () => new PortalError(400, 'INVALID_REVIEW_COMMENTS', '请核对PR、审核及评论ID、完整双SHA、版本与明确确认。');
const bad = () => new PortalError(502, 'INVALID_REVIEW_COMMENT_RESPONSE', '代码服务未返回完整有效的已提交行评论。');
const stale = () => new PortalError(409, 'STALE_REVIEW_COMMENTS', 'PR或已提交评论已变化，请刷新后确认。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_REVIEW_COMMENTS', '仅支持开放PR的已提交行评论及真实父链内个人Fork，不读取草稿或推断线程树。');
const limit = () => new PortalError(413, 'REVIEW_COMMENT_LIMIT', '行评论集合超过完整核对预算。');
const positive = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0;
const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
const repoKey = (r: Repository) => JSON.stringify([r.id, r.ownerId, r.owner, r.name, r.visibility, r.fork, r.parentId]);
export function reviewCommentId(raw: unknown): number {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !positive(Number(raw))) throw invalid(); return Number(raw);
}
function fields(raw: unknown, keys: string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || Object.keys(raw).some(k => !keys.includes(k))) throw invalid(); return raw as Record<string, unknown>;
}
export function reviewCommentFlags(env: NodeJS.ProcessEnv) {
  const read = writeFlag(env, 'WEB_PR_REVIEW_COMMENTS_ENABLED'), write = writeFlag(env, 'WEB_PR_REVIEW_RESOLUTION_ENABLED');
  if (write && !read) throw Error('WEB_PR_REVIEW_RESOLUTION_ENABLED requires WEB_PR_REVIEW_COMMENTS_ENABLED=true'); return { read, write };
}
export function validateCommentQuery(raw: unknown) {
  const v = fields(raw, ['headRepoId', 'base', 'head']);
  try { return { headRepoId: reviewCommentId(v.headRepoId), base: validCommit(v.base), head: validCommit(v.head) }; } catch { throw invalid(); }
}
export function validateResolution(raw: unknown): ReviewResolution {
  const v = fields(raw, ['headRepoId', 'base', 'head', 'action', 'expectedRevision', 'confirm', 'nonAtomic']);
  if (!positive(v.headRepoId) || v.action !== 'resolve' && v.action !== 'unresolve' || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true) throw invalid();
  try { return { ...v, base: validCommit(v.base), head: validCommit(v.head) } as unknown as ReviewResolution; } catch { throw invalid(); }
}
function person(v: any): User {
  if (!v || !positive(v.id) || typeof v.login !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(v.login) || v.full_name != null && (typeof v.full_name !== 'string' || v.full_name.length > 200 || /[\x00-\x1f\x7f]/.test(v.full_name))) throw bad();
  return { id: v.id, login: v.login, name: v.full_name || v.login };
}
function text(v: unknown, max: number): string {
  if (typeof v !== 'string' || v.length > max || v.includes('\0')) throw bad(); return v;
}
function timestamp(v: unknown): string {
  if (typeof v !== 'string' || v.length > 40 || !/^\d{4}-\d\d-\d\dT/.test(v) || !Number.isFinite(Date.parse(v))) throw bad(); return v;
}
function review(raw: any, id: number): ReviewComments['review'] {
  if (!raw || raw.id !== id) throw bad();
  if (!['COMMENT', 'APPROVED', 'REQUEST_CHANGES'].includes(raw.state)) throw unsupported();
  if (!Number.isSafeInteger(raw.comments_count) || raw.comments_count < 0 || typeof raw.stale !== 'boolean' || typeof raw.dismissed !== 'boolean') throw bad();
  if (raw.comments_count > 100) throw limit();
  try { return { id, state: raw.state, author: person(raw.user), commitSha: validCommit(raw.commit_id), stale: raw.stale, dismissed: raw.dismissed }; } catch (e) { if (e instanceof PortalError && e.status === 502) throw e; throw bad(); }
}
function comment(raw: any, id: number): ReviewLineComment {
  if (!raw || !positive(raw.id) || raw.pull_request_review_id !== id || !Object.hasOwn(raw, 'resolver') || !Number.isSafeInteger(raw.position) || raw.position < 0 || !Number.isSafeInteger(raw.original_position) || raw.original_position < 0) throw bad();
  try {
    return { id: raw.id, reviewId: id, body: text(raw.body, 65536), author: person(raw.user), resolver: raw.resolver === null ? null : person(raw.resolver), resolved: raw.resolver !== null,
      createdAt: timestamp(raw.created_at), updatedAt: timestamp(raw.updated_at),
      anchor: { path: validPath(raw.path, false), commitSha: validCommit(raw.commit_id), originalCommitSha: raw.original_commit_id === '' ? '' : validCommit(raw.original_commit_id), position: raw.position, originalPosition: raw.original_position, diffHunk: text(raw.diff_hunk, 65536) } };
  } catch { throw bad(); }
}
const snapshotKey = (r: Omit<ReviewComments, 'revision'>) => JSON.stringify({ context: r.context, review: r.review, items: [...r.items].sort((a, b) => a.id - b.id) });

async function open(adapter: GiteaAdapter, id: number, number: number, reviewId: number, input: { headRepoId: number; base: string; head: string }, access: Access, write = false) {
  if (![id, number, reviewId].every(positive)) throw invalid();
  let sourceOwner: { id: number; ownerId: number; owner: string } | undefined;
  const scopedAccess: Access = async rid => { const value = await access(rid); if (sourceOwner?.id === rid && (value.repo.ownerId !== sourceOwner.ownerId || value.repo.owner !== sourceOwner.owner)) throw missing(); return value; };
  const authority = await forkReadAuthority(adapter, id, scopedAccess, { bad, stale }), first = authority.initial, identity = authority.identity, actorId = identity.user.id, login = identity.user.login;
  const authorized = async (repoId: number) => {
    const r = await authority.read(repoId);
    if (r.empty !== false || r.archived || repoId === id && r.pullsEnabled !== true) throw unsupported();
    if (repoId === id && write && !r.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '解决行评论需要目标仓库写入权限。');
    return r;
  };
  const send = async (suffix: string) => { await authority.fresh(); const r = await adapter.request<any>(suffix, identity); await authority.fresh(); if (r.status !== 200) throw bad(); return r.data; };
  let stable: string | undefined;
  const load = async () => {
    const target = await authorized(id), rawPull = await send(root(target) + '/pulls/' + number), pr = mapPull(rawPull);
    if (!positive(rawPull.id)) throw bad();
    if (pr.number !== number || pr.baseRepoId !== id) throw bad();
    if (pr.headRepoId !== id) sourceOwner = { id: pr.headRepoId, ownerId: pr.author.id, owner: pr.author.login };
    const source = pr.headRepoId === id ? target : await authorized(pr.headRepoId);
    if (source.id !== id) {
      if (source.ownerType !== 'individual' || source.fork !== true || !Number.isSafeInteger(source.parentId) || source.parentId! <= 0 || target.visibility !== source.visibility || source.ownerId !== pr.author.id || source.owner !== pr.author.login) throw missing();
      if (target.fork && (!Number.isSafeInteger(target.parentId) || target.parentId! <= 0 || target.parentId === id)) throw unsupported();
      await authority.lineage(target, source);
    }
    if (pr.state !== 'open' || pr.merged) throw unsupported();
    if (repoKey(first.repo) !== repoKey(target) || input.headRepoId !== source.id || input.base !== pr.baseSha || input.head !== pr.headSha) throw stale();
    try { newName(pr.base); newName(pr.head); } catch { throw unsupported(); }
    const context: ReviewerContext = { number, baseRepoId: id, headRepoId: source.id, baseBranch: pr.base, headBranch: pr.head, baseSha: pr.baseSha, headSha: pr.headSha };
    const key = JSON.stringify([repoKey(target), repoKey(source), context, rawPull.id, pr.author.id, pr.author.login]);
    if (stable !== undefined && key !== stable) throw stale(); stable = key;
    for (const [repo, branch, sha] of [[target, pr.base, pr.baseSha], [source, pr.head, pr.headSha]] as const) {
      const b = await send(root(repo) + '/branches/' + encodeURIComponent(branch)); if (b?.name !== branch || b.commit?.id !== sha) throw stale();
      if ((await send(root(repo) + '/git/commits/' + sha + '?stat=false&verification=false&files=false'))?.sha !== sha) throw bad();
    }
    const lastTarget = await authorized(id), lastSource = source.id === id ? lastTarget : await authorized(source.id);
    if (repoKey(lastTarget) !== repoKey(target) || repoKey(lastSource) !== repoKey(source)) throw stale();
    await authority.fresh(); return { target, context, pullId: rawPull.id };
  };
  const initial = await load(), reviewPath = root(initial.target) + `/pulls/${number}/reviews/${reviewId}`;
  const state = async (): Promise<ReviewComments> => {
    const { context, pullId } = await load(), before = await send(reviewPath), projected = review(before, reviewId);
    // Native ignores page/limit. Never concatenate fake pages or filter a partial response.
    const raw = await send(reviewPath + '/comments');
    if (!Array.isArray(raw)) throw bad(); if (raw.length > 100 || Buffer.byteLength(JSON.stringify(raw)) > 1024 * 1024) throw limit();
    const items = raw.map(v => comment(v, reviewId));
    if (items.length !== before.comments_count || new Set(items.map(c => c.id)).size !== items.length) throw bad();
    const after = await send(reviewPath), finalReview = review(after, reviewId);
    if (JSON.stringify(projected) !== JSON.stringify(finalReview) || before.comments_count !== after.comments_count || before.updated_at !== after.updated_at) throw stale();
    await load(); await authority.fresh();
    const result = { context, review: projected, items: items.sort((a, b) => a.id - b.id) };
    return { ...result, revision: createHash('sha256').update(JSON.stringify([snapshotKey(result), authority.binding(), pullId])).digest('hex') };
  };
  return { identity, actorId, login, target: initial.target, state };
}
export async function readReviewComments(adapter: GiteaAdapter, id: number, number: number, reviewId: number, raw: unknown, access: Access): Promise<ReviewComments> {
  return (await open(adapter, id, number, reviewId, validateCommentQuery(raw), access)).state();
}
export async function changeResolution(adapter: GiteaAdapter, id: number, number: number, reviewId: number, commentId: number, raw: unknown, access: Access, audit?: ResolutionAudit): Promise<ReviewComments> {
  if (!positive(commentId)) throw invalid();
  const v = validateResolution(raw), ctx = await open(adapter, id, number, reviewId, v, access, true), before = await ctx.state();
  if (before.revision !== v.expectedRevision) throw stale();
  const selected = before.items.find(c => c.id === commentId); if (!selected) throw missing();
  if (selected.resolved === (v.action === 'resolve')) throw stale();
  if ((await ctx.state()).revision !== before.revision) throw stale(); // Preflight only, NOT native CAS.
  const note = (event: string) => audit?.(`review-comment.${v.action}.${event}`, id, ctx.actorId, v.head, `${number}:${reviewId}:${commentId}`);
  note('started');
  if ((await ctx.state()).revision !== before.revision) throw stale();
  try {
    const r = await adapter.request<unknown>(root(ctx.target) + `/pulls/comments/${commentId}/${v.action}`, ctx.identity, { method: 'POST' });
    if (r.status !== 204) throw bad();
    const after = await ctx.state(), changed = after.items.find(c => c.id === commentId);
    if (!changed || changed.resolved !== (v.action === 'resolve') || v.action === 'resolve' && (changed.resolver?.id !== ctx.actorId || changed.resolver.login !== ctx.login)) throw stale();
    const expected = { ...before, items: before.items.map(c => c.id === commentId ? { ...c, resolver: changed.resolver, resolved: changed.resolved, updatedAt: changed.updatedAt } : c) };
    if (snapshotKey(after) !== snapshotKey(expected)) throw stale();
    note('completed'); if ((await ctx.state()).revision !== after.revision) throw stale(); return after;
  } catch {
    try { note('uncertain'); } catch { /* Unknown native outcome remains unknown even if audit fails. */ }
    throw new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '行评论可能已改变，请只读核对同一PR；不要自动重发或补偿。');
  }
}
