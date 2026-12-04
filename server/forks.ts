import { createHash } from 'node:crypto';
import type { Repository, ForkRequest, ForkAccepted, ForkStatus, ForkPullRequest, ForkPullResult } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { mapPull } from './collaboration';
import { missing, PortalError, validCommit, type Identity } from './domain';
import { newName } from './refs';
import { requireManagementGrant } from './management-auth';
import { readForkLineage } from './fork-lineage';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
// Per portal adapter/process only; native/external writers and other instances do not share this guard.
const inFlightPulls = new WeakMap<GiteaAdapter, Set<string>>();
export type ForkAudit = (event: string, repo: number, user: number, sha: string, detail: string) => void;
const invalid = () => new PortalError(400, 'INVALID_FORK_REQUEST', 'Fork 或跨仓库 PR 参数无效。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_FORK', '当前仅支持非空非归档目标及真实父链内的本人个人Fork。');
const unstable = () => new PortalError(503, 'FORK_STATE_UNCONFIRMED', '仓库或版本状态尚未确认，请核对已有目标，不要重新创建。');
const stale = () => new PortalError(409, 'STALE_FORK_PULL', '源或目标分支已变化，请刷新并重新核对。');
function object(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => !keys.includes(key))) throw invalid(); return raw as Record<string, unknown>;
}
export function forkId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw invalid(); return value;
}
export function validateFork(raw: unknown): ForkRequest {
  const { name, expectedPublishedCommit } = object(raw, ['name', 'expectedPublishedCommit']);
  if (typeof name !== 'string' || name.length > 100 || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) || name.endsWith('.git')) throw invalid();
  if (expectedPublishedCommit === undefined) return { name };
  try { return { name, expectedPublishedCommit: validCommit(expectedPublishedCommit) }; } catch { throw invalid(); }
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
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const sameRepo = (a: Repository, b: Repository) => repoKey(a, a.id) === repoKey(b, a.id);
function actorKey(identity: Identity) {
  requireManagementGrant(identity, 'write:user');
  if (!identity.accessToken || /[\r\n\0]/.test(identity.accessToken) || !Number.isSafeInteger(identity.user.id) || identity.user.id <= 0 || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(identity.user.login)) throw unstable();
  return hash([identity.user.id, identity.user.login, identity.accessToken, [...identity.oauthScopes!].sort()]);
}
function repoKey(repo: Repository, id: number) {
  if (repo.id !== id || !repo.permissions.read) throw missing();
  if (!Number.isSafeInteger(repo.ownerId) || repo.ownerId! <= 0 || !['individual', 'organization'].includes(repo.ownerType!) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(repo.owner) || !repo.name || Buffer.byteLength(repo.name) > 255 || Buffer.from(repo.name).toString('utf8') !== repo.name || /[\\/\x00-\x1f\x7f-\x9f?#]/.test(repo.name) || ['.', '..'].includes(repo.name) || !['private', 'campus'].includes(repo.visibility) || typeof repo.createdAt !== 'string' || !Number.isFinite(Date.parse(repo.createdAt)) || typeof repo.fork !== 'boolean' || typeof repo.archived !== 'boolean' || typeof repo.empty !== 'boolean') throw unsupported();
  if (repo.fork && (!Number.isSafeInteger(repo.parentId) || repo.parentId! <= 0 || repo.parentId === id)) throw unsupported();
  return hash([repo.id, repo.ownerId, repo.ownerType, repo.owner, repo.name, repo.createdAt, repo.visibility, repo.fork, repo.parentId ?? null, repo.archived, repo.empty, repo.permissions, repo.defaultBranch, repo.pullsEnabled]);
}
async function context(adapter: GiteaAdapter, id: number, access: Access, publishedCommit?: string) {
  forkId(id); const initial = await access(id), identity = initial.identity, repo = structuredClone(initial.repo), actorId = identity.user.id, login = identity.user.login;
  const actor = actorKey(identity), origin = adapter.config.giteaUrl, baseKey = repoKey(repo, id);
  if (repo.empty || (publishedCommit ? !repo.archived || repo.visibility !== 'campus' || repo.fork : repo.archived)) throw unsupported();
  const forkVisibility = publishedCommit ? 'private' : repo.visibility;
  let watched: Array<[number, string]> = [[id, baseKey]], forkBinding: string | undefined;
  const read = async (repoId: number) => {
    const current = await access(repoId);
    if (actorKey(identity) !== actor || actorKey(current.identity) !== actor || adapter.config.giteaUrl !== origin) throw unstable();
    if (current.repo.id !== repoId || !current.repo.permissions.read) throw missing();
    return structuredClone(current.repo);
  };
  const authorized = async (repoId: number) => { const repo = await read(repoId); return { repo, key: repoKey(repo, repoId) }; };
  const fresh = async () => {
    for (const [repoId, expected] of watched) if ((await authorized(repoId)).key !== expected) throw unstable();
    return repo;
  };
  const fork = async (forkRepoId: number, write = false) => {
    forkId(forkRepoId); if (forkRepoId === id) throw missing();
    const target = await read(forkRepoId);
    if (target.ownerType !== 'individual' || target.ownerId !== actorId || target.owner !== login || target.fork !== true || target.visibility !== forkVisibility) throw missing();
    const current = { repo: target, key: repoKey(target, forkRepoId) };
    if (target.archived !== false) throw unsupported();
    if (write && (!target.permissions.write || target.empty)) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '跨仓库PR需要本人个人Fork的当前写入权限。');
    if (publishedCommit && target.parentId !== id) throw missing();
    const parents = publishedCommit ? [] : await readForkLineage(repo, target, async parent => { const node = await authorized(parent); if (node.repo.archived || node.repo.empty) throw unsupported(); return node; });
    const binding = hash([current.key, parents]); if (forkBinding && forkBinding !== binding) throw unstable();
    forkBinding = binding; watched = [[id, baseKey], [forkRepoId, current.key], ...parents]; await fresh();
    return target;
  };
  const send = <T>(root: string, suffix: string, method = 'GET', body?: unknown) => adapter.request<T>(root + suffix, identity, {
    method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  });
  const branch = async (target: Repository, name: string) => {
    await fresh();
    const { data } = await send<{ name: string; commit: { id: string } }>(rootOf(target), `/branches/${encodeURIComponent(name)}`);
    await fresh(); if (data?.name !== name) throw unstable(); const sha = validCommit(data.commit?.id); return sha;
  };
  const commit = async (target: Repository, sha: string) => {
    await fresh(); const { data } = await send<{ sha: string }>(rootOf(target), `/git/commits/${sha}?stat=false&verification=false&files=false`); await fresh(); if (data?.sha !== sha) throw unstable();
  };
  return { identity, repo, actorId, login, forkVisibility, fresh, fork, send, branch, commit };
}
function writeAudit(ctx: Awaited<ReturnType<typeof context>>, prefix: string, sha: string, detail: string, audit?: ForkAudit) {
  const note = (event: string, metadata = detail) => audit?.(`${prefix}.${event}`, ctx.repo.id, ctx.actorId, sha, metadata);
  const unknown = () => { try { note('uncertain'); } catch { /* Preserve unknown outcome even if audit is unavailable. */ } return new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '尚未确认创建结果，可能已经创建。请核对实际仓库或 PR，不要自动重试、改名重发或删除。'); };
  return { note, unknown };
}

