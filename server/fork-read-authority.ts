import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import type { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';
import { requireManagementGrant } from './management-auth';
import { readForkLineage } from './fork-lineage';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
type Errors = { bad(): PortalError; stale(): PortalError; identity?(): PortalError };
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

// Only current read authority: this does not grant review writes, source ownership or merge permission.
export async function forkReadAuthority(adapter: GiteaAdapter, id: number, access: Access, errors: Errors) {
  const first = await access(id), identity = first.identity, actorId = identity.user.id, login = identity.user.login, origin = adapter.config.giteaUrl;
  const actorKey = (i: Identity) => {
    requireManagementGrant(i, 'write:user');
    if (!Number.isSafeInteger(i.user.id) || i.user.id <= 0 || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(i.user.login) || !i.accessToken || /[\r\n\0]/.test(i.accessToken)) throw errors.bad();
    return hash([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]);
  };
  const actor = actorKey(identity), known = new Map<number, string>();
  const repoKey = (r: Repository, expected: number) => {
    if (!r.permissions.read) throw missing();
    if (r.id !== expected || !Number.isSafeInteger(r.ownerId) || r.ownerId! <= 0 || !['individual', 'organization'].includes(r.ownerType!) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(r.owner) || !r.name || Buffer.byteLength(r.name) > 255 || Buffer.from(r.name).toString('utf8') !== r.name || /[\\/\x00-\x1f\x7f-\x9f?#]/.test(r.name) || ['.', '..'].includes(r.name) || !['private', 'campus'].includes(r.visibility) || typeof r.createdAt !== 'string' || !Number.isFinite(Date.parse(r.createdAt)) || typeof r.fork !== 'boolean' || typeof r.archived !== 'boolean' || typeof r.empty !== 'boolean') throw errors.bad();
    return hash([r.id, r.ownerId, r.ownerType, r.owner, r.name, r.createdAt, r.visibility, r.fork, r.parentId ?? null, r.archived, r.empty, r.permissions, r.defaultBranch, r.pullsEnabled]);
  };
  const initial = { identity, repo: structuredClone(first.repo) }; known.set(id, repoKey(initial.repo, id));
  const check = () => {
    if (actorKey(identity) !== actor) throw errors.identity?.() ?? errors.stale();
    if (adapter.config.giteaUrl !== origin) throw errors.stale();
  };
  const read = async (repoId: number) => {
    check();
    const current = await access(repoId);
    if (current.identity.user.id !== actorId || current.identity.user.login !== login) throw errors.identity?.() ?? missing();
    if (actorKey(identity) !== actor || actorKey(current.identity) !== actor) throw errors.identity?.() ?? errors.stale();
    if (adapter.config.giteaUrl !== origin) throw errors.stale();
    const repo = structuredClone(current.repo), key = repoKey(repo, repoId), expected = known.get(repoId);
    if (expected !== undefined && key !== expected) throw errors.stale();
    known.set(repoId, key); return repo;
  };
  const fresh = async () => { for (const repoId of known.keys()) await read(repoId); };
  const lineage = async (target: Repository, source: Repository) => {
    await readForkLineage(target, source, async parent => { const repo = await read(parent); return { repo, key: known.get(parent)! }; });
    await fresh();
  };
  const binding = () => hash([actor, origin, [...known].sort((a, b) => a[0] - b[0])]);
  return { initial, identity, read, fresh, lineage, binding, check };
}
