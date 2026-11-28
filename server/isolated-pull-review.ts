import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import type { IsolatedReviewContext, IsolatedReviewInput, IsolatedReviewPreview, IsolatedReviewResult, IsolatedReviewSubmission } from '../shared/isolated-pull-review';
import { mapPull } from './collaboration';
import { PortalError, validCommit, validPath, type Identity } from './domain';
import { forkReadAuthority } from './fork-read-authority';
import type { GiteaAdapter } from './gitea';
import { newName } from './refs';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type IsolatedReviewAudit = (event: string, repo: number, actor: number, head: string, detail: string) => void;
const invalid = () => new PortalError(400, 'INVALID_ISOLATED_REVIEW', '请核对明确PR选择、完整双SHA、此次审核载荷及确认。');
const changed = () => new PortalError(409, 'ISOLATED_REVIEW_CHANGED', '审核选择、内容或当前授权已变化，请重新预览并明确确认。');
const bad = () => new PortalError(502, 'INVALID_ISOLATED_REVIEW_RESPONSE', '代码服务未返回准确的审核契约或记录。');
const unsupported = () => new PortalError(422, 'ISOLATED_REVIEW_UNSUPPORTED', '此操作要求开放PR及原生isolated-review-v2，不会降级到集合审核。');
const unknown = () => new PortalError(503, 'ISOLATED_REVIEW_OUTCOME_UNKNOWN', '审核结果待核对，可能已经提交；请只读查看同一PR，不要重发。');
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
function fields(raw: unknown, keys: string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || Object.keys(raw).some(k => !keys.includes(k))) throw invalid();
  return raw as Record<string, unknown>;
}
function text(v: unknown) {
  if (typeof v !== 'string' || v.includes('\0') || Buffer.byteLength(v) > 64 * 1024 || Buffer.from(v).toString('utf8') !== v) throw invalid(); return v;
}
export function validateIsolatedReview(raw: unknown, submit = false): IsolatedReviewInput | IsolatedReviewSubmission {
  const keys = ['pullRequestId', 'headRepoId', 'baseBranch', 'headBranch', 'baseSha', 'headSha', 'event', 'body', 'comments'];
  const v = fields(raw, [...keys, ...(submit ? ['expectedRevision', 'confirm', 'nonAtomic'] : [])]);
  if (!positive(v.pullRequestId) || !positive(v.headRepoId) || !['COMMENT', 'APPROVED', 'REQUEST_CHANGES'].includes(v.event as string) || !Array.isArray(v.comments) || v.comments.length > 100) throw invalid();
  if (submit && (typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true)) throw invalid();
  try {
    const comments = v.comments.map(raw => {
      const c = fields(raw, ['path', 'body', 'oldPosition', 'newPosition']);
      if (![c.oldPosition, c.newPosition].every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) || (c.oldPosition === 0) === (c.newPosition === 0)) throw invalid();
      const body = text(c.body); if (!body.trim()) throw invalid();
      return { path: validPath(text(c.path), false), body, oldPosition: c.oldPosition as number, newPosition: c.newPosition as number };
    });
    const body = text(v.body); if (v.event === 'COMMENT' && !body.trim() && !comments.length) throw invalid();
    return { pullRequestId: v.pullRequestId, headRepoId: v.headRepoId, baseBranch: newName(v.baseBranch), headBranch: newName(v.headBranch), baseSha: validCommit(v.baseSha), headSha: validCommit(v.headSha), event: v.event as IsolatedReviewInput['event'], body, comments, ...(submit ? { expectedRevision: v.expectedRevision as string, confirm: true as const, nonAtomic: true as const } : {}) };
  } catch { throw invalid(); }
}
async function open(adapter: GiteaAdapter, id: number, number: number, input: IsolatedReviewInput | undefined, access: Access) {
  if (![id, number].every(positive)) throw invalid();
  const authority = await forkReadAuthority(adapter, id, access, { bad, stale: changed }), identity = authority.identity;
  const send = async <T>(path: string) => { await authority.fresh(); const r = await adapter.request<T>(path, identity); await authority.fresh(); if (r.status !== 200) throw bad(); return r.data; };
  let stable: string | undefined, selectedKey: string | undefined, context: IsolatedReviewContext;
  const load = async () => {
    const target = await authority.read(id), raw = await send<any>(root(target) + `/pulls/${number}`), pr = mapPull(raw);
    if (!positive(raw.id)) throw bad();
    if (pr.number !== number || pr.baseRepoId !== id) throw bad();
    try { newName(pr.base); newName(pr.head); } catch { throw bad(); }
    const selected = { pullRequestId: raw.id, headRepoId: pr.headRepoId, baseBranch: pr.base, headBranch: pr.head, baseSha: pr.baseSha, headSha: pr.headSha };
    if (input && Object.entries(selected).some(([key, value]) => value !== input[key as keyof IsolatedReviewInput])) throw changed();
    const keyOfSelection = hash(selected); if (selectedKey !== undefined && keyOfSelection !== selectedKey) throw changed(); selectedKey = keyOfSelection;
    context = { ...selected, baseRepoId: id, number, capability: 'isolated-review-v2', nonAtomic: true };
    const source = pr.headRepoId === id ? target : await authority.read(pr.headRepoId);
    if (pr.state !== 'open' || pr.merged || target.archived || source.archived || target.empty || source.empty || target.pullsEnabled !== true) throw unsupported();
    if (source.id !== id) await authority.lineage(target, source);
    if (input && input.event !== 'COMMENT' && pr.author.id === identity.user.id) throw new PortalError(403, 'SELF_REVIEW_FORBIDDEN', '不能批准或拒绝自己提交的PR。');
    const key = hash([raw.id, pr.author.id, pr.author.login]); if (stable !== undefined && key !== stable) throw changed(); stable = key;
    for (const [repo, branch, sha] of [[target, pr.base, pr.baseSha], [source, pr.head, pr.headSha]] as const) {
      const ref = await send<any>(root(repo) + '/branches/' + encodeURIComponent(branch)); if (ref?.name !== branch || ref.commit?.id !== sha) throw changed();
      const commit = await send<any>(root(repo) + '/git/commits/' + sha + '?stat=false&verification=false&files=false'); if (commit?.sha !== sha) throw bad();
    }
    await authority.fresh(); return target;
  };
  const target = await load(), endpoint = root(target) + `/pulls/${number}/reviews/isolated`;
  try { const cap = await send<any>(endpoint); if (cap?.capability !== 'isolated-review-v2') throw unsupported(); }
  catch (error) { if (error instanceof PortalError && error.status === 404) throw unsupported(); throw error; }
  await load();
  const revision = () => hash(['isolated-review-v2', id, number, input, stable, authority.binding()]);
  const preview: IsolatedReviewPreview = { revision: revision(), pullRequestId: context!.pullRequestId, baseRepoId: id, number, nonAtomic: true, capability: 'isolated-review-v2' };
  return { authority, identity, target, endpoint, send, load, revision, preview, context: context! };
}
export async function readIsolatedReviewContext(adapter: GiteaAdapter, id: number, number: number, access: Access): Promise<IsolatedReviewContext> {
  return (await open(adapter, id, number, undefined, access)).context;
}
export async function previewIsolatedReview(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: Access): Promise<IsolatedReviewPreview> {
  return (await open(adapter, id, number, validateIsolatedReview(raw), access)).preview;
}
export async function submitIsolatedReview(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: Access, audit: IsolatedReviewAudit = () => {}): Promise<IsolatedReviewResult> {
  const v = validateIsolatedReview(raw, true) as IsolatedReviewSubmission, { expectedRevision, confirm: _confirm, nonAtomic: _nonAtomic, ...input } = v;
  const c = await open(adapter, id, number, input, access);
  if (c.preview.revision !== expectedRevision) throw changed();
  const detail = (reviewId?: number) => JSON.stringify({ pullRequestId: input.pullRequestId, number, headRepoId: input.headRepoId, event: input.event, commentsCount: input.comments.length, revision: expectedRevision, ...(reviewId ? { reviewId } : {}) });
  audit('isolated-review.started', id, c.identity.user.id, input.headSha, detail());
  await c.load(); await c.authority.fresh(); if (c.revision() !== expectedRevision) throw changed();
  const payload = { event: input.event, body: input.body, commit_id: input.headSha, base_commit_id: input.baseSha, selection: { pull_request_id: input.pullRequestId, base_repo_id: id, head_repo_id: input.headRepoId, base_branch: input.baseBranch, head_branch: input.headBranch }, comments: input.comments.map(v => ({ path: v.path, body: v.body, old_position: v.oldPosition, new_position: v.newPosition })) };
  const checkReview = (r: any, expectedId?: number) => {
    if (!r || !positive(r.id) || expectedId !== undefined && r.id !== expectedId || r.team != null || r.user?.id !== c.identity.user.id || r.user?.login !== c.identity.user.login || r.body !== input.body || r.state !== input.event || r.commit_id !== input.headSha || r.commit_bound !== true || r.comments_count !== input.comments.length || r.stale !== false || r.dismissed !== false || typeof r.official !== 'boolean') throw bad(); return r.id as number;
  };
  c.authority.check();
  try {
    const response = await adapter.request<any>(c.endpoint, c.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (response.status !== 201) throw bad();
    const reviewId = checkReview(response.data), reviewPath = root(c.target) + `/pulls/${number}/reviews/${reviewId}`;
    checkReview(await c.send(reviewPath), reviewId);
    const lines = await c.send<any>(reviewPath + '/comments');
    if (!Array.isArray(lines) || lines.length !== input.comments.length || new Set(lines.map(r => r?.id)).size !== lines.length) throw bad();
    const actual = lines.map(r => {
      if (!r || !positive(r.id) || r.pull_request_review_id !== reviewId || r.user?.id !== c.identity.user.id || r.user?.login !== c.identity.user.login || typeof r.commit_id !== 'string' || !/^[a-f0-9]{40}$/.test(r.commit_id)) throw bad();
      return JSON.stringify([r.path, r.body, r.original_position, r.position]);
    }).sort();
    if (JSON.stringify(actual) !== JSON.stringify(input.comments.map(r => JSON.stringify([r.path, r.body, r.oldPosition, r.newPosition])).sort())) throw bad();
    await c.load();
    audit('isolated-review.completed', id, c.identity.user.id, input.headSha, detail(reviewId));
    await c.load(); await c.authority.fresh();
    return { submitted: true, reviewId, pullRequestId: input.pullRequestId, number, baseRepoId: id, headRepoId: input.headRepoId, headSha: input.headSha, event: input.event, commentsCount: input.comments.length, commitBound: true, nonAtomic: true };
  } catch {
    try { audit('isolated-review.uncertain', id, c.identity.user.id, input.headSha, detail()); } catch { /* An unavailable audit cannot authorize a retry. */ }
    throw unknown();
  }
}
