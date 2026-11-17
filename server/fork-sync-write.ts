import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import type { ForkSyncSelection, ForkSyncWritePlan, ForkSyncWriteRequest, ForkSyncWriteResult } from '../shared/fork-sync-write';
import type { Repository } from '../shared/contracts';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import type { ForkAudit } from './forks';
import { newName } from './refs';
import { requireManagementGrant, writeFlag } from './management-auth';
import { withBareGit, type BareGit } from './git-process';
import { prepareForkSyncGit } from './fork-sync-git';
import { requireGitFilter, classifyLeasePush } from './git-append';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
interface Config { executable: string; allowSameRepository?: true }
export interface ForkSyncRuntime { withGit: typeof withBareGit; prepare: typeof prepareForkSyncGit }
const runtime: ForkSyncRuntime = { withGit: withBareGit, prepare: prepareForkSyncGit };
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const invalid = () => new PortalError(400, 'INVALID_FORK_SYNC_WRITE', '请提供准确双版本，明确确认历史副本保留及现有PR可能发布来源分支。');
const bad = () => new PortalError(502, 'INVALID_FORK_SYNC_RESPONSE', '同步所需原生身份或对象信息不完整。');
const changed = () => new PortalError(409, 'FORK_SYNC_CHANGED', '同步版本或当前授权已变化，请重新读取并核对。');
const uncertain = () => new PortalError(503, 'FORK_SYNC_UNCERTAIN', '同步可能已应用，请只读核对本人Fork，不要自动重试或回滚。');
const unavailable = () => new PortalError(503, 'FORK_SYNC_GIT_UNAVAILABLE', '当前环境不能安全计算或写入同步。');
const exactSha = (v: unknown): string => { if (typeof v !== 'string' || !/^(?!0{40}$)[a-f0-9]{40}$/.test(v)) throw invalid(); return v; };
const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;

