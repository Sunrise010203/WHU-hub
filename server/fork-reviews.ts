import type { ForkPullReviews, ForkReview, Repository } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { mapPull } from './collaboration';
import { missing, PortalError, validCommit, type Identity } from './domain';
import { newName } from './refs';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
const invalid = () => new PortalError(400, 'INVALID_FORK_REVIEW_REQUEST', '请提供准确的仓库、PR、完整双提交编号和页码。');
const bad = () => new PortalError(502, 'INVALID_FORK_REVIEW_RESPONSE', '代码服务未返回完整、有效的审核记录。');
const stale = () => new PortalError(409, 'STALE_FORK_REVIEW', 'PR 身份或版本已变化，请刷新后重新查看审核。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_FORK_REVIEW', '当前仅支持开放、未合并的直接 Fork PR 已提交个人审核列表。');
export function forkReviewId(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw invalid(); return Number(value);
}
export function validateForkReviews(raw: unknown): { headRepoId: number; base: string; head: string; page: number } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !['headRepoId', 'base', 'head', 'page'].includes(k))) throw invalid();
  const x = raw as Record<string, unknown>;
  try {
    const page = x.page === undefined ? 1 : forkReviewId(x.page); if (page > 10000) throw invalid();
    return { headRepoId: forkReviewId(x.headRepoId), base: validCommit(x.base), head: validCommit(x.head), page };
  } catch { throw invalid(); }
}
export function forkReviewFlags(env: NodeJS.ProcessEnv): { read: boolean; write: boolean } {
  for (const key of ['WEB_FORK_REVIEWS_ENABLED', 'WEB_FORK_REVIEW_WRITE_ENABLED']) if (env[key] !== undefined && !['true', 'false'].includes(env[key]!)) throw new Error(`${key} must be true or false`);
  return { read: env.WEB_FORK_REVIEWS_ENABLED === 'true', write: env.WEB_FORK_REVIEW_WRITE_ENABLED === 'true' };
}
const rootOf = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
const sameRepo = (a: Repository, b: Repository) => a.id === b.id && a.ownerId === b.ownerId && a.owner === b.owner && a.name === b.name && a.visibility === b.visibility && a.fork === b.fork && a.parentId === b.parentId;
const positive = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0;
function timestamp(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 40) throw bad();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2}):(\d{2}))$/);
  if (!m || !Number.isFinite(Date.parse(raw))) throw bad();
  const y = Number(m[1]), month = Number(m[2]), day = Number(m[3]), leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  if (y < 1 || month < 1 || month > 12 || day < 1 || day > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] || Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6]) > 59 || Number(m[7] ?? 0) > 23 || Number(m[8] ?? 0) > 59) throw bad(); return raw;
}
function review(raw: unknown, head: string): ForkReview {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad();
  const x = raw as Record<string, any>;
  if (x.team != null || ['PENDING', 'REQUEST_REVIEW'].includes(x.state)) throw unsupported();
  if (!['COMMENT', 'APPROVED', 'REQUEST_CHANGES'].includes(x.state) || !positive(x.id) || !positive(x.user?.id)) throw bad();
  const login = x.user.login, name = x.user.full_name;
  if (typeof login !== 'string' || !login.trim() || login.length > 100 || /[\x00-\x1f\x7f]/.test(login) || name != null && (typeof name !== 'string' || name.length > 200 || /[\x00-\x1f\x7f]/.test(name))) throw bad();
  if (typeof x.body !== 'string' || x.body.length > 10000 || x.body.includes('\0') || !['dismissed', 'stale', 'official'].every(k => typeof x[k] === 'boolean') || !Number.isSafeInteger(x.comments_count) || x.comments_count < 0) throw bad();
  let commitSha: string; try { commitSha = validCommit(x.commit_id); } catch { throw bad(); }
  return { id: x.id, author: { id: x.user.id, login, name: name || login }, body: x.body, state: x.state, commitSha, submittedAt: timestamp(x.submitted_at), updatedAt: timestamp(x.updated_at), dismissed: x.dismissed, stale: x.stale, official: x.official, commentsCount: x.comments_count, headMatches: commitSha === head };
}

