import type { Repository } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { mapPull } from './collaboration';
import { missing, PortalError, validCommit, type Identity } from './domain';
import { newName } from './refs';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
type Guard = (identity: Identity, repo: Repository, sha: string, branch: string) => Promise<void>;
const changed = () => new PortalError(409, 'FORK_MERGE_CONTEXT_CHANGED', '双方仓库、PR 或分支版本已变化，请重新读取差异并确认。');
const key = (r: Repository) => JSON.stringify([r.id, r.ownerId, r.owner, r.name, r.visibility, r.fork, r.parentId, r.archived, r.pullsEnabled]);
const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
export async function mergeForkPull(adapter: GiteaAdapter, id: number, number: number, raw: unknown, access: Access, guard: Guard) {
  const invalid = () => new PortalError(400, 'INVALID_FORK_MERGE', '合并需要确认双仓库、完整 SHA 和分支；仅支持普通合并。');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 7 || Object.keys(raw).some(k => !['headRepoId', 'baseSha', 'headSha', 'baseBranch', 'headBranch', 'method', 'confirm'].includes(k))) throw invalid();
  const input = raw as { headRepoId: number; baseSha: string; headSha: string; baseBranch: string; headBranch: string; method: string; confirm: boolean };
  if (!Number.isSafeInteger(input.headRepoId) || input.headRepoId <= 0 || input.headRepoId === id || input.method !== 'merge' || input.confirm !== true) throw invalid();
  try { validCommit(input.baseSha); validCommit(input.headSha); newName(input.baseBranch); newName(input.headBranch); } catch { throw invalid(); }
  const first = await access(id), actor = JSON.stringify([first.identity.user.id, first.identity.user.login]);
  const authorized = async (repoId: number) => {
    const value = await access(repoId);
    if (JSON.stringify([value.identity.user.id, value.identity.user.login]) !== actor || value.repo.id !== repoId || !value.repo.permissions.read) throw missing(); return value;
  };
  const read = async () => {
    const { identity, repo: target } = await authorized(id), { repo: source } = await authorized(input.headRepoId);
    if (!target.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '合并需要目标项目写入权限。');
    if (target.archived || source.archived || target.empty || source.empty || target.pullsEnabled !== true || target.fork !== false || source.fork !== true || source.parentId !== id || source.visibility !== target.visibility || !target.ownerId || !source.ownerId) throw changed();
    const pull = mapPull((await adapter.request<any>(root(target) + `/pulls/${number}`, identity)).data);
    if (pull.number !== number || pull.baseRepoId !== id || pull.headRepoId !== source.id || pull.state !== 'open' || pull.merged || pull.mergeable !== true || pull.base !== input.baseBranch || pull.head !== input.headBranch || pull.baseSha !== input.baseSha || pull.headSha !== input.headSha) throw changed();
    for (const [repo, branch, sha] of [[target, input.baseBranch, input.baseSha], [source, input.headBranch, input.headSha]] as const) {
      const value = (await adapter.request<any>(root(repo) + '/branches/' + encodeURIComponent(branch), identity)).data;
      if (value?.name !== branch || value.commit?.id !== sha) throw changed();
      const commit = (await adapter.request<any>(root(repo) + '/git/commits/' + sha + '?stat=false&verification=false&files=false', identity)).data;
      if (commit?.sha !== sha) throw changed();
    }
    return { identity, target, source, pull };
  };
  const before = await read(); if (key(first.repo) !== key(before.target)) throw changed();
  await guard(before.identity, before.target, input.headSha, input.baseBranch);
  const latest = await read(); if (key(latest.target) !== key(before.target) || key(latest.source) !== key(before.source)) throw changed();
  // Source head is checked atomically by Gitea. Target may advance under native
  // merge/protection policy; baseSha is a preflight observation, not a base CAS.
  try {
    const response = await adapter.request<unknown>(root(latest.target) + `/pulls/${number}/merge`, latest.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: 'merge', head_commit_id: input.headSha, force_merge: false, merge_when_checks_succeed: false, delete_branch_after_merge: false }) });
    if (response.status !== 200 && response.status !== 204) throw changed();
    const after = mapPull((await adapter.request<any>(root(latest.target) + `/pulls/${number}`, latest.identity)).data);
    if (!after.merged || after.state !== 'closed' || after.number !== number || after.baseRepoId !== id || after.headRepoId !== input.headRepoId || after.headSha !== input.headSha || after.base !== input.baseBranch || after.head !== input.headBranch) throw changed();
    const target = await authorized(id), source = await authorized(input.headRepoId);
    if (!target.repo.permissions.write || key(target.repo) !== key(before.target) || key(source.repo) !== key(before.source)) throw changed();
    return { merged: true as const, number, baseRepoId: id, headRepoId: input.headRepoId, headSha: input.headSha };
  } catch (error) {
    if (error instanceof PortalError && error.upstreamStatus === 409) throw new PortalError(409, 'FORK_MERGE_REJECTED', '原生服务拒绝合并：来源版本、保护规则或检查不满足；请刷新核对。');
    throw new PortalError(409, 'FORK_MERGE_UNCERTAIN', '合并结果待核对，可能已经完成；请只读查看同一 PR，不要重发。');
  }
}
