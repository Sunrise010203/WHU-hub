import type { ForkSyncPreview, Repository } from '../shared/contracts';
import type { GiteaAdapter } from './gitea';
import { missing, PortalError, validCommit, type Identity } from './domain';
import { newName } from './refs';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
const invalid = () => new PortalError(400, 'INVALID_FORK_SYNC_PREVIEW_REQUEST', '请提供双仓库的准确分支和完整提交编号。');
const bad = () => new PortalError(502, 'INVALID_FORK_SYNC_PREVIEW_RESPONSE', '代码服务未返回完整有效的提交父图。');
const stale = () => new PortalError(409, 'STALE_FORK_SYNC_PREVIEW', '仓库或分支版本已变化，请刷新后重新查看。');
const large = () => new PortalError(413, 'FORK_SYNC_PREVIEW_TOO_LARGE', '提交父图超过预览预算，不能判断同步关系。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_FORK_SYNC_PREVIEW', '当前仅支持非空、非归档原始仓库与直接 Fork。');
const rootOf = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
const sameRepo = (a: Repository, b: Repository) => a.id === b.id && a.ownerId === b.ownerId && a.owner === b.owner && a.name === b.name && a.visibility === b.visibility && a.fork === b.fork && a.parentId === b.parentId;

export function forkSyncPreviewEnabled(env: NodeJS.ProcessEnv): boolean {
  const value = env.WEB_FORK_SYNC_PREVIEW_ENABLED;
  if (value !== undefined && !['true', 'false'].includes(value)) throw Error('WEB_FORK_SYNC_PREVIEW_ENABLED must be true or false');
  return value === 'true';
}
export function forkSyncPreviewId(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw invalid(); return Number(value);
}
export function validateForkSyncPreview(raw: unknown): { upstreamBranch: string; upstream: string; forkBranch: string; fork: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 4 || Object.keys(raw).some(k => !['upstreamBranch', 'upstream', 'forkBranch', 'fork'].includes(k))) throw invalid();
  const x = raw as Record<string, unknown>;
  try { return { upstreamBranch: newName(x.upstreamBranch), upstream: validCommit(x.upstream), forkBranch: newName(x.forkBranch), fork: validCommit(x.fork) }; } catch { throw invalid(); }
}

export async function forkSyncPreview(adapter: GiteaAdapter, id: number, forkId: number, raw: unknown, access: Access): Promise<ForkSyncPreview> {
  const input = validateForkSyncPreview(raw);
  if (![id, forkId].every(x => Number.isSafeInteger(x) && x > 0) || id === forkId) throw invalid();
  const deadline = Date.now() + 30000;
  const budget = () => { if (Date.now() >= deadline) throw new PortalError(503, 'FORK_SYNC_PREVIEW_TIMEOUT', '提交父图读取超时，未判断同步关系。'); };
  const read = async <T>(fn: () => Promise<T>) => { budget(); const result = await fn(); budget(); return result; };
  const initial = await read(() => access(id)), identity = initial.identity, actorId = identity.user.id, login = identity.user.login;
  const authorized = async (repoId: number) => {
    const current = await read(() => access(repoId));
    if (current.identity.user.id !== actorId || current.identity.user.login !== login || !current.repo.permissions.read) throw missing();
    const repo = current.repo;
    if (repo.id !== repoId || !Number.isSafeInteger(repo.ownerId) || repo.ownerId! <= 0 || !repo.owner || !repo.name || typeof repo.fork !== 'boolean' || typeof repo.archived !== 'boolean') throw bad();
    if (repo.archived || repo.empty !== false) throw unsupported(); return repo;
  };
  const upstream = await authorized(id), fork = await authorized(forkId);
  const relation = (u: Repository, f: Repository) => {
    if (u.fork !== false) throw unsupported();
    if (f.fork !== true || f.parentId !== id || u.visibility !== f.visibility) throw missing();
  };
  relation(upstream, fork); if (!sameRepo(initial.repo, upstream)) throw stale();
  const verifyAccess = async () => {
    const u = await authorized(id), f = await authorized(forkId); relation(u, f);
    if (!sameRepo(upstream, u) || !sameRepo(fork, f)) throw stale();
  };
  const branches = async () => {
    for (const [repo, name, sha] of [[upstream, input.upstreamBranch, input.upstream], [fork, input.forkBranch, input.fork]] as const) {
      const r = await read(() => adapter.request<{ name: string; commit: { id: string } }>(rootOf(repo) + '/branches/' + encodeURIComponent(name), identity));
      if (r.status !== 200) throw bad(); if (r.data?.name !== name || r.data.commit?.id !== sha) throw stale();
    }
  };
  await branches(); await verifyAccess();
  let bytes = 0;
  // No shared cache: every SHA is proved in its own repository, including shared ancestors.
  const graphs = [new Map<string, string[]>(), new Map<string, string[]>()];
  const commit = async (repo: Repository, graph: Map<string, string[]>, sha: string) => {
    if (graph.has(sha)) return graph.get(sha)!;
    if (graph.size >= 128) throw large();
    const r = await read(() => adapter.request<Buffer>(rootOf(repo) + '/git/commits/' + sha + '?stat=false&verification=false&files=false', identity, {}, 'bytes'));
    if (r.status !== 200 || !/^application\/json(?:;|$)/i.test(r.headers.get('content-type') || '')) throw bad();
    bytes += r.data.byteLength; if (bytes > 8 * 1024 * 1024) throw large();
    let data: any; try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.data)); } catch { throw bad(); }
    if (data?.sha !== sha || !Array.isArray(data.parents)) throw bad(); if (data.parents.length > 16) throw large();
    const parents: string[] = data.parents.map((p: any) => { if (typeof p?.sha !== 'string' || !/^[a-f0-9]{40}$/.test(p.sha) || p.sha === sha) throw bad(); return p.sha; });
    if (new Set(parents).size !== parents.length) throw bad();
    graph.set(sha, parents); return parents;
  };
  const walk = async (repo: Repository, graph: Map<string, string[]>, head: string) => {
    const active = new Set<string>(), done = new Set<string>();
    const visit = async (sha: string): Promise<void> => {
      if (active.has(sha)) throw bad(); if (done.has(sha)) return;
      active.add(sha); const parents = await commit(repo, graph, sha);
      for (const parent of parents) await visit(parent);
      active.delete(sha); done.add(sha);
    };
    await visit(head);
  };
  await commit(upstream, graphs[0], input.upstream); await commit(fork, graphs[1], input.fork);
  if (input.upstream !== input.fork) { await walk(upstream, graphs[0], input.upstream); await walk(fork, graphs[1], input.fork); }
  for (const [sha, parents] of graphs[0]) if (graphs[1].has(sha) && JSON.stringify(parents) !== JSON.stringify(graphs[1].get(sha))) throw bad();
  let state: ForkSyncPreview['state'] = 'identical';
  if (input.upstream !== input.fork) {
    if (![...graphs[0].keys()].some(sha => graphs[1].has(sha))) throw new PortalError(422, 'UNRELATED_FORK_HISTORY', '两个分支没有已证实的共同祖先，不能提供同步建议。');
    state = graphs[0].has(input.fork) ? 'fork-behind' : graphs[1].has(input.upstream) ? 'fork-ahead' : 'both-have-unique-commits';
  }
  await verifyAccess(); await branches(); await verifyAccess(); budget();
  return { upstreamRepoId: id, forkRepoId: forkId, upstreamBranch: input.upstreamBranch, forkBranch: input.forkBranch, upstreamSha: input.upstream, forkSha: input.fork, state };
}
