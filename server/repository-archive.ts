import type { Repository, RepositoryArchiveRequest, RepositoryArchiveState } from '../shared/contracts';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';

type Access = () => Promise<{ identity: Identity; repo: Repository }>;
export type ArchiveAudit = (event: string, repo: number, actor: number, detail: string) => void;
export const archiveInvalid = () => new PortalError(400, 'INVALID_REPOSITORY_ARCHIVE', '请核对项目、原归档状态和目标状态，并明确确认操作。');
const bad = () => new PortalError(502, 'INVALID_REPOSITORY_ARCHIVE_RESPONSE', '代码服务没有返回有效的项目归档状态。');
const changed = () => new PortalError(409, 'REPOSITORY_ARCHIVE_CHANGED', '项目身份、权限或归档状态已变化，请重新读取并核对。');
export function archiveFlag(env: NodeJS.ProcessEnv): boolean {
  if (env.WEB_REPOSITORY_ARCHIVE_ENABLED !== undefined && !['true', 'false'].includes(env.WEB_REPOSITORY_ARCHIVE_ENABLED)) throw new Error('WEB_REPOSITORY_ARCHIVE_ENABLED must be true or false');
  return env.WEB_REPOSITORY_ARCHIVE_ENABLED === 'true';
}
function label(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 && !/[\/\\\x00-\x1f\x7f-\x9f]/.test(value) && Buffer.from(value).toString('utf8') === value;
}
function projection(repo: Repository): RepositoryArchiveState {
  return { repositoryId: repo.id, owner: repo.owner, name: repo.name, archived: repo.archived! };
}
async function context(id: number, access: Access) {
  const read = async () => {
    const current = await access(), { repo } = current;
    if (!repo.permissions.read) throw missing();
    if (!repo.permissions.admin) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '归档或恢复项目需要项目管理权限。');
    if (repo.id !== id || !label(repo.owner) || !label(repo.name) || typeof repo.archived !== 'boolean') throw bad();
    return current;
  };
  const first = await read(), initial = projection(first.repo), actor = { id: first.identity.user.id, login: first.identity.user.login };
  const check = async (archived?: boolean) => {
    const current = await read();
    if (current.identity.user.id !== actor.id || current.identity.user.login !== actor.login || current.repo.owner !== initial.owner || current.repo.name !== initial.name || archived !== undefined && current.repo.archived !== archived) throw changed();
    return projection(current.repo);
  };
  return { initial, actor, identity: { ...first.identity, user: { ...first.identity.user } }, check };
}
export async function readRepositoryArchive(id: number, access: Access): Promise<RepositoryArchiveState> {
  const ctx = await context(id, access);
  return ctx.check();
}
export async function setRepositoryArchive(adapter: GiteaAdapter, id: number, raw: unknown, access: Access, audit?: ArchiveAudit): Promise<RepositoryArchiveState> {
  const keys = ['owner', 'name', 'expectedArchived', 'archived', 'confirm'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || Object.keys(raw).some(key => !keys.includes(key))) throw archiveInvalid();
  const input = raw as RepositoryArchiveRequest;
  if (!label(input.owner) || !label(input.name) || typeof input.expectedArchived !== 'boolean' || typeof input.archived !== 'boolean' || input.expectedArchived === input.archived || input.confirm !== true) throw archiveInvalid();
  const ctx = await context(id, access);
  if (ctx.initial.owner !== input.owner || ctx.initial.name !== input.name || ctx.initial.archived !== input.expectedArchived) throw changed();
  const detail = JSON.stringify({ owner: ctx.initial.owner, name: ctx.initial.name, from: input.expectedArchived, to: input.archived });
  const note = (suffix: string) => audit?.(`repository.archive.${suffix}`, id, ctx.actor.id, detail);
  note('started');
  await ctx.check(input.expectedArchived);
  try {
    // Native metadata PATCH has no expected-state CAS. Never retry or compensate it.
    const { data } = await adapter.request<{ id: number; owner: { login: string }; name: string; archived: boolean }>(`/api/v1/repos/${encodeURIComponent(ctx.initial.owner)}/${encodeURIComponent(ctx.initial.name)}`, ctx.identity, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: input.archived }) });
    if (!data || data.id !== id || data.owner?.login !== input.owner || data.name !== input.name || data.archived !== input.archived) throw bad();
    const result = await ctx.check(input.archived);
    note('completed');
    return result;
  } catch {
    try { note('uncertain'); } catch { /* Keep the original uncertainty; never send a compensating PATCH. */ }
    throw new PortalError(503, 'REPOSITORY_ARCHIVE_OUTCOME_UNKNOWN', '归档或恢复结果待核对，可能已经生效；请重新读取并人工核对，不要自动重试或反向操作。');
  }
}
