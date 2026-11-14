import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import { missing, PortalError, validRef, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import type { DiscussionContentPolicy } from './discussion-content';
import { metadataBad, metadataNumber, type MetadataAccess } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

const changed = () => new PortalError(409, 'FORK_CONTENT_CHANGED', 'PR或两端仓库身份已变化，请重新读取。');
const actorKey = (i: Identity) => { requireManagementGrant(i, 'write:user'); return createHash('sha256').update(JSON.stringify([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()])).digest('hex'); };
function repoKey(r: Repository, expectedId: number) {
  if (r.id !== expectedId || !r.permissions.read) throw missing(); metadataNumber(r.ownerId);
  if (typeof r.owner !== 'string' || typeof r.name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(r.owner) || !r.name || Buffer.byteLength(r.name) > 255 || Buffer.from(r.name).toString('utf8') !== r.name || /[\\/\x00-\x1f\x7f-\x9f?#]/.test(r.name) || ['.', '..'].includes(r.name) || !['private', 'campus'].includes(r.visibility) || typeof r.fork !== 'boolean') throw metadataBad();
  if (r.archived === true) throw new PortalError(409, 'REPO_ARCHIVED', '归档的PR仓库不支持内容编辑。'); if (r.archived !== false) throw metadataBad();
  return [r.id, r.ownerId, r.owner, r.name, r.visibility, r.archived, r.fork, r.parentId ?? null];
}

export function forkContentContext(adapter: GiteaAdapter, baseId: number, identity: Identity, rawAccess: MetadataAccess) {
  const actor = actorKey(identity), identities = (i: Identity) => { if (actorKey(identity) !== actor || actorKey(i) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。'); };
  const access: MetadataAccess = async id => { const r = await rawAccess(id); identities(r.identity); return r; };
  let root: string | undefined;
  const decode = (raw: unknown): any => { if (!Buffer.isBuffer(raw)) throw metadataBad(); try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw metadataBad(); } };
  const policy: DiscussionContentPolicy = {
    decode,
    async read(suffix) { const base = await access(baseId); repoKey(base.repo, baseId); const currentRoot = `/api/v1/repos/${encodeURIComponent(base.repo.owner)}/${encodeURIComponent(base.repo.name)}`; if (root && root !== currentRoot) throw changed(); root = currentRoot; const r = await adapter.request<Buffer>(root + suffix, identity, {}, 'bytes'); await access(baseId); if (r.status !== 200) throw metadataBad(); return decode(r.data); },
    async observe(pull, raw) {
      if (pull.baseRepoId !== baseId) throw metadataBad(); if (pull.headRepoId === baseId) throw new PortalError(422, 'UNSUPPORTED_FORK_CONTENT', '此接口仅编辑直接Fork的未合并PR。');
      for (const ref of [pull.base, pull.head]) { try { validRef(ref); } catch { throw metadataBad(); } if (Buffer.from(ref).toString('utf8') !== ref || /[\x7f-\x9f]/.test(ref)) throw metadataBad(); }
      if (typeof raw.allow_maintainer_edit !== 'boolean') throw metadataBad();
      const a = await access(baseId), b = await access(pull.headRepoId), baseKey = repoKey(a.repo, baseId), headKey = repoKey(b.repo, pull.headRepoId);
      if (b.repo.fork !== true || b.repo.parentId !== baseId || a.repo.visibility !== b.repo.visibility) throw missing();
      const lastHead = await access(pull.headRepoId), lastBase = await access(baseId);
      if (JSON.stringify(repoKey(lastHead.repo, pull.headRepoId)) !== JSON.stringify(headKey) || JSON.stringify(repoKey(lastBase.repo, baseId)) !== JSON.stringify(baseKey)) throw changed();
      return JSON.stringify([actor, baseKey, headKey, metadataNumber(raw.id), raw.allow_maintainer_edit]);
    }
  };
  return { access, policy };
}