export function forkSyncWriteConfig(env: NodeJS.ProcessEnv) {
  const executable = env.WEB_FORK_SYNC_GIT_PATH;
  if (executable !== undefined && (!isAbsolute(executable) || /[\r\n\0]/.test(executable))) throw Error('WEB_FORK_SYNC_GIT_PATH must be an absolute executable path');
  return { enabled: writeFlag(env, 'WEB_FORK_SYNC_WRITE_ENABLED'), executable: executable || 'git' };
}
function object(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || Object.keys(raw).some(k => !keys.includes(k))) throw invalid();
  return raw as Record<string, unknown>;
}
const selectionKeys = ['upstreamBranch', 'upstream', 'forkBranch', 'fork'];
function selection(v: Record<string, unknown>): ForkSyncSelection {
  try { return { upstreamBranch: newName(v.upstreamBranch), upstream: exactSha(v.upstream), forkBranch: newName(v.forkBranch), fork: exactSha(v.fork) }; } catch { throw invalid(); }
}
export function validateForkSyncSelection(raw: unknown): ForkSyncSelection { return selection(object(raw, selectionKeys)); }
export function validateForkSyncWrite(raw: unknown): ForkSyncWriteRequest {
  const v = object(raw, [...selectionKeys, 'expectedRevision', 'confirm', 'nonAtomic', 'confirmHistoryRetained', 'confirmPullPublication']);
  if (typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true || v.confirmHistoryRetained !== true || v.confirmPullPublication !== true) throw invalid();
  return { ...selection(v), expectedRevision: v.expectedRevision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true };
}
function actorKey(i: Identity) {
  requireManagementGrant(i, 'write:user');
  if (!i.accessToken || /[\r\n\0]/.test(i.accessToken) || !Number.isSafeInteger(i.user.id) || i.user.id <= 0 || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(i.user.login)) throw bad();
  return hash([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]);
}
function repoKey(r: Repository, id: number) {
  if (r.id !== id || !r.permissions.read) throw missing();
  if (!Number.isSafeInteger(r.ownerId) || r.ownerId! <= 0 || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(r.owner) || typeof r.name !== 'string' || !r.name || Buffer.byteLength(r.name) > 255 || Buffer.from(r.name).toString('utf8') !== r.name || /[\\/\x00-\x1f\x7f-\x9f?#]/.test(r.name) || ['.', '..'].includes(r.name) || typeof r.createdAt !== 'string' || !Number.isFinite(Date.parse(r.createdAt)) || !['private', 'campus'].includes(r.visibility) || typeof r.fork !== 'boolean' || typeof r.archived !== 'boolean' || typeof r.empty !== 'boolean') throw bad();
  if (r.archived || r.empty) throw new PortalError(422, 'UNSUPPORTED_FORK_SYNC_WRITE', '当前只支持非空非归档上游与本人个人直接Fork。');
  return hash([r.id, r.ownerId, r.ownerType, r.owner, r.name, r.createdAt, r.visibility, r.fork, r.parentId ?? null, r.archived, r.empty, r.permissions]);
}
async function authority(adapter: GiteaAdapter, id: number, forkId: number, input: ForkSyncSelection, access: Access, allowSameRepository?: true) {
  const sameRepository = id === forkId;
  if (![id, forkId].every(x => Number.isSafeInteger(x) && x > 0) || sameRepository && (allowSameRepository !== true || input.upstreamBranch.toUpperCase() === input.forkBranch.toUpperCase())) throw invalid();
  const a = await access(id), identity = a.identity, actor = actorKey(identity), actorId = identity.user.id, origin = adapter.config.giteaUrl;
  const b = await access(forkId); if (actorKey(b.identity) !== actor || actorKey(identity) !== actor) throw changed();
  const upstream = structuredClone(a.repo), fork = structuredClone(b.repo), upstreamKey = repoKey(upstream, id), forkKey = repoKey(fork, forkId);
  const relation = (u: Repository, f: Repository) => {
    if (!sameRepository && (f.fork !== true || f.ownerType !== 'individual' || f.ownerId !== identity.user.id || f.owner !== identity.user.login || f.visibility !== u.visibility)) throw new PortalError(422, 'UNSUPPORTED_FORK_SYNC_WRITE', '跨仓库需要本人个人Fork及已证实的上游父链。');
    if (!f.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '操作需要来源分支仓库当前写入权限。');
  };
  relation(upstream, fork);
  const parents: Array<[number, string]> = [];
  if (!sameRepository) {
    const seen = new Set([forkId]); let current = fork;
    for (;;) {
      const parent = current.parentId;
      if (current.fork !== true || !Number.isSafeInteger(parent) || parent! <= 0 || seen.has(parent!)) throw new PortalError(422, 'UNSUPPORTED_FORK_SYNC_WRITE', 'Fork父链不完整或存在循环。');
      if (parent === id) break;
      if (parents.length >= 16) throw new PortalError(413, 'FORK_SYNC_NETWORK_LIMIT', 'Fork父链超过完整核对预算。');
      seen.add(parent!); const node = await access(parent!);
      if (actorKey(node.identity) !== actor || actorKey(identity) !== actor) throw changed();
      const key = repoKey(node.repo, parent!);
      if (node.repo.visibility !== upstream.visibility) throw new PortalError(422, 'UNSUPPORTED_FORK_SYNC_WRITE', 'Fork父链可见性不一致。');
      parents.push([parent!, key]); current = structuredClone(node.repo);
    }
  }
  const fresh = async () => {
    for (const [repoId, expected] of [[id, upstreamKey], [forkId, forkKey], ...parents] as const) {
      const current = await access(repoId);
      if (actorKey(current.identity) !== actor || actorKey(identity) !== actor || repoKey(current.repo, repoId) !== expected || adapter.config.giteaUrl !== origin) throw changed();
    }
  };
  const heads = async (forkSha = input.fork) => {
    await fresh();
    for (const [repo, branch, sha] of [[upstream, input.upstreamBranch, input.upstream], [fork, input.forkBranch, forkSha]] as const) {
      const r = await adapter.request<{ name: string; commit: { id: string } }>(root(repo) + '/branches/' + encodeURIComponent(branch), identity);
      await fresh(); if (r.status !== 200 || r.data?.name !== branch || r.data.commit?.id !== sha) throw changed();
    }
    await fresh();
  };
  await heads();
  return { identity, actorId, upstream, fork, fresh, heads, origin, binding: hash([origin, actor, upstreamKey, forkKey, parents, input, sameRepository ? 'same-repository-conflict-source-merge' : 'ancestor-to-personal-fork-history-transfer']) };
}
async function compute<T>(adapter: GiteaAdapter, id: number, forkId: number, input: ForkSyncSelection, access: Access, config: Config, engine: ForkSyncRuntime, done: (p: { plan: ForkSyncWritePlan; ctx: Awaited<ReturnType<typeof authority>>; git: BareGit; treeSha?: string }) => Promise<T>) {
  const ctx = await authority(adapter, id, forkId, input, access, config.allowSameRepository), { identity, upstream, fork } = ctx;
  for (const repo of [upstream, fork]) { await ctx.fresh(); await requireGitFilter(adapter, identity, repo); await ctx.fresh(); }
  return engine.withGit({ origin: ctx.origin, token: identity.accessToken!, executable: config.executable }, async git => {
    const run = async (args: string[]) => { const r = await git.run(args); if (r.code !== 0) throw unavailable(); return r.out.toString().trim(); };
    for (const [repo, branch, expected] of [[upstream, input.upstreamBranch, input.upstream], [fork, input.forkBranch, input.fork]] as const) {
      await ctx.fresh();
      await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', `${ctx.origin}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}.git`, `refs/heads/${branch}`]);
      await ctx.fresh(); if (await run(['rev-parse', 'FETCH_HEAD']) !== expected) throw changed();
    }
    const result = await engine.prepare(git, input.upstream, input.fork); await ctx.heads();
    const treeSha = result.state === 'merge' ? result.treeSha : result.state === 'conflict' ? undefined : exactSha(await run(['rev-parse', `${result.headSha}^{tree}`]));
    const data = { ...input, upstreamRepoId: id, forkRepoId: forkId, state: result.state, ...(treeSha ? { treeSha } : {}), nonAtomic: true as const, historyRetained: true as const, pullPublicationPossible: true as const, mergePolicy: 'builtin-text-no-renames-ignore-attributes' as const };
    const plan: ForkSyncWritePlan = { ...data, revision: hash(['fork-sync-write-v3-full-history-lineage', ctx.binding, data]) };
    await ctx.heads(); return done({ plan, ctx, git, treeSha });
  });
}
export async function readForkSyncPlan(adapter: GiteaAdapter, id: number, forkId: number, raw: unknown, access: Access, config: Config, engine: ForkSyncRuntime = runtime): Promise<ForkSyncWritePlan> {
  let finalCheck!: () => Promise<void>;
  const plan = await compute(adapter, id, forkId, validateForkSyncSelection(raw), access, config, engine, async ({ plan, ctx }) => { finalCheck = () => ctx.heads(); return plan; });
  await finalCheck(); return plan;
}
export async function writeForkSync(adapter: GiteaAdapter, id: number, forkId: number, raw: unknown, access: Access, config: Config, audit: ForkAudit, engine: ForkSyncRuntime = runtime): Promise<ForkSyncWriteResult> {
  const input = validateForkSyncWrite(raw), selected = selection(input as unknown as Record<string, unknown>);
  let dispatched = false, definiteRefusal = false, recordUncertain: (() => void) | undefined, finalCheck!: () => Promise<void>;
  try { const result = await compute<ForkSyncWriteResult>(adapter, id, forkId, selected, access, config, engine, async ({ plan, ctx, git, treeSha }) => {
    if (plan.revision !== input.expectedRevision) throw changed();
    if (plan.state === 'conflict') throw new PortalError(409, 'FORK_SYNC_CONFLICT', '所选版本存在合并冲突，未派发写入，请显式解决冲突。');
    if (plan.state !== 'merge' && plan.state !== 'fast-forward') throw new PortalError(422, 'FORK_SYNC_NO_CHANGE', 'Fork已包含所选上游版本，未派发写入。');
    if (!treeSha) throw bad();
    let commitSha = input.upstream;
    const detail = () => JSON.stringify({ upstreamRepoId: id, forkRepoId: forkId, upstreamSha: input.upstream, previousForkSha: input.fork, commitSha, selectionHash: hash(selected), revision: plan.revision, method: plan.state });
    const record = (event: string) => audit(event, forkId, ctx.actorId, commitSha, detail());
    recordUncertain = () => record('fork.sync.uncertain');
    if (plan.state === 'merge') {
      await ctx.fresh(); const { data: author } = await adapter.request<{ id: number; login: string; email: string }>('/api/v1/user', ctx.identity); await ctx.fresh();
      if (author.id !== ctx.identity.user.id || author.login !== ctx.identity.user.login || typeof author.email !== 'string' || author.email.length > 254 || !/^[^\s<>\x00-\x1f\x7f]+@[^\s<>\x00-\x1f\x7f]+$/.test(author.email) || Buffer.from(author.email).toString('utf8') !== author.email) throw bad();
      const child = await git.run(['-c', `user.name=${author.login}`, '-c', `user.email=${author.email}`, 'commit-tree', treeSha, '-p', input.fork, '-p', input.upstream], Buffer.from('Sync confirmed upstream into personal Fork\n'));
      if (child.code !== 0) throw unavailable(); commitSha = exactSha(child.out.toString().trim());
      const parents = await git.run(['rev-list', '--parents', '-n', '1', commitSha]); if (parents.code !== 0 || parents.out.toString().trim() !== `${commitSha} ${input.fork} ${input.upstream}`) throw bad();
    }
    await ctx.heads(); record('fork.sync.started'); await ctx.heads();
    const ref = `refs/heads/${input.forkBranch}`, remote = `${ctx.origin}/${encodeURIComponent(ctx.fork.owner)}/${encodeURIComponent(ctx.fork.name)}.git`;
    dispatched = true;
    const pushed = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${ref}:${input.fork}`, remote, `${commitSha}:${ref}`]);
    const outcome = classifyLeasePush(pushed.code, pushed.out.toString(), commitSha, ref);
    if (outcome === 'stale' || outcome === 'rejected') { definiteRefusal = true; throw outcome === 'stale' ? changed() : new PortalError(409, 'FORK_SYNC_REJECTED', '原生Git拒绝同步，请核对分支保护及当前权限。'); }
    if (outcome !== 'accepted') throw uncertain();
    await ctx.heads(commitSha);
    const { data: actual, status } = await adapter.request<{ sha: string; commit: { tree: { sha: string } }; parents: Array<{ sha: string }> }>(root(ctx.fork) + '/git/commits/' + commitSha + '?stat=false&verification=false&files=false', ctx.identity);
    if (status !== 200 || actual?.sha !== commitSha || actual.commit?.tree?.sha !== treeSha || plan.state === 'merge' && (actual.parents?.length !== 2 || actual.parents[0].sha !== input.fork || actual.parents[1].sha !== input.upstream)) throw uncertain();
    await ctx.heads(commitSha); record('fork.sync.completed'); finalCheck = () => ctx.heads(commitSha);
    return { upstreamRepoId: id, forkRepoId: forkId, upstreamSha: input.upstream, previousForkSha: input.fork, commitSha, treeSha, method: plan.state, nonAtomic: true, historyRetained: true, pullPublicationPossible: true };
  }); await finalCheck(); return result; } catch (error) {
    // Cleanup and the final authorization check both precede releasing a result.
    if (dispatched && !definiteRefusal) { try { recordUncertain?.(); } catch { /* No replay, rollback or compensating write. */ } throw uncertain(); }
    throw error;
  }
}
