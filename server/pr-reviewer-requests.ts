import { createHash } from 'node:crypto';
import type { Repository, User, ReviewerContext, ReviewerRequests, ReviewerCandidates, ReviewerChange } from '../shared/contracts';
import type { GiteaAdapter } from './gitea';
import { mapPull } from './collaboration';
import { missing, PortalError, validCommit, type Identity } from './domain';
import { newName } from './refs';
import { writeFlag } from './management-auth';
import { forkReadAuthority } from './fork-read-authority';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type ReviewerAudit = (event: string, repo: number, actor: number, head: string, detail: string) => void;
const invalid = () => new PortalError(400, 'INVALID_REVIEWER_REQUEST', '请核对PR、完整双SHA、审核人身份、版本及明确确认。');
const bad = () => new PortalError(502, 'INVALID_REVIEWER_RESPONSE', '代码服务未返回完整有效的审核人请求集合。');
const stale = () => new PortalError(409, 'STALE_REVIEWER_REQUEST', 'PR、审核人身份或请求集合已变化，请刷新后确认。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_REVIEWER_REQUEST', '当前仅支持开放PR的个人审核人请求及真实父链内的个人Fork。');
const limit = () => new PortalError(413, 'REVIEWER_COLLECTION_LIMIT', '审核人集合超过完整核对预算，不能继续。');
const positive = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0;
const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
const repoKey = (r: Repository) => JSON.stringify([r.id, r.ownerId, r.owner, r.name, r.visibility, r.fork, r.parentId]);
export function reviewerRequestId(raw: unknown): number {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !positive(Number(raw))) throw invalid(); return Number(raw);
}
function fields(raw: unknown, keys: string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !keys.includes(k))) throw invalid(); return raw as Record<string, unknown>;
}
export function reviewerRequestFlags(env: NodeJS.ProcessEnv) {
  const read = writeFlag(env, 'WEB_PR_REVIEWER_REQUESTS_ENABLED'), write = writeFlag(env, 'WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED');
  if (write && !read) throw Error('WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED requires WEB_PR_REVIEWER_REQUESTS_ENABLED=true'); return { read, write };
}
export function validateReviewerQuery(raw: unknown, candidates = false) {
  const v = fields(raw, ['headRepoId', 'base', 'head', ...(candidates ? ['page'] : [])]);
  try {
    const page = v.page === undefined ? 1 : reviewerRequestId(v.page); if (page > 20) throw invalid();
    return { headRepoId: reviewerRequestId(v.headRepoId), base: validCommit(v.base), head: validCommit(v.head), page };
  } catch { throw invalid(); }
}
export function validateReviewerChange(raw: unknown): ReviewerChange {
  const v = fields(raw, ['headRepoId', 'base', 'head', 'action', 'login', 'reviewerId', 'expectedRevision', 'nonAtomic', 'confirm']);
  if (Object.keys(v).length !== 9 || !positive(v.headRepoId) || !positive(v.reviewerId) || v.action !== 'add' && v.action !== 'remove' || typeof v.login !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(v.login) || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true) throw invalid();
  try { return { ...v, base: validCommit(v.base), head: validCommit(v.head) } as unknown as ReviewerChange; } catch { throw invalid(); }
}
function person(raw: any): User {
  if (!raw || !positive(raw.id) || typeof raw.login !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(raw.login) || raw.full_name != null && (typeof raw.full_name !== 'string' || raw.full_name.length > 200 || /[\x00-\x1f\x7f]/.test(raw.full_name))) throw bad();
  return { id: raw.id, login: raw.login, name: raw.full_name || raw.login };
}
function people(raw: unknown, max: number): User[] {
  if (!Array.isArray(raw)) throw bad(); if (raw.length > max) throw limit(); const users = raw.map(person);
  if (new Set(users.map(u => u.id)).size !== users.length || new Set(users.map(u => u.login.toLowerCase())).size !== users.length) throw bad(); return users;
}
const membersKey = (items: User[]) => JSON.stringify(items.map(u => [u.id, u.login]).sort((a, b) => Number(a[0]) - Number(b[0])));
function snapshot(context: ReviewerContext, raw: any, authority: string): ReviewerRequests {
  if (!Array.isArray(raw.requested_reviewers_teams)) throw bad();
  if (raw.requested_reviewers_teams.length) throw unsupported();
  const items = people(raw.requested_reviewers, 100);
  return { context, items, revision: createHash('sha256').update(JSON.stringify([context, authority, raw.id, raw.user?.id, raw.user?.login]) + membersKey(items)).digest('hex') };
}