export async function forkReviews(adapter: GiteaAdapter, id: number, number: number, input: ReturnType<typeof validateForkReviews>, access: Access): Promise<ForkPullReviews> {
  if (![id, number].every(positive)) throw invalid();
  const initial = await access(id), identity = initial.identity, actor = { id: identity.user.id, login: identity.user.login };
  const authorized = async (repoId: number) => {
    const current = await access(repoId);
    if (current.identity.user.id !== actor.id || current.identity.user.login !== actor.login || !current.repo.permissions.read) throw missing();
    if (current.repo.id !== repoId) throw bad(); return current.repo;
  };
  const shape = (repo: Repository) => { if (!positive(repo.ownerId) || !repo.owner || !repo.name || typeof repo.fork !== 'boolean') throw bad(); };
  const send = async <T>(repo: Repository, suffix: string) => (await adapter.request<T>(rootOf(repo) + suffix, identity)).data;
  const load = async () => {
    const target = await authorized(id), pr = mapPull(await send(target, `/pulls/${number}`));
    if (pr.number !== number || pr.baseRepoId !== id) throw bad();
    if (pr.headRepoId === id) throw unsupported();
    const source = await authorized(pr.headRepoId); shape(target); shape(source);
    if (source.fork !== true || source.parentId !== id || source.visibility !== target.visibility) throw missing();
    // This slice covers personal Forks opened by their owner, not organization/shared-source workflows.
    if (source.ownerId !== pr.author.id || source.owner !== pr.author.login) throw missing();
    if (target.fork !== false) throw unsupported();
    try { newName(pr.base); newName(pr.head); } catch { throw unsupported(); }
    return { pr, target, source };
  };
  const start = await load(), { pr, target, source } = start;
  if (pr.state !== 'open' || pr.merged || target.empty || source.empty) throw unsupported();
  if (!sameRepo(initial.repo, target)) throw stale();
  if (input.headRepoId !== source.id || input.base !== pr.baseSha || input.head !== pr.headSha) throw stale();
  const branch = async (repo: Repository, name: string, sha: string) => {
    const value = await send<{ name: string; commit: { id: string } }>(repo, `/branches/${encodeURIComponent(name)}`);
    if (value?.name !== name || value.commit?.id !== sha) throw stale();
  };
  const branches = async () => { await branch(target, pr.base, input.base); await branch(source, pr.head, input.head); };
  const verify = async () => {
    const current = await load(), p = current.pr;
    if (!sameRepo(target, current.target) || !sameRepo(source, current.source) || p.headRepoId !== pr.headRepoId || p.base !== pr.base || p.head !== pr.head || p.baseSha !== input.base || p.headSha !== input.head || p.author.id !== pr.author.id || p.state !== 'open' || p.merged) throw stale();
  };
  await branches();
  for (const [repo, sha] of [[target, input.base], [source, input.head]] as const) {
    const commit = await send<{ sha: string }>(repo, `/git/commits/${sha}?stat=false&verification=false&files=false`); if (commit?.sha !== sha) throw bad();
  }
  await branches(); await verify();
  const response = await adapter.request<unknown>(`${rootOf(target)}/pulls/${number}/reviews?page=${input.page}&limit=20`, identity);
  if (response.status !== 200 || !Array.isArray(response.data) || response.data.length > 20) throw bad();
  const items = response.data.map(x => review(x, input.head));
  if (new Set(items.map(x => x.id)).size !== items.length) throw bad();
  await branches(); await verify();
  // These accesses also recheck the portal session, including logout while native content was being read.
  const finalTarget = await authorized(id), finalSource = await authorized(source.id);
  if (!sameRepo(target, finalTarget) || !sameRepo(source, finalSource)) throw stale();
  return { context: { number, baseRepoId: id, headRepoId: source.id, baseBranch: pr.base, headBranch: pr.head, baseSha: input.base, headSha: input.head }, items, page: input.page, hasMore: items.length === 20 };
}
