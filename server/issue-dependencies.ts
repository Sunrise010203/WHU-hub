import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { parseDependencyContext, type DependencyContext } from './issue-dependencies-contract';
import { requireManagementGrant } from './management-auth';
import type { DependencyEdit } from '../shared/issue-dependencies';
export type { DependencyEdit } from '../shared/issue-dependencies';

export type DependencyAccess = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export const dependencyHash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const dependencyChanged = () => new PortalError(409, 'ISSUE_DEPENDENCIES_CHANGED', '依赖上下文或当前授权已变化，请重新读取核对。');
const bad = () => new PortalError(502, 'INVALID_ISSUE_DEPENDENCY_RESPONSE', '代码服务未返回完整且可核对的原生依赖上下文。');
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

function actorKey(identity: Identity) {
  requireManagementGrant(identity, 'write:user');
  if (!positive(identity.user.id) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(identity.user.login) || !identity.accessToken || /[\r\n\0]/.test(identity.accessToken)) throw bad();
  return dependencyHash([identity.user.id, identity.user.login, identity.accessToken, [...identity.oauthScopes!].sort()]);
}
function repoKey(repo: Repository, id: number) {
  if (!repo.permissions.read) throw missing();
  if (repo.id !== id || !positive(repo.ownerId) || !['individual', 'organization'].includes(repo.ownerType!) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(repo.owner) || !repo.name || Buffer.byteLength(repo.name) > 255 || Buffer.from(repo.name).toString('utf8') !== repo.name || /[\\/?#\x00-\x1f\x7f-\x9f]/.test(repo.name) || ['.', '..'].includes(repo.name) || !['private', 'campus'].includes(repo.visibility) || typeof repo.createdAt !== 'string' || !Number.isFinite(Date.parse(repo.createdAt)) || [repo.archived, repo.issuesEnabled, repo.pullsEnabled, repo.permissions.write, repo.permissions.admin].some(v => typeof v !== 'boolean')) throw bad();
  return dependencyHash([repo.id, repo.ownerId, repo.ownerType, repo.owner, repo.name, repo.createdAt, repo.visibility, repo.archived, repo.issuesEnabled, repo.pullsEnabled, repo.permissions]);
}

export async function openDependencySession(adapter: GiteaAdapter, id: number, access: DependencyAccess) {
  if (!positive(id)) throw bad();
  const first = await access(id), identity = first.identity, actor = actorKey(identity), origin = adapter.config.giteaUrl;
  const source = structuredClone(first.repo), known = new Map([[id, repoKey(source, id)]]), root = `/api/v1/repos/${encodeURIComponent(source.owner)}/${encodeURIComponent(source.name)}`;
  const check = () => { if (actorKey(identity) !== actor || adapter.config.giteaUrl !== origin) throw dependencyChanged(); };
  const current = async (repoId: number) => {
    check(); const result = await access(repoId); check(); if (actorKey(result.identity) !== actor) throw dependencyChanged();
    const repo = structuredClone(result.repo), key = repoKey(repo, repoId);
    if (known.has(repoId) && known.get(repoId) !== key) throw dependencyChanged(); known.set(repoId, key); return repo;
  };
  const fresh = async (write = false) => {
    for (const repoId of known.keys()) await current(repoId);
    const repo = await current(id);
    if (write && !repo.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要源项目当前写入权限。');
    if (write && repo.archived) throw new PortalError(409, 'REPO_ARCHIVED', '归档项目不能修改依赖。');
    return repo;
  };
  const binding = () => { check(); return dependencyHash([actor, origin, id, [...known].sort((a, b) => a[0] - b[0])]); };
  const observe = async (edits: DependencyEdit[]) => {
    let contexts: DependencyContext[] = [], expected: string | undefined;
    for (let round = 0; round < 3; round++) {
      contexts = []; const repositories = new Map<number, Repository>(), nodes = new Map<number, string>();
      for (const edit of edits) {
        await current(id);
        const response = await adapter.request(root + `/issues/${edit.number}/dependencies/reliable?dependency_id=${edit.dependencyId}`, identity, {}, 'bytes');
        repositories.set(id, await current(id));
        contexts.push(parseDependencyContext(response, { repositoryId: id, owner: source.owner, repository: source.name, number: edit.number, kind: edit.kind, dependencyId: edit.dependencyId }));
      }
      for (const c of contexts) for (const n of [c.issue, c.dependency, ...c.dependencies, ...c.blocks]) {
        const key = dependencyHash(n); if (nodes.has(n.id) && nodes.get(n.id) !== key) throw dependencyChanged(); nodes.set(n.id, key);
        if (!repositories.has(n.repository_id)) repositories.set(n.repository_id, await current(n.repository_id));
        const repo = repositories.get(n.repository_id)!;
        if (repo.owner !== n.owner || repo.name !== n.repository || (n.kind === 'issue' ? repo.issuesEnabled : repo.pullsEnabled) !== true) throw missing();
      }
      if (contexts.some(c => c.repository_archived !== repositories.get(id)!.archived)) throw dependencyChanged();
      await fresh(); const digest = dependencyHash(contexts);
      if (expected !== undefined && expected !== digest) throw dependencyChanged(); expected = digest;
    }
    return { contexts, binding: binding() };
  };
  return { identity, root, observe, fresh, binding };
}
