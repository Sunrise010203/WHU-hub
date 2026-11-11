import type { Repository, RefKind } from '../shared/contracts';
import type { RefManageRequest } from '../shared/version-lifecycle';
import { GiteaAdapter } from './gitea';
import { PortalError, validCommit, type Identity } from './domain';
import { listRefs, resolveRef, newName, type RefAudit } from './refs';
import { writeFlag, requireManagementGrant } from './management-auth';

type Access = () => Promise<{ identity: Identity; repo: Repository }>;
const invalid = () => new PortalError(400, 'INVALID_REF_MANAGEMENT', '请核对版本、完整SHA、动作及非原子操作的明确确认。');
const changed = () => new PortalError(409, 'REF_CONFLICT', '版本、默认分支或项目身份已变化，请刷新后核对。');
export const refManagementEnabled = (env: NodeJS.ProcessEnv) => writeFlag(env, 'WEB_REF_MANAGEMENT_ENABLED');
export function validateRefManagement(raw: unknown): RefManageRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid();
  const v = raw as Record<string, any>, action = v.action;
  const fields = ['action', 'kind', 'name', 'objectSha', 'commitSha', 'nonAtomic', 'confirm', ...(action === 'rename' ? ['newName'] : []), ...(action === 'default' ? ['expectedDefault'] : [])];
  if (Object.keys(v).length !== fields.length || fields.some(k => !Object.hasOwn(v, k)) || !['delete', 'rename', 'default'].includes(action) || !['branch', 'tag'].includes(v.kind) || v.confirm !== true || v.nonAtomic !== true || v.kind === 'tag' && action !== 'delete') throw invalid();
  try { newName(v.name); validCommit(v.objectSha); validCommit(v.commitSha); if (action === 'rename') { newName(v.newName); if (v.name.toLowerCase() === v.newName.toLowerCase()) throw invalid(); } if (action === 'default') { newName(v.expectedDefault); if (v.name === v.expectedDefault) throw invalid(); } } catch { throw invalid(); }
  return v as RefManageRequest;
}
export async function manageRef(adapter: GiteaAdapter, raw: unknown, access: Access, audit?: RefAudit) {
  const v = validateRefManagement(raw), first = await access(), actor = { id: first.identity.user.id, login: first.identity.user.login }, repo = { ...first.repo };
  const fresh = async () => {
    const c = await access(); requireManagementGrant(c.identity, 'write:user');
    if (c.identity.user.id !== actor.id || c.identity.user.login !== actor.login || c.repo.id !== repo.id || c.repo.owner !== repo.owner || c.repo.name !== repo.name) throw changed();
    if (!c.repo.permissions.read || !c.repo.permissions.write || v.action !== 'delete' && !c.repo.permissions.admin) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作缺少当前版本写入或项目管理权限。');
    if (c.repo.archived || c.repo.empty) throw new PortalError(422, 'REPOSITORY_READ_ONLY', '空或归档项目不能执行版本管理。');
    if (v.action === 'delete' && v.kind === 'branch' && c.repo.defaultBranch === v.name) throw changed();
    if (v.action === 'default' && c.repo.defaultBranch !== v.expectedDefault) throw changed();
    return c;
  };
  await fresh();
  const exact = () => resolveRef(adapter, { kind: v.kind, name: v.name }, access);
  const check = async () => { const current = await exact(); if (current.objectSha !== v.objectSha || current.commitSha !== v.commitSha) throw changed(); };
  // A successful collection read is required for absence; native 403/404 is never absence proof.
  const absent = async (kind: RefKind, name: string) => {
    for (let page = 1; page <= 100; page++) { const items = await listRefs(adapter, { kind, page: String(page) }, access); if (items.items.some(r => r.name === name)) return false; if (!items.hasMore) return true; }
    throw new PortalError(422, 'REF_COLLECTION_LIMIT', '版本过多，无法完整核对，请使用原生代码服务。');
  };
  await check(); if (v.action === 'rename' && !await absent('branch', v.newName!)) throw changed();
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  if (v.kind === 'branch') {
    const branch = (await adapter.request<any>(root + '/branches/' + encodeURIComponent(v.name), first.identity)).data;
    if (branch.name !== v.name || branch.commit?.id !== v.commitSha || typeof branch.protected !== 'boolean') throw changed();
    if (branch.protected === true && v.action !== 'default') throw new PortalError(403, 'PROTECTED_REF', '本入口不删除或重命名受保护分支，请先独立审查保护规则。');
  }
  await check(); await fresh();
  const note = (suffix: string) => audit?.(`ref.${v.action}.${suffix}`, repo.id, actor.id, v.objectSha, `${v.kind}:${v.name}`);
  note('started');
  try {
    const result = await adapter.request<any>(root + (v.action === 'default' ? '' : `/${v.kind === 'branch' ? 'branches' : 'tags'}/${encodeURIComponent(v.name)}`), first.identity,
      { method: v.action === 'delete' ? 'DELETE' : 'PATCH', ...(v.action === 'delete' ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v.action === 'rename' ? { name: v.newName } : { default_branch: v.name }) }) });
    if (result.status !== (v.action === 'default' ? 200 : 204)) throw changed();
    const final = await access(); requireManagementGrant(final.identity, 'write:user');
    if (final.identity.user.id !== actor.id || final.identity.user.login !== actor.login || final.repo.id !== repo.id || final.repo.owner !== repo.owner || final.repo.name !== repo.name || !final.repo.permissions.read || !final.repo.permissions.write || v.action !== 'delete' && !final.repo.permissions.admin || final.repo.archived) throw changed();
    if (v.action === 'default') { if (final.repo.defaultBranch !== v.name) throw changed(); await check(); }
    else {
      if (!await absent(v.kind, v.name)) throw changed();
      if (v.action === 'rename') { const renamed = await resolveRef(adapter, { kind: 'branch', name: v.newName }, access); if (renamed.objectSha !== v.objectSha || renamed.commitSha !== v.commitSha) throw changed(); }
    }
    // Final identity/permission check after every readback, without requiring the old default/old ref state.
    const last = await access();
    if (last.identity.user.id !== actor.id || last.identity.user.login !== actor.login || last.repo.id !== repo.id || last.repo.owner !== repo.owner || last.repo.name !== repo.name || !last.repo.permissions.read || !last.repo.permissions.write || last.repo.archived || v.action !== 'delete' && !last.repo.permissions.admin) throw changed();
    requireManagementGrant(last.identity, 'write:user'); note('completed');
    return { action: v.action, kind: v.kind, name: v.name, ...(v.newName ? { newName: v.newName } : {}) };
  } catch {
    try { note('uncertain'); } catch { /* Preserve unknown write outcome. */ }
    throw new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '版本操作可能已生效，请核对原目标；不要重发、强推或补偿。');
  }
}
