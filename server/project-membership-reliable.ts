import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import type { NativeMembershipContext } from '../shared/project-membership';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { requireManagementGrant } from './management-auth';
import { parseMembershipContext } from './project-membership-contract';

export type MembershipAccess = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export const membershipHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const membershipChanged = () => new PortalError(409, 'PROJECT_MEMBERSHIP_CHANGED', '项目成员上下文或当前授权已变化，请重新读取核对。');
const bad = () => new PortalError(502, 'INVALID_PROJECT_MEMBERSHIP_RESPONSE', '代码服务未返回完整且可核对的原生项目成员上下文。');
const nonnegative = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const positive = (v: unknown): v is number => nonnegative(v) && v > 0;

function actorKey(identity: Identity) {
  requireManagementGrant(identity, 'write:user');
  if (!positive(identity.user.id) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(identity.user.login) || !identity.accessToken || /[\r\n\0]/.test(identity.accessToken)) throw bad();
  return membershipHash([identity.user.id, identity.user.login, identity.accessToken, [...identity.oauthScopes!].sort()]);
}
function repoKey(repo: Repository, id: number) {
  if (!repo.permissions.read) throw missing();
  if (repo.id !== id || !positive(repo.ownerId) || !['individual', 'organization'].includes(repo.ownerType!) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(repo.owner) || !repo.name || Buffer.byteLength(repo.name) > 255 || Buffer.from(repo.name).toString('utf8') !== repo.name || /[\\/?#\x00-\x1f\x7f-\x9f]/.test(repo.name) || ['.', '..'].includes(repo.name) || !['private', 'campus'].includes(repo.visibility) || typeof repo.createdAt !== 'string' || !Number.isFinite(Date.parse(repo.createdAt)) || [repo.archived, repo.permissions.write, repo.permissions.admin, repo.projectsEnabled, repo.issuesEnabled, repo.pullsEnabled].some(v => typeof v !== 'boolean')) throw bad();
  if (!repo.projectsEnabled || !repo.issuesEnabled || !repo.pullsEnabled) throw new PortalError(422, 'PROJECT_MEMBERSHIP_UNIT_DISABLED', '完整项目成员读取需要Projects、Issue及PR单元都开启。');
  return membershipHash([repo.id, repo.ownerId, repo.ownerType, repo.owner, repo.name, repo.createdAt, repo.visibility, repo.archived, repo.permissions, repo.projectsEnabled, repo.issuesEnabled, repo.pullsEnabled]);
}

export async function openMembershipSession(adapter: GiteaAdapter, id: number, projectId: number, access: MembershipAccess) {
  if (!positive(id) || !positive(projectId)) throw bad();
  const first = await access(id), identity = first.identity, actor = actorKey(identity), origin = adapter.config.giteaUrl;
  const source = structuredClone(first.repo), repoBound = repoKey(source, id), root = `/api/v1/repos/${encodeURIComponent(source.owner)}/${encodeURIComponent(source.name)}/projects/${projectId}/membership/reliable`;
  const check = () => { if (actorKey(identity) !== actor || adapter.config.giteaUrl !== origin) throw membershipChanged(); };
  const fresh = async () => {
    check(); const current = await access(id); check();
    if (actorKey(current.identity) !== actor || repoKey(current.repo, id) !== repoBound) throw membershipChanged();
    return structuredClone(current.repo);
  };
  const binding = () => { check(); return membershipHash([actor, origin, id, projectId, repoBound]); };
  const observe = async (targets: number[]) => {
    if (!Array.isArray(targets) || targets.length < 1 || targets.length > 20 || targets.some(t => !nonnegative(t)) || new Set(targets).size !== targets.length) throw new PortalError(422, 'INVALID_PROJECT_MEMBERSHIP_SELECTION', '请明确选择1至20个不重复的原生成员或项目级操作。');
    targets = [...targets];
    let contexts: NativeMembershipContext[] = [], expected: string | undefined;
    for (let round = 0; round < 3; round++) {
      contexts = []; let common: string | undefined; const endpoints = new Map<number, string>();
      for (const targetId of targets) {
        await fresh(); const response = await adapter.request(root + `?target_id=${targetId}`, identity, {}, 'bytes'); const repo = await fresh();
        const context = parseMembershipContext(response, { repositoryId: id, owner: source.owner, repository: source.name, projectId, targetId });
        if (context.repository_archived !== repo.archived) throw membershipChanged();
        const key = membershipHash([context.projects_write, context.exists, context.project, context.columns, context.members]);
        if (common !== undefined && common !== key) throw membershipChanged(); common = key;
        for (const issue of context.issues) {
          const key = membershipHash([issue, context.other_memberships.filter(r => r.issue_id === issue.issue.id)]), previous = endpoints.get(issue.issue.id);
          if (previous !== undefined && previous !== key) throw membershipChanged(); endpoints.set(issue.issue.id, key);
        }
        contexts.push(context);
      }
      await fresh(); const key = membershipHash(contexts);
      if (expected !== undefined && expected !== key) throw membershipChanged(); expected = key;
    }
    return { contexts, binding: binding() };
  };
  const writable = async (contexts: NativeMembershipContext[], operation: string) => {
    if (!['attach', 'place', 'detach', 'reorder', 'delete-column', 'delete-project'].includes(operation)) throw new PortalError(422, 'INVALID_PROJECT_MEMBERSHIP_OPERATION', '不支持此项目成员操作。');
    const current = await observe(contexts.map(c => c.target_id));
    if (membershipHash(current.contexts) !== membershipHash(contexts)) throw membershipChanged();
    for (const context of current.contexts) {
      if (!context.projects_write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要当前Projects单元写入权限。');
      if (context.repository_archived) throw new PortalError(409, 'REPO_ARCHIVED', '归档仓库不能修改项目成员。');
      if (!context.exists) throw missing();
      if (context.project!.is_closed && operation !== 'delete-project') throw new PortalError(409, 'PROJECT_CLOSED', '已关闭项目只允许显式删除项目。');
    }
    await fresh(); return current;
  };
  return { identity, root, observe, fresh, binding, writable };
}
