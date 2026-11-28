import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { requireManagementGrant } from './management-auth';
import { parseProjectEventPage } from './project-event-contract';
import type { ProjectEventStore } from './project-event-store';

export type ProjectEventAccess = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const changed = () => new PortalError(409, 'PROJECT_EVENT_ACCESS_CHANGED', '事件读取的当前会话、来源或仓库授权已变化，消费位置未推进。');
function actor(identity: Identity) {
  requireManagementGrant(identity, 'write:user');
  if (!Number.isSafeInteger(identity.user.id) || identity.user.id <= 0 || !identity.accessToken || /[\r\n\0]/.test(identity.accessToken)) throw changed();
  return hash([identity.user.id, identity.user.login, identity.accessToken, [...identity.oauthScopes!].sort()]);
}
function repository(repo: Repository, id: number) {
  if (!repo.permissions.read) throw missing();
  if (repo.id !== id || !Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(repo.ownerId) || repo.ownerId! <= 0 || !['individual', 'organization'].includes(repo.ownerType!) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(repo.owner) || !repo.name || Buffer.byteLength(repo.name) > 255 || Buffer.from(repo.name).toString('utf8') !== repo.name || /[\\/?#\x00-\x1f\x7f-\x9f]/.test(repo.name) || ['.', '..'].includes(repo.name) || !repo.createdAt || !Number.isFinite(Date.parse(repo.createdAt)) || !['private', 'campus'].includes(repo.visibility) || [repo.archived, repo.permissions.write, repo.permissions.admin, repo.projectsEnabled, repo.issuesEnabled, repo.pullsEnabled].some(v => typeof v !== 'boolean') || !repo.projectsEnabled || !repo.issuesEnabled || !repo.pullsEnabled) throw changed();
  return { binding: hash([repo.id, repo.ownerId, repo.ownerType, repo.owner, repo.name, repo.createdAt]), current: hash([repo.id, repo.ownerId, repo.ownerType, repo.owner, repo.name, repo.createdAt, repo.visibility, repo.archived, repo.permissions, repo.projectsEnabled, repo.issuesEnabled, repo.pullsEnabled]) };
}
export function projectEventStream(origin: string, repo: Repository, actorId: number) { return { id: hash([origin, actorId, repo.id]), binding: repository(repo, repo.id).binding, actor: actorId, repository: repo.id }; }
export async function consumeProjectEventPage(adapter: GiteaAdapter, id: number, access: ProjectEventAccess, store: ProjectEventStore) {
  const first = await access(id), identity = structuredClone(first.identity), actorKey = actor(identity), source = structuredClone(first.repo), repoKey = repository(source, id), origin = adapter.config.giteaUrl;
  const fresh = async () => {
    if (origin !== adapter.config.giteaUrl || actor(first.identity) !== actorKey) throw changed();
    const current = await access(id);
    if (origin !== adapter.config.giteaUrl || actor(first.identity) !== actorKey || actor(current.identity) !== actorKey || repository(current.repo, id).current !== repoKey.current) throw changed();
  };
  await fresh();
  const stream = projectEventStream(origin, source, identity.user.id), checkpoint = store.checkpoint(stream);
  const root = `/api/v1/repos/${encodeURIComponent(source.owner)}/${encodeURIComponent(source.name)}/projects/events/reliable`, query = checkpoint ? '?cursor=' + encodeURIComponent(checkpoint.cursor) : '';
  const response = await adapter.request(root + query, identity, {}, 'bytes');
  await fresh();
  const page = parseProjectEventPage(response, { actorId: identity.user.id, repositoryId: id, ...(checkpoint ? { cursor: checkpoint.cursor, epoch: checkpoint.epoch, coverageObservedUnix: checkpoint.coverageObservedUnix } : {}) });
  await fresh();
  return store.commit(stream, checkpoint?.version || 0, page);
}
