import type { Repository } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { mapPull } from './collaboration';
import { missing, PortalError, validCommit, type Identity } from './domain';
import { newName } from './refs';
import { forkReadAuthority } from './fork-read-authority';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
type Guard = (identity: Identity, repo: Repository, sha: string, branch: string) => Promise<void>;
type Result = { merged: true; number: number; baseRepoId: number; headRepoId: number; headSha: string };
const changed = () => new PortalError(409, 'FORK_MERGE_CONTEXT_CHANGED', '双方仓库、PR 或分支版本已变化，请重新读取差异并确认。');
const bad = () => new PortalError(502, 'INVALID_FORK_MERGE_RESPONSE', '代码服务未返回准确的 PR 或合并提交身份。');
const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
export async function mergeForkPull(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: Access, guard: Guard, audit: (result: Result, actor: number) => void = () => {}) {
  const invalid = () => new PortalError(400, 'INVALID_FORK_MERGE', '合并需要确认双仓库、完整 SHA 和分支；仅支持普通合并。');
  if (![id, number].every(n => Number.isSafeInteger(n) && n > 0) || !raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 7 || Object.keys(raw).some(k => !['headRepoId', 'baseSha', 'headSha', 'baseBranch', 'headBranch', 'method', 'confirm'].includes(k))) throw invalid();
  const input = { ...raw } as { headRepoId: number; baseSha: string; headSha: string; baseBranch: string; headBranch: string; method: string; confirm: boolean };
  if (!Number.isSafeInteger(input.headRepoId) || input.headRepoId <= 0 || input.headRepoId === id || input.method !== 'merge' || input.confirm !== true) throw invalid();
  try { input.baseSha = validCommit(input.baseSha); input.headSha = validCommit(input.headSha); input.baseBranch = newName(input.baseBranch); input.headBranch = newName(input.headBranch); } catch { throw invalid(); }
  const authority = await forkReadAuthority(adapter, id, access, { bad, stale: changed, identity: missing }), identity = authority.identity;
  const request = async <T>(path: string, init: RequestInit = {}) => { authority.check(); const response = await adapter.request<T>(path, identity, init); authority.check(); return response; };
  const target = await authority.read(id);
  if (!target.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '合并需要目标项目写入权限。');
  let pullKey: string | undefined;
  const pull = async (merged: boolean) => {
    const response = await request<any>(root(target) + `/pulls/${number}`), raw = response.data;
    if (response.status !== 200 || !Number.isSafeInteger(raw?.id) || raw.id <= 0) throw bad();
    const value = mapPull(raw), key = JSON.stringify([raw.id, value.author.id, value.author.login]);
    if (pullKey !== undefined && key !== pullKey) throw changed();
    pullKey = key;
    if (value.number !== number || value.baseRepoId !== id || value.headRepoId !== input.headRepoId || value.merged !== merged || value.state !== (merged ? 'closed' : 'open') || !merged && value.mergeable !== true || value.base !== input.baseBranch || value.head !== input.headBranch || !merged && value.baseSha !== input.baseSha || value.headSha !== input.headSha) throw changed();
    return raw;
  };
  await pull(false);
  const source = await authority.read(input.headRepoId);
  if (target.archived || source.archived || target.empty || source.empty || target.pullsEnabled !== true || source.fork !== true || source.visibility !== target.visibility || target.fork && (!Number.isSafeInteger(target.parentId) || target.parentId! <= 0 || target.parentId === id)) throw changed();
  await authority.lineage(target, source);
  const branches = async (mergedSha?: string) => {
    for (const [repo, branch, sha] of [[target, input.baseBranch, mergedSha ?? input.baseSha], [source, input.headBranch, input.headSha]] as const) {
      const response = await request<any>(root(repo) + '/branches/' + encodeURIComponent(branch)), value = response.data;
      if (response.status !== 200 || value?.name !== branch || value.commit?.id !== sha) throw changed();
      const commit = await request<any>(root(repo) + '/git/commits/' + sha + '?stat=false&verification=false&files=false');
      if (commit.status !== 200 || commit.data?.sha !== sha) throw bad();
      if (mergedSha && repo.id === id) {
        const parents = commit.data.parents;
        if (!Array.isArray(parents) || parents.length !== 2 || parents.some(p => typeof p?.sha !== 'string' || !/^[a-f0-9]{40}$/.test(p.sha)) || parents[0].sha === parents[1].sha || parents.some(p => p.sha === mergedSha) || parents[1].sha !== input.headSha) throw bad();
      }
    }
  };
  const before = async () => { await authority.fresh(); await pull(false); await branches(); await authority.fresh(); };
  await before();
  await guard(identity, target, input.headSha, input.baseBranch);
  await before();
  // Native head CAS only. The target may advance under native protection/merge policy;
  // the observed baseSha is not an atomic base CAS.
  try {
    const response = await request<unknown>(root(target) + `/pulls/${number}/merge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: 'merge', head_commit_id: input.headSha, force_merge: false, merge_when_checks_succeed: false, delete_branch_after_merge: false }) });
    if (response.status !== 200 && response.status !== 204) throw bad();
  } catch (error) {
    if (error instanceof PortalError && error.upstreamStatus === 409) throw new PortalError(409, 'FORK_MERGE_REJECTED', '原生服务拒绝合并：来源版本、保护规则或检查不满足；请刷新核对。');
    throw new PortalError(409, 'FORK_MERGE_UNCERTAIN', '合并结果待核对，可能已经完成；请只读查看同一 PR，不要重发。');
  }
  try {
    let mergeSha: string | undefined;
    const after = async () => {
      await authority.fresh(); const raw = await pull(true);
      if (typeof raw.merge_commit_sha !== 'string' || !/^[a-f0-9]{40}$/.test(raw.merge_commit_sha) || mergeSha !== undefined && mergeSha !== raw.merge_commit_sha) throw bad();
      mergeSha = raw.merge_commit_sha;
      await branches(mergeSha); await authority.fresh();
    };
    await after();
    const result: Result = { merged: true, number, baseRepoId: id, headRepoId: input.headRepoId, headSha: input.headSha };
    audit(result, identity.user.id); await after(); return result;
  } catch {
    // A409 during readback is not evidence that the already dispatched merge was refused.
    throw new PortalError(409, 'FORK_MERGE_UNCERTAIN', '合并结果待核对，可能已经完成；请只读查看同一 PR，不要重发。');
  }
}