export async function createFork(adapter: GiteaAdapter, id: number, raw: unknown, access: Access, audit?: ForkAudit, publishedCommit?: string): Promise<ForkAccepted> {
  const input = validateFork(raw), ctx = await context(adapter, id, access, publishedCommit);
  if (input.expectedPublishedCommit !== publishedCommit) {
    throw new PortalError(409, 'PUBLISHED_FORK_VERSION_CHANGED', '发布版本已变化，请刷新并核对提交后再创建 Fork。');
  }
  if (ctx.repo.ownerId === ctx.actorId) throw unsupported();
  try {
    await adapter.request(`/api/v1/repos/${encodeURIComponent(ctx.login)}/${encodeURIComponent(input.name)}`, ctx.identity);
    throw new PortalError(409, 'FORK_CONFLICT', '目标名称已占用，请先核对实际仓库。');
  } catch (error) { if (!(error instanceof PortalError && error.status === 404)) throw error; }
  if (publishedCommit && await ctx.branch(ctx.repo, ctx.repo.defaultBranch) !== publishedCommit) throw unstable();
  await ctx.fresh(); const { note, unknown } = writeAudit(ctx, 'fork.create', publishedCommit ?? '', input.name, audit); note('started'); await ctx.fresh();
  let response;
  try { response = await ctx.send<any>(rootOf(ctx.repo), '/forks', 'POST', { name: input.name }); }
  catch (error) { if (error instanceof PortalError && error.upstreamStatus === 409) throw new PortalError(409, 'FORK_CONFLICT', '目标名称已占用或已有 Fork，请先核对实际仓库。'); throw unknown(); }
  try {
    const data = response.data, forkRepoId = forkId(data?.id);
    if (response.status !== 202 || forkRepoId === id || data.name !== input.name || data.owner?.id !== ctx.actorId || data.owner?.login !== ctx.login || data.parent?.id !== id || data.fork !== true || data.private !== (ctx.forkVisibility === 'private')) throw unstable();
    const actual = await ctx.fork(forkRepoId); if (actual.name !== input.name || actual.parentId !== id) throw unstable();
    if (publishedCommit && (actual.defaultBranch !== ctx.repo.defaultBranch ||
        await ctx.branch(actual, actual.defaultBranch) !== publishedCommit)) throw unstable();
    await ctx.fresh(); note('created', `${forkRepoId}:${input.name}`); await ctx.fresh(); return { sourceRepoId: id, forkRepoId, state: 'accepted' };
  } catch { throw unknown(); }
}