async function open(adapter: GiteaAdapter, id: number, number: number, input: { headRepoId: number; base: string; head: string }, access: Access, write = false, strict = false) {
  if (![id, number].every(positive)) throw invalid();
  let sourceOwner: { id: number; ownerId: number; owner: string } | undefined;
  const scopedAccess: Access = async rid => { const value = await access(rid); if (sourceOwner?.id === rid && (value.repo.ownerId !== sourceOwner.ownerId || value.repo.owner !== sourceOwner.owner)) throw missing(); return value; };
  const authority = await forkReadAuthority(adapter, id, scopedAccess, { bad, stale, ...(strict ? { identity: () => new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。') } : {}) }), first = authority.initial, identity = authority.identity, actorId = identity.user.id;
  const authorized = async (repoId: number) => {
    const r = await authority.read(repoId);
    if (r.empty !== false || r.archived || repoId === id && r.pullsEnabled !== true) throw unsupported();
    if (repoId === id && write && !r.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '管理审核人请求需要目标仓库写入权限。');
    return r;
  };
  const send = async <T>(suffix: string): Promise<T> => {
    await authority.fresh();
    if (!strict) { const r = await adapter.request<T>(suffix, identity); await authority.fresh(); if (r.status !== 200) throw bad(); return r.data; }
    const r = await adapter.request<Buffer>(suffix, identity, {}, 'bytes'); await authority.fresh(); if (r.status !== 200) throw bad();
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.data)) as T; } catch { throw bad(); }
  };
  let stable: string | undefined;
  const load = async () => {
    const target = await authorized(id), raw = await send<any>(root(target) + '/pulls/' + number), pr = mapPull(raw);
    if (!positive(raw.id)) throw bad();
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
    const key = JSON.stringify([repoKey(target), repoKey(source), context, raw.id, pr.author.id, pr.author.login]);
    if (stable !== undefined && key !== stable) throw stale(); stable = key;
    for (const [repo, branch, sha] of [[target, pr.base, pr.baseSha], [source, pr.head, pr.headSha]] as const) {
      const b = await send<any>(root(repo) + '/branches/' + encodeURIComponent(branch)); if (b?.name !== branch || b.commit?.id !== sha) throw stale();
      const c = await send<any>(root(repo) + '/git/commits/' + sha + '?stat=false&verification=false&files=false'); if (c?.sha !== sha) throw bad();
    }
    const lastTarget = await authorized(id), lastSource = source.id === id ? lastTarget : await authorized(source.id);
    if (repoKey(lastTarget) !== repoKey(target) || repoKey(lastSource) !== repoKey(source)) throw stale();
    await authority.fresh(); return { target, pr, raw, context };
  };
  const initial = await load();
  const state = async () => { const c = await load(); return snapshot(c.context, c.raw, authority.binding()); };
  const candidates = async (page: number) => people(await send<unknown>(root(initial.target) + `/reviewers?page=${page}&limit=50`), 50);
  return { identity, actorId, initial, state, candidates, send, load, binding: authority.binding };
}
export { open as openReviewerContext };

export async function readReviewerRequests(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: Access): Promise<ReviewerRequests> {
  const ctx = await open(adapter, id, number, validateReviewerQuery(raw), access); return ctx.state();
}
export async function reviewerCandidates(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: Access): Promise<ReviewerCandidates> {
  const input = validateReviewerQuery(raw, true), ctx = await open(adapter, id, number, input, access), users = await ctx.candidates(input.page), current = await ctx.state();
  return { context: current.context, items: users.filter(u => u.id !== ctx.initial.pr.author.id), page: input.page, hasMore: users.length === 50 };
}
export async function changeReviewerRequest(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: Access, audit?: ReviewerAudit): Promise<ReviewerRequests> {
  const v = validateReviewerChange(raw), ctx = await open(adapter, id, number, v, access, true), before = await ctx.state();
  if (before.revision !== v.expectedRevision) throw stale();
  const matches = (u: User) => u.id === v.reviewerId && u.login === v.login;
  if (v.reviewerId === ctx.initial.pr.author.id) throw unsupported();
  if ((v.action === 'add') === before.items.some(matches)) throw stale();
  if (v.action === 'add') {
    if (before.items.length >= 100) throw limit();
    const all: User[] = []; let ended = false;
    for (let page = 1; page <= 20; page++) { const users = await ctx.candidates(page); all.push(...users); if (users.length < 50) { ended = true; break; } }
    if (!ended) throw limit(); if (new Set(all.map(u => u.id)).size !== all.length || new Set(all.map(u => u.login.toLowerCase())).size !== all.length) throw bad();
    if (!all.some(matches)) throw new PortalError(422, 'INELIGIBLE_REVIEWER', '所选账号不是原生服务当前允许的审核人。');
  }
  const latest = await ctx.state(); if (latest.revision !== before.revision) throw stale();
  const account = person(await ctx.send('/api/v1/users/' + encodeURIComponent(v.login))); if (!matches(account)) throw stale();
  // One last access validates the session after account lookup; revision remains a preflight, NOT CAS.
  if ((await ctx.state()).revision !== before.revision) throw stale();
  const note = (event: string) => audit?.(`reviewer.${v.action}.${event}`, id, ctx.actorId, v.head, `${number}:${v.reviewerId}`);
  note('started');
  if ((await ctx.state()).revision !== before.revision) throw stale();
  try {
    const r = await adapter.request<unknown>(root(ctx.initial.target) + `/pulls/${number}/requested_reviewers`, ctx.identity, { method: v.action === 'add' ? 'POST' : 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reviewers: [v.login] }) });
    if (r.status !== (v.action === 'add' ? 201 : 204)) throw bad();
    const after = await ctx.state(), expected = v.action === 'add' ? [...before.items, account] : before.items.filter(u => !matches(u));
    if (membersKey(after.items) !== membersKey(expected)) throw stale();
    note('completed'); if ((await ctx.state()).revision !== after.revision) throw stale(); return after;
  } catch {
    try { note('uncertain'); } catch { /* Keep the unknown outcome even if audit is unavailable. */ }
    throw new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '审核人请求可能已改变，请只读核对同一PR；不要自动重发或补偿。');
  }
}
