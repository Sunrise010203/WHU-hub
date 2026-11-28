import { projectFieldBatchBody } from './project-field-batch';
import type { ProjectFieldBatchResult } from '../shared/project-custom-fields';
import { projectRequiredDisabled, projectRequiredGuard, projectRequiredMembers } from './project-required';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { parseRepositoryProject, projectsActor, readProjectsJson } from './projects-read';
import { ProjectCustomFields, projectFieldBody, projectDefaultsDisabled, projectFieldChanged, projectFieldId, projectMultiSelectDisabled, projectMultiSelectGuard, projectIterationsDisabled, projectIterationsGuard, projectRecurringDisabled, projectRecurringGuard } from './project-custom-fields';
import { projectRecurringCalendar, projectRecurringQuery } from './project-recurring';
import { projectFormulasDisabled, projectFormulasGuard } from './project-formulas';
import { projectCustomView, projectFieldScope } from './project-custom-view';
import { projectView, projectViewBudget, projectViewQuery } from './project-view';
import { attachProjectFields } from './project-field-projection';

export function projectCustomFieldRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_CUSTOM_FIELDS_ENABLED');
  const combined = metadataFlag(options.env, 'WEB_PROJECTS_COMBINED_FILTERS_ENABLED');
  const membership = metadataFlag(options.env, 'WEB_PROJECTS_MEMBERSHIP_ENABLED');
  const bulk = metadataFlag(options.env, 'WEB_PROJECTS_BULK_FIELDS_ENABLED');
  if (bulk && (!enabled || !membership)) throw Error('WEB_PROJECTS_BULK_FIELDS_ENABLED requires WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true and WEB_PROJECTS_MEMBERSHIP_ENABLED=true');
  const multiSelect = metadataFlag(options.env, 'WEB_PROJECTS_MULTI_SELECT_ENABLED');
  const iterations = metadataFlag(options.env, 'WEB_PROJECTS_ITERATIONS_ENABLED');
  const recurring = metadataFlag(options.env, 'WEB_PROJECTS_RECURRING_ENABLED');
  const defaults = metadataFlag(options.env, 'WEB_PROJECTS_DEFAULTS_ENABLED');
  if (defaults && (!enabled || !membership)) throw Error('WEB_PROJECTS_DEFAULTS_ENABLED requires WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true and WEB_PROJECTS_MEMBERSHIP_ENABLED=true');
  const required = metadataFlag(options.env, 'WEB_PROJECTS_REQUIRED_ENABLED');
  if (required && (!enabled || !membership)) throw Error('WEB_PROJECTS_REQUIRED_ENABLED requires WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true and WEB_PROJECTS_MEMBERSHIP_ENABLED=true');
  const formulas = metadataFlag(options.env, 'WEB_PROJECTS_FORMULAS_ENABLED');
  if (formulas && (!enabled || !membership)) throw Error('WEB_PROJECTS_FORMULAS_ENABLED requires WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true and WEB_PROJECTS_MEMBERSHIP_ENABLED=true');
  if (recurring && !enabled) throw Error('WEB_PROJECTS_RECURRING_ENABLED requires WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true');
  if (iterations && !enabled) throw Error('WEB_PROJECTS_ITERATIONS_ENABLED requires WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true');
  if (multiSelect && !enabled) throw Error('WEB_PROJECTS_MULTI_SELECT_ENABLED requires WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true');
  if (combined && !enabled) throw Error('WEB_PROJECTS_COMBINED_FILTERS_ENABLED requires WEB_PROJECTS_CUSTOM_FIELDS_ENABLED=true');
  if (enabled && ['WEB_PROJECTS_VIEW_LOGIC_ENABLED', 'WEB_PROJECTS_VIEW_ENABLED', 'WEB_PROJECTS_READ_ENABLED'].some(key => options.env[key] !== 'true')) throw Error('WEB_PROJECTS_CUSTOM_FIELDS_ENABLED requires WEB_PROJECTS_VIEW_LOGIC_ENABLED=true and VIEW/READ=true');
  let store: ProjectCustomFields | undefined;
  if (enabled && adapter instanceof GiteaAdapter) {
    const file = options.env.PROJECT_FIELDS_DB_PATH || (options.env.NODE_ENV === 'test' ? ':memory:' : path.resolve('.runtime/project-fields.sqlite'));
    if (options.env.NODE_ENV === 'production' && (!options.env.PROJECT_FIELDS_DB_PATH || file === ':memory:' || !path.isAbsolute(file))) throw Error('Production custom fields require an absolute persistent PROJECT_FIELDS_DB_PATH');
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    store = new ProjectCustomFields(file, adapter.config.giteaUrl); app.addHook('onClose', async () => store?.close());
  }
  const reader = store ? projectCustomView(store, combined, membership, multiSelect, iterations, recurring, formulas, required) : undefined;
  for (const action of ['schema', 'create', 'update', 'archive', 'restore', 'card', 'values', 'periods', 'default', 'initialize-defaults', 'required', 'bulk-values'] as const) {
    const write = !['schema', 'card', 'periods'].includes(action), cell = action === 'card' || action === 'values' || action === 'initialize-defaults', field = ['update', 'archive', 'restore', 'periods', 'default', 'required'].includes(action);
    app.route({ method: write ? 'POST' : 'GET', url: '/api/portal/v1/repos/:id/projects/:projectId/custom-fields' + (cell ? '/cards/:number' + (action === 'initialize-defaults' ? '/initialize-defaults' : '') : field ? '/:fieldId/' + action : action === 'bulk-values' ? '/bulk-values' : ''), bodyLimit: 32 * 1024, handler: async request => {
      const identity = await options.current(request);
      if (!enabled) throw new PortalError(503, 'PROJECT_CUSTOM_FIELDS_DISABLED', '当前环境未开放Projects自定义字段。');
      if (!(adapter instanceof GiteaAdapter) || !store || !reader) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟Projects自定义字段。');
      if (action === 'bulk-values' && !bulk) throw new PortalError(503, 'PROJECT_BULK_FIELDS_DISABLED', '当前环境未开放Projects字段批量修改。');
      if (action === 'required' && !required) throw projectRequiredDisabled();
      if ((action === 'default' || action === 'initialize-defaults') && !defaults) throw projectDefaultsDisabled();
      if (action === 'periods' && !recurring) throw projectRecurringDisabled();
      const calendar = action === 'periods' ? projectRecurringQuery(request.query) : undefined;
      if (!calendar) metadataInput(request.query, []); if (!write && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw new PortalError(400, 'INVALID_PROJECT_FIELD', '字段读取不接受正文。');
      const batch = action === 'bulk-values' ? projectFieldBatchBody(request.body) : undefined;
      const input = write && !batch ? projectFieldBody(request.body, action as 'create' | 'update' | 'archive' | 'restore' | 'values' | 'default' | 'initialize-defaults' | 'required') : undefined;
      if (!multiSelect && action === 'create' && (input as { type?: unknown }).type === 'multi_select') throw projectMultiSelectDisabled();
      if (!iterations && action === 'create' && (input as { type?: unknown }).type === 'iteration') throw projectIterationsDisabled();
      if (!recurring && action === 'create' && (input as { type?: unknown }).type === 'recurring_iteration') throw projectRecurringDisabled();
      if (!formulas && action === 'create' && (input as { type?: unknown }).type === 'formula') throw projectFormulasDisabled();
      const p = request.params as { id: string; projectId: string; fieldId?: string; number?: string }, repoId = metadataId(p.id), projectId = metadataId(p.projectId), fieldId = field ? projectFieldId(p.fieldId) : undefined, number = cell ? metadataId(p.number) : undefined, bound = projectsActor(identity);
      const c = await MetadataContext.open(adapter, repoId, async () => {
        if (projectsActor(identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
        const current = await options.access(request, repoId);
        if (projectsActor(identity) !== bound || projectsActor(current.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
        if (current.repo.projectsEnabled === false) throw new PortalError(422, 'PROJECT_UNIT_DISABLED', '仓库未开启Projects单元。');
        if (current.repo.projectsEnabled !== true || typeof current.repo.archived !== 'boolean') throw new PortalError(502, 'INVALID_PROJECTS_RESPONSE', '代码服务未返回明确单元/归档状态。');
        if (write && !current.repo.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要当前仓库写权限。');
        if (write && current.repo.archived) throw new PortalError(409, 'REPO_ARCHIVED', '归档仓库不允许修改自定义字段。');
        return { identity, repo: current.repo };
      }, options.audit, write);
      const scope = await projectFieldScope(c, projectId), check = async () => { await c.refresh(); parseRepositoryProject(await readProjectsJson(c, '/projects/' + projectId), c, projectId); await c.refresh(); };
      let committed = false;
      try {
        if (cell || batch) {
          projectMultiSelectGuard(store.get(scope), multiSelect);
          projectIterationsGuard(store.get(scope), iterations);
          projectRecurringGuard(store.get(scope), recurring);
          projectFormulasGuard(store.get(scope), formulas); projectRequiredGuard(store.get(scope), required);
          const before = await (write ? projectView : reader)(c, projectId, { ...projectViewQuery({}), ...(membership ? { includeUnassigned: true as const } : {}) }), selected = (batch?.changes ?? [{ number: number! }]).map(change => { const card = before.cards.find(row => row.number === change.number); if (!card) throw missing(); return card; }), card = selected[0];
          if (!write) return { revision: before.customFields!.revision, card: { id: card.id, number: card.number, kind: card.kind }, values: card.customValues!, ...(card.requiredMissing === undefined ? {} : { requiredMissing: card.requiredMissing }) };
          const validate = (state: ReturnType<ProjectCustomFields['get']>) => { projectMultiSelectGuard(state, multiSelect); projectIterationsGuard(state, iterations); projectRecurringGuard(state, recurring); projectFormulasGuard(state, formulas); projectRequiredGuard(state, required); const candidate = structuredClone(before); attachProjectFields(candidate, state); projectViewBudget(candidate); };
          const target = { id: card.id, number: card.number, kind: card.kind };
          const next = batch ? store.valuesBatch(scope, batch.revision, selected.map((card, i) => ({ card: { id: card.id, number: card.number, kind: card.kind }, values: batch.changes[i].values })), validate) : action === 'initialize-defaults' ? store.initializeDefaults(scope, input!.revision, target, validate) : store.values(scope, input!.revision, target, input!.values!, validate); committed = true;
          if (batch) options.audit('projects.custom-field.bulk-values', repoId, identity.user.id, JSON.stringify({ projectId, revision: next.revision, changes: batch.changes.map(change => ({ number: change.number, fieldIds: Object.keys(change.values) })) }));
          else options.audit('projects.custom-field.' + (action === 'initialize-defaults' ? action : 'values'), repoId, identity.user.id, JSON.stringify({ projectId, number, revision: next.revision, ...(action === 'initialize-defaults' ? {} : { fieldIds: Object.keys(input!.values!) }) }));
          const after = await reader(c, projectId, { ...projectViewQuery({}), ...(membership ? { includeUnassigned: true as const } : {}) }), current = after.cards.find(row => row.id === card.id && row.number === card.number && row.kind === card.kind);
          if (!current || after.customFields!.revision !== next.revision) throw projectFieldChanged();
          if (batch) {
            const cards = selected.map(card => { const current = after.cards.find(row => row.id === card.id && row.number === card.number && row.kind === card.kind); if (!current) throw projectFieldChanged(); return { card: { id: current.id, number: current.number, kind: current.kind }, values: current.customValues!, ...(current.requiredMissing === undefined ? {} : { requiredMissing: current.requiredMissing }) }; });
            return { revision: next.revision, cards, atomic: 'local-field-document', nonAtomic: true } satisfies ProjectFieldBatchResult;
          }
          return { revision: next.revision, card: { id: card.id, number: card.number, kind: card.kind }, values: current.customValues!, ...(current.requiredMissing === undefined ? {} : { requiredMissing: current.requiredMissing }) };
        }
        await check();
        if (calendar) {
          const snapshot = store.get(scope), target = snapshot.fields.find(f => f.id === fieldId && !f.archived);
          if (!target) throw missing();
          if (target.type !== 'recurring_iteration') throw new PortalError(400, 'INVALID_PROJECT_FIELD', '周期读取只接受活动自动循环迭代字段。');
          const result = { revision: snapshot.revision, fieldId, ...projectRecurringCalendar(target, calendar) };
          await check(); if (store.revision(scope) !== snapshot.revision) throw projectFieldChanged(); return result;
        }
        if (!multiSelect && (action === 'update' || action === 'restore' || action === 'default' || action === 'required') && store.get(scope).fields.some(f => f.id === fieldId && f.type === 'multi_select')) throw projectMultiSelectDisabled();
        if (!iterations && (action === 'update' || action === 'restore' || action === 'default' || action === 'required') && store.get(scope).fields.some(f => f.id === fieldId && f.type === 'iteration')) throw projectIterationsDisabled();
        if (!recurring && (action === 'update' || action === 'restore' || action === 'default' || action === 'required') && store.get(scope).fields.some(f => f.id === fieldId && f.type === 'recurring_iteration')) throw projectRecurringDisabled();
        if (!formulas && (action === 'update' || action === 'restore' || action === 'default' || action === 'required') && store.get(scope).fields.some(f => f.id === fieldId && f.type === 'formula')) throw projectFormulasDisabled();
        if (!required && action === 'restore' && store.get(scope).fields.some(f => f.id === fieldId && f.required)) throw projectRequiredDisabled();
        const requiredEnable = action === 'required' && input!.required || action === 'restore' && store.get(scope).fields.some(f => f.id === fieldId && f.required);
        const requiredWrite = required && write && (action === 'required' || store.get(scope).fields.some(f => f.required && (!f.archived || f.id === fieldId)));
        const formulaWrite = formulas && write && ((input as { type?: unknown }).type === 'formula' || store.get(scope).fields.some(f => f.type === 'formula' && (!f.archived || f.id === fieldId)));
        const fullWrite = formulaWrite || requiredWrite || action === 'default';
        const full = fullWrite ? await projectView(c, projectId, { ...projectViewQuery({}), includeUnassigned: true }) : undefined;
        const validate = full ? (state: ReturnType<ProjectCustomFields['get']>) => { projectMultiSelectGuard(state, multiSelect); projectIterationsGuard(state, iterations); projectRecurringGuard(state, recurring); projectFormulasGuard(state, formulas); projectRequiredGuard(state, required); const candidate = structuredClone(full); attachProjectFields(candidate, state); projectViewBudget(candidate); if (requiredEnable) projectRequiredMembers(candidate); } : undefined;
        const next = action === 'required' ? store.required(scope, fieldId!, input!.revision, input!.required!, validate!) : action === 'default' ? store.default(scope, fieldId!, input!.revision, input!.defaultValue, validate!) : write ? store.field(scope, fieldId, action as 'create' | 'update' | 'archive' | 'restore', input, validate) : store.get(scope); committed = write;
        if (write) options.audit('projects.custom-field.' + action, repoId, identity.user.id, JSON.stringify({ projectId, fieldId: fieldId ?? next.fields.at(-1)?.id, revision: next.revision }));
        if (fullWrite) { const after = await reader(c, projectId, { ...projectViewQuery({}), includeUnassigned: true }); if (requiredEnable) projectRequiredMembers(after); }
        await check(); if (store.revision(scope) !== next.revision) throw projectFieldChanged(); return { revision: next.revision, fields: next.fields };
      } catch (error) { if (committed) throw new PortalError(409, 'PROJECT_FIELD_WRITE_UNCERTAIN', '自定义字段操作可能已经生效，请先只读核对版本和目标，不要盲目重试。'); throw error; }
    } });
  }
  return reader;
}
