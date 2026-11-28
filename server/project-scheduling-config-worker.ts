import { isDeepStrictEqual } from 'node:util';
import type { ProjectSchedulingBinding, SavedProjectScheduling } from '../shared/project-scheduling-config';
import type { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';
import { metadataBodyId, metadataInput, metadataInvalid, metadataText, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { projectsActor } from './projects-read';
import { openMembershipSession } from './project-membership-reliable';
import { ProjectSchedulingConfigs, projectSchedulingDefinition, schedulingConfigChanged } from './project-scheduling-config-store';
import { projectPortfolioInput } from './project-portfolio';
import { projectResourceSchedulingPreview } from './project-resource-scheduling-preview';
import type { ProjectCustomView } from './project-custom-view';

export type SchedulingConfigAction = 'get' | 'preview' | 'create' | 'update' | 'archive' | 'restore';
const uncertain = (cause: unknown) => Object.assign(new PortalError(409, 'PROJECT_SCHEDULING_CONFIG_UNCERTAIN', '排程配置可能已保存，请按原ID只读核对目标及版本，不会假回滚或自动重试。'), { cause });
export async function projectSchedulingConfig(action: SchedulingConfigAction, repositoryId: number, projectId: number, id: string, raw: unknown, adapter: GiteaAdapter, store: ProjectSchedulingConfigs, options: { env: NodeJS.ProcessEnv; current(): Promise<Identity>; access: MetadataAccess; customView: ProjectCustomView; audit: MetadataAudit; assertPath(): void }) {
  const identity = await options.current(), actor = { id: identity.user.id, login: identity.user.login }, bound = projectsActor(identity), origin = adapter.config.giteaUrl, write = !['get', 'preview'].includes(action);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw metadataInvalid();
  if (write && options.env.WEB_WRITE_ENABLED !== 'true') throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未开放网页修改。');
  const input = action === 'get' ? undefined : metadataInput(raw, action === 'preview' ? ['revision'] : ['actorId', 'confirm', ...(action === 'create' || action === 'update' ? ['name','definition'] : []), ...(action === 'create' ? [] : ['revision'])]);
  if (write && (metadataBodyId(input!.actorId) !== actor.id || input!.confirm !== true)) throw metadataInvalid();
  const expected = input?.revision;
  if (action !== 'get' && action !== 'create' && (!Number.isSafeInteger(expected) || Number(expected) < 1 || Number(expected) > 100)) throw metadataInvalid();
  const replacement = action === 'create' || action === 'update' ? { name: metadataText(input!.name, 160), definition: projectSchedulingDefinition(input!.definition) } : undefined;
  if (replacement && /[\x80-\x9f]/.test(replacement.name)) throw metadataInvalid();
  const check = () => { if (projectsActor(identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '当前登录身份或凭据已变化。'); if (adapter.config.giteaUrl !== origin) throw schedulingConfigChanged(); };
  const access: MetadataAccess = async repo => {
    check(); if (projectsActor(await options.current()) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '当前登录身份或凭据已变化。'); check();
    const value = await options.access(repo); check(); if (projectsActor(value.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '当前登录身份或凭据已变化。'); return value;
  };
  const sessions = new Map<string, { session: Awaited<ReturnType<typeof openMembershipSession>>; binding: ProjectSchedulingBinding; snapshot: string }>();
  const target = async (t: { repositoryId: number; projectId: number }, expected?: ProjectSchedulingBinding) => {
    const key = t.repositoryId + ':' + t.projectId; let entry = sessions.get(key);
    if (!entry) {
      const session = await openMembershipSession(adapter, t.repositoryId, t.projectId, access), observed = await session.observe([0]), context = observed.contexts[0], repo = await session.fresh();
      if (!context.exists) throw missing();
      if (write && !context.projects_write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '保存配置需要全部旧、新目标当前Projects单元写入权限，Code push权限不能替代。');
      if (write && repo.archived) throw new PortalError(409, 'REPO_ARCHIVED', '归档仓库不允许修改排程配置。');
      if (write && context.project!.is_closed) throw new PortalError(409, 'PROJECT_CLOSED', '关闭项目不允许修改排程配置。');
      const p = context.project!, binding: ProjectSchedulingBinding = { repositoryId: repo.id, projectId: p.id, projectCreatedUnix: p.created_unix, projectCreatorId: p.creator_id, ownerId: repo.ownerId!, ownerType: repo.ownerType!, owner: repo.owner, name: repo.name, createdAt: repo.createdAt! };
      if (binding.projectCreatedUnix < 0) throw new PortalError(502, 'INVALID_PROJECT_MEMBERSHIP_RESPONSE', '项目出生标识无效。');
      entry = { session, binding, snapshot: JSON.stringify(observed.contexts) }; sessions.set(key, entry);
    }
    if (expected && !isDeepStrictEqual(entry.binding, expected)) throw schedulingConfigChanged(); return structuredClone(entry.binding);
  };
  const anchor = await target({ repositoryId, projectId });
  options.assertPath(); const before = action === 'create' ? undefined : store.get(anchor, id);
  if (before && action !== 'get' && before.revision !== expected) throw schedulingConfigChanged();
  if (before && (action === 'preview' && before.archived || action === 'update' && before.archived || action === 'archive' && before.archived || action === 'restore' && !before.archived)) throw schedulingConfigChanged();
  for (const b of before?.bindings ?? []) await target(b, b);
  const definition = replacement?.definition ?? before!.definition;
  const bindings: ProjectSchedulingBinding[] = [];
  for (const t of definition.planning.targets) bindings.push(await target(t));
  if (!bindings.some(b => isDeepStrictEqual(b, anchor))) throw metadataInvalid();
  const same = (value = before) => { check(); options.assertPath(); if (value && !isDeepStrictEqual(store.get(anchor, id), value)) throw schedulingConfigChanged(); };
  const authorize = async () => {
    for (let round = 0; round < 2; round++) for (const entry of sessions.values()) {
      const observed = await entry.session.observe([0]); if (JSON.stringify(observed.contexts) !== entry.snapshot) throw schedulingConfigChanged();
    }
    if (projectsActor(await options.current()) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '当前登录身份或凭据已变化。'); check();
  };
  const proofs: Array<() => void> = [];
  const currentFields = () => { check(); options.assertPath(); for (const entry of sessions.values()) entry.session.binding(); for (const proof of proofs) proof(); };
  const view: ProjectCustomView = (c, project, filters, complete, capture) => options.customView(c, project, filters, complete, proof => { proofs.push(proof); capture?.(proof); });
  const preview = (assertCurrent: () => void, saved?: SavedProjectScheduling) => projectResourceSchedulingPreview(definition.scheduling, adapter, projectPortfolioInput(definition.planning, options.env), view, options.current, access, {
    authorize, assertCurrent: () => { currentFields(); assertCurrent(); },
    observe: value => { if (saved && Buffer.byteLength(JSON.stringify({ configuration: saved, preview: value, complete: true, nonAtomic: true })) > 256 * 1024) throw new PortalError(413, 'PROJECT_SCHEDULING_CONFIG_LIMIT', '完整配置及未筛排程响应超过容量，不会返回部分结果。'); },
  });
  if (action === 'get') { await authorize(); same(); return before!; }
  if (action === 'preview') { const value = await preview(() => same(), before); currentFields(); same(); return { configuration: before!, preview: value, complete: true, nonAtomic: true }; }
  let saved: SavedProjectScheduling | undefined;
  try {
    const initial = await preview(() => {
      if (saved) throw schedulingConfigChanged(); same();
      saved = action === 'create' ? store.create(anchor, id, actor, replacement!, bindings, currentFields) : store.change(anchor, id, Number(expected), actor, action as 'update' | 'archive' | 'restore', action === 'update' ? { ...replacement!, bindings } : undefined, currentFields);
    });
    if (!saved) throw schedulingConfigChanged();
    options.audit('projects.scheduling-config.' + action, repositoryId, actor.id, JSON.stringify({ projectId, configId: id, revision: saved.revision, nonAtomic: true }));
    const after = await preview(() => same(saved));
    if (!isDeepStrictEqual(initial, after)) throw schedulingConfigChanged(); currentFields(); same(saved); return saved;
  } catch (error) { if (saved || error instanceof PortalError && error.code === 'PROJECT_SCHEDULING_CONFIG_UNCERTAIN') throw uncertain(error); throw error; }
}
