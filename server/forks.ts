import type { Repository, ForkRequest, ForkAccepted, ForkStatus, ForkPullRequest, ForkPullResult } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { mapPull } from './collaboration';
import { missing, PortalError, validCommit, type Identity } from './domain';
import { newName } from './refs';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
// Per portal adapter/process only; native/external writers and other instances do not share this guard.
const inFlightPulls = new WeakMap<GiteaAdapter, Set<string>>();
export type ForkAudit = (event: string, repo: number, user: number, sha: string, detail: string) => void;
const invalid = () => new PortalError(400, 'INVALID_FORK_REQUEST', 'Fork 或跨仓库 PR 参数无效。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_FORK', '当前仅支持非空、非归档原始仓库及个人直接 Fork。');
const unstable = () => new PortalError(503, 'FORK_STATE_UNCONFIRMED', '仓库或版本状态尚未确认，请核对已有目标，不要重新创建。');
const stale = () => new PortalError(409, 'STALE_FORK_PULL', '源或目标分支已变化，请刷新并重新核对。');
function object(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => !keys.includes(key))) throw invalid(); return raw as Record<string, unknown>;
}
export function forkId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw invalid(); return value;
}
export function validateFork(raw: unknown): ForkRequest {
  const { name } = object(raw, ['name']);
  if (typeof name !== 'string' || name.length > 100 || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) || name.endsWith('.git')) throw invalid(); return { name };
}
export function validateForkPull(raw: unknown): ForkPullRequest & { body: string } {
  const data = object(raw, ['title', 'body', 'baseBranch', 'baseSha', 'headRepoId', 'headBranch', 'headSha']);
  const text = (value: unknown, max: number, empty = false) => {
    if (typeof value !== 'string' || value.length > max || (!empty && !value.trim()) || /\0/.test(value) || Buffer.from(value).toString('utf8') !== value) throw invalid(); return value.trim();
  };
  try { return { title: text(data.title, 200), body: text(data.body === undefined ? '' : data.body, 10000, true), baseBranch: newName(data.baseBranch), baseSha: validCommit(data.baseSha), headRepoId: forkId(data.headRepoId), headBranch: newName(data.headBranch), headSha: validCommit(data.headSha) }; }
  catch { throw invalid(); }
}
export function forkWriteEnabled(env: NodeJS.ProcessEnv): boolean {
  if (env.WEB_FORKS_ENABLED && !['true', 'false'].includes(env.WEB_FORKS_ENABLED)) throw new Error('WEB_FORKS_ENABLED must be true or false'); return env.WEB_FORKS_ENABLED === 'true';
}
const rootOf = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
const sameRepo = (a: Repository, b: Repository) => a.id === b.id && a.ownerId === b.ownerId && a.owner === b.owner && a.name === b.name && a.visibility === b.visibility;
async function context(adapter: GiteaAdapter, id: number, access: Access) {
  forkId(id); const initial = await access(id), { identity, repo } = initial, actorId = identity.user.id, login = identity.user.login;
  const principal = (current: typeof initial) => { if (current.identity.user.id !== actorId || current.identity.user.login !== login || !current.repo.permissions.read) throw missing(); };
  const check = (current: typeof initial) => {
    principal(current); if (!sameRepo(repo, current.repo) || current.repo.id !== id) throw unstable();
    if (!Number.isSafeInteger(current.repo.ownerId) || current.repo.ownerId! <= 0 || current.repo.fork !== false || current.repo.archived !== false || current.repo.empty) throw unsupported();
  };
  check(initial);
  const fresh = async () => { const current = await access(id); check(current); return current.repo; };
  const fork = async (forkRepoId: number, write = false) => {
    forkId(forkRepoId); if (forkRepoId === id) throw missing();
    const current = await access(forkRepoId); principal(current); const target = current.repo;
    if (target.id !== forkRepoId || target.ownerId !== actorId || target.owner !== login || target.parentId !== id || target.fork !== true || target.visibility !== repo.visibility) throw missing();
    if (target.archived !== false) throw unsupported();
    if (write && (!target.permissions.write || target.empty)) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '跨仓库 PR 需要本人直接 Fork 的写入权限。');
    return target;
  };
  const send = <T>(root: string, suffix: string, method = 'GET', body?: unknown) => adapter.request<T>(root + suffix, identity, {
    method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  });
  const branch = async (target: Repository, name: string) => {
    const { data } = await send<{ name: string; commit: { id: string } }>(rootOf(target), `/branches/${encodeURIComponent(name)}`);
    if (data?.name !== name) throw unstable(); const sha = validCommit(data.commit?.id); return sha;
  };
  const commit = async (target: Repository, sha: string) => {
    const { data } = await send<{ sha: string }>(rootOf(target), `/git/commits/${sha}?stat=false&verification=false&files=false`); if (data?.sha !== sha) throw unstable();
  };
  return { identity, repo, actorId, login, fresh, fork, send, branch, commit };
}
function writeAudit(ctx: Awaited<ReturnType<typeof context>>, prefix: string, sha: string, detail: string, audit?: ForkAudit) {
  const note = (event: string, metadata = detail) => audit?.(`${prefix}.${event}`, ctx.repo.id, ctx.actorId, sha, metadata);
  const unknown = () => { try { note('uncertain'); } catch { /* Preserve unknown outcome even if audit is unavailable. */ } return new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '尚未确认创建结果，可能已经创建。请核对实际仓库或 PR，不要自动重试、改名重发或删除。'); };
  return { note, unknown };
}