export async function forkStatus(adapter: GiteaAdapter, id: number, forkRepoId: number, access: Access, publishedCommit?: string): Promise<ForkStatus> {
  const ctx = await context(adapter, id, access, publishedCommit), fork = await ctx.fork(forkRepoId), base = { sourceRepoId: id, forkRepoId };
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
    await versions(); await authorize();
    let response;
    try { response = await ctx.send<any>(root, '/pulls', 'POST', { title: input.title, body: input.body, base: input.baseBranch, head: `${ctx.login}:${input.headBranch}`, allow_maintainer_edit: false }); }
    catch (error) { if (error instanceof PortalError && error.upstreamStatus === 409) throw new PortalError(409, 'FORK_PULL_CONFLICT', '已有相同来源和目标的开放 PR，请先核对实际 PR。'); throw unknown(); }
    try {
      const verify = (raw: unknown) => {
        const result = mapPull(raw);
        if (result.baseRepoId !== id || result.headRepoId !== fork.id || result.base !== input.baseBranch || result.head !== input.headBranch || result.baseSha !== input.baseSha || result.headSha !== input.headSha || result.author.id !== ctx.actorId || result.author.login !== ctx.login || result.state !== 'open' || result.merged) throw unstable(); return result;
      };
      if (response.status !== 201) throw unstable(); const returned = verify(response.data); await ctx.fresh();
      const current = verify((await ctx.send(root, `/pulls/${returned.number}`)).data); if (current.number !== returned.number) throw unstable();
      await ctx.commit(ctx.repo, input.baseSha); await ctx.commit(fork, input.headSha); await versions(); await authorize();
      await ctx.fresh(); const latest = verify((await ctx.send(root, `/pulls/${returned.number}`)).data); if (latest.number !== returned.number) throw unstable();
      await versions(); await authorize(); note('created', `${input.headRepoId}:${input.baseSha}:${latest.number}`); await versions(); await authorize(); return latest;
    } catch { throw unknown(); }
  } finally { active.delete(key); }
}