export async function createFork(adapter: GiteaAdapter, id: number, raw: unknown, access: Access, audit?: ForkAudit): Promise<ForkAccepted> {
  const input = validateFork(raw), ctx = await context(adapter, id, access);
  if (ctx.repo.ownerId === ctx.actorId) throw unsupported();
  try {
    await adapter.request(`/api/v1/repos/${encodeURIComponent(ctx.login)}/${encodeURIComponent(input.name)}`, ctx.identity);
    throw new PortalError(409, 'FORK_CONFLICT', '目标名称已占用，请先核对实际仓库。');
  } catch (error) { if (!(error instanceof PortalError && error.status === 404)) throw error; }
  await ctx.fresh(); const { note, unknown } = writeAudit(ctx, 'fork.create', '', input.name, audit); note('started');
  let response;
  try { response = await ctx.send<any>(rootOf(ctx.repo), '/forks', 'POST', { name: input.name }); }
  catch (error) { if (error instanceof PortalError && error.upstreamStatus === 409) throw new PortalError(409, 'FORK_CONFLICT', '目标名称已占用或已有 Fork，请先核对实际仓库。'); throw unknown(); }
  try {
    const data = response.data, forkRepoId = forkId(data?.id);
    if (response.status !== 202 || forkRepoId === id || data.name !== input.name || data.owner?.id !== ctx.actorId || data.owner?.login !== ctx.login || data.parent?.id !== id || data.fork !== true || data.private !== (ctx.repo.visibility === 'private')) throw unstable();
    await ctx.fresh(); note('created', `${forkRepoId}:${input.name}`); return { sourceRepoId: id, forkRepoId, state: 'accepted' };
  } catch { throw unknown(); }
}

export async function forkStatus(adapter: GiteaAdapter, id: number, forkRepoId: number, access: Access): Promise<ForkStatus> {
  const ctx = await context(adapter, id, access), fork = await ctx.fork(forkRepoId), base = { sourceRepoId: id, forkRepoId };
  const final = async () => {
    const target = await ctx.fork(forkRepoId); if (!sameRepo(fork, target) || target.defaultBranch !== fork.defaultBranch || target.empty !== fork.empty) throw unstable(); await ctx.fresh();
  };
  if (fork.empty) { await final(); return { ...base, state: 'pending' }; }
  const name = newName(fork.defaultBranch), sha = await ctx.branch(fork, name); await ctx.commit(fork, sha);
  if (await ctx.branch(fork, name) !== sha) throw unstable(); await final();
  return { ...base, state: 'ready', defaultBranch: name, headSha: sha };
}

export async function createForkPull(adapter: GiteaAdapter, id: number, raw: unknown, access: Access, audit?: ForkAudit): Promise<ForkPullResult> {
  const input = validateForkPull(raw); if (input.headRepoId === id) throw invalid();
  const ctx = await context(adapter, id, access), fork = await ctx.fork(input.headRepoId, true), root = rootOf(ctx.repo);
  if (ctx.repo.pullsEnabled !== true) throw unsupported();
  const authorize = async () => {
    const target = await ctx.fork(input.headRepoId, true); if (!sameRepo(fork, target)) throw unstable(); const upstream = await ctx.fresh(); if (upstream.pullsEnabled !== true) throw unsupported();
  };
  const versions = async () => {
    if (await ctx.branch(ctx.repo, input.baseBranch) !== input.baseSha || await ctx.branch(fork, input.headBranch) !== input.headSha) throw stale();
  };
  await versions(); await ctx.commit(ctx.repo, input.baseSha); await ctx.commit(fork, input.headSha); await versions(); await authorize();
  const key = JSON.stringify([ctx.actorId, id, fork.id, input.baseBranch, input.headBranch]);
  let active = inFlightPulls.get(adapter); if (!active) { active = new Set(); inFlightPulls.set(adapter, active); }
  if (active.has(key)) throw new PortalError(409, 'FORK_PULL_CONFLICT', '同一来源和目标的 PR 正在创建，请先核对结果，不要重发。');
  active.add(key);
  try {
    const { note, unknown } = writeAudit(ctx, 'fork.pull', input.headSha, `${input.headRepoId}:${input.baseSha}`, audit); note('started');
    let response;
    try { response = await ctx.send<any>(root, '/pulls', 'POST', { title: input.title, body: input.body, base: input.baseBranch, head: `${ctx.login}:${input.headBranch}`, allow_maintainer_edit: false }); }
    catch (error) { if (error instanceof PortalError && error.upstreamStatus === 409) throw new PortalError(409, 'FORK_PULL_CONFLICT', '已有相同来源和目标的开放 PR，请先核对实际 PR。'); throw unknown(); }
    try {
      const verify = (raw: unknown) => {
        const result = mapPull(raw);
        if (result.baseRepoId !== id || result.headRepoId !== fork.id || result.base !== input.baseBranch || result.head !== input.headBranch || result.baseSha !== input.baseSha || result.headSha !== input.headSha || result.author.id !== ctx.actorId || result.author.login !== ctx.login || result.state !== 'open' || result.merged) throw unstable(); return result;
      };
      if (response.status !== 201) throw unstable(); const returned = verify(response.data);
      const current = verify((await ctx.send(root, `/pulls/${returned.number}`)).data); if (current.number !== returned.number) throw unstable();
      await ctx.commit(ctx.repo, input.baseSha); await ctx.commit(fork, input.headSha); await versions(); await authorize();
      const latest = verify((await ctx.send(root, `/pulls/${returned.number}`)).data); if (latest.number !== returned.number) throw unstable();
      await versions(); await authorize(); note('created', `${input.headRepoId}:${input.baseSha}:${latest.number}`); return latest;
    } catch { throw unknown(); }
  } finally { active.delete(key); }
}
