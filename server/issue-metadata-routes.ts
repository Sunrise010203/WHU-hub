import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { changeLabel, createLabel, issueLabels, listLabels } from './issue-labels';
import { assignableUsers, changeAssignee, issueAssignees } from './issue-assignees';
import { createMilestone, issueMilestone, listMilestones, milestoneState, setMilestone } from './issue-milestones';
import { labelSnapshot, mutateLabel } from './label-lifecycle';
import { milestoneSnapshot, mutateMilestone, openMilestoneContext } from './milestone-lifecycle';
import { IssueBatch } from './issue-batch';
import { advancedLabelCatalog, advancedLabelSnapshot, applyAdvancedLabelChange, createAdvancedLabel, mutateAdvancedLabel, openAdvancedLabelContext, previewAdvancedLabelChange } from './issue-advanced-labels';

export function issueMetadataRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit;
}) {
  const batchEnabled = metadataFlag(options.env, 'WEB_ISSUE_BATCH_ENABLED');
  const batchPlanEnabled = metadataFlag(options.env, 'WEB_ISSUE_BATCH_PLAN_ENABLED');
  if (batchPlanEnabled && !batchEnabled) throw new Error('WEB_ISSUE_BATCH_PLAN_ENABLED requires WEB_ISSUE_BATCH_ENABLED');
  for (const action of ['preview', 'apply'] as const) app.post('/api/portal/v1/repos/:id/issues/batch-plan/' + action, { bodyLimit: 128 * 1024 }, async request => {
    await options.requireUser(request);
    if (!batchPlanEnabled) throw new PortalError(503, 'ISSUE_BATCH_PLAN_DISABLED', '当前环境未开放Issue多变更批量计划。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_BATCH', '演示环境不模拟真实批量编辑。');
    metadataInput(request.query, []);
    const c = await MetadataContext.open(adapter, metadataId((request.params as Record<string, string>).id), id => options.access(request, id), options.audit, true);
    const batch = new IssueBatch(c); return action === 'preview' ? batch.previewPlan(request.body) : batch.applyPlan(request.body);
  });
  for (const action of ['preview', 'apply'] as const) app.post('/api/portal/v1/repos/:id/issues/batch/' + action, { bodyLimit: 16 * 1024 }, async request => {
    await options.requireUser(request);
    if (!batchEnabled) throw new PortalError(503, 'ISSUE_BATCH_DISABLED', '当前环境未开放Issue批量编辑。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_BATCH', '演示环境不模拟真实批量编辑。');
    metadataInput(request.query, []);
    const c = await MetadataContext.open(adapter, metadataId((request.params as Record<string, string>).id), id => options.access(request, id), options.audit, true);
    return new IssueBatch(c)[action](request.body);
  });
  const enabled = { labels: metadataFlag(options.env, 'WEB_ISSUE_LABELS_ENABLED'), lifecycle: metadataFlag(options.env, 'WEB_LABEL_LIFECYCLE_ENABLED'), assignees: metadataFlag(options.env, 'WEB_ISSUE_ASSIGNEES_ENABLED'), milestones: metadataFlag(options.env, 'WEB_ISSUE_MILESTONES_ENABLED') }, root = '/api/portal/v1/repos/:id';
  if (enabled.lifecycle && !enabled.labels) throw new Error('WEB_LABEL_LIFECYCLE_ENABLED requires WEB_ISSUE_LABELS_ENABLED');
  const advancedLabels = metadataFlag(options.env, 'WEB_ISSUE_ADVANCED_LABELS_ENABLED');
  if (advancedLabels && !enabled.labels) throw new Error('WEB_ISSUE_ADVANCED_LABELS_ENABLED requires WEB_ISSUE_LABELS_ENABLED');
  for (const [method, path] of [['GET', '/labels/catalog'], ['POST', '/labels/management'], ['GET', '/labels/:labelId/management'], ['PATCH', '/labels/:labelId/management'], ['POST', '/labels/:labelId/management/delete'], ['POST', '/issues/:number/labels/preview'], ['POST', '/issues/:number/labels/apply']] as const) app.route({ method, url: root + path, bodyLimit: 16 * 1024, handler: async (request, reply) => {
    await options.requireUser(request);
    if (!advancedLabels) throw new PortalError(503, 'ISSUE_ADVANCED_LABELS_DISABLED', '当前环境未开放完整Issue标签管理。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_METADATA', '演示环境不模拟真实标签管理。');
    metadataInput(request.query, []);
    if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
    const p = request.params as Record<string, string>, id = metadataId(p.id), labelId = p.labelId === undefined ? undefined : metadataId(p.labelId), number = p.number === undefined ? undefined : metadataId(p.number);
    const c = await openAdvancedLabelContext(adapter, id, repo => options.access(request, repo), options.audit, path !== '/labels/catalog');
    if (path === '/labels/catalog') return advancedLabelCatalog(c);
    if (number !== undefined) return path.endsWith('/preview') ? previewAdvancedLabelChange(c, number, request.body) : applyAdvancedLabelChange(c, number, request.body);
    if (labelId !== undefined) return method === 'GET' ? advancedLabelSnapshot(c, labelId) : mutateAdvancedLabel(c, labelId, request.body, method === 'POST');
    return reply.code(201).send(await createAdvancedLabel(c, request.body));
  } });
  const milestoneLifecycle = metadataFlag(options.env, 'WEB_MILESTONE_LIFECYCLE_ENABLED');
  if (milestoneLifecycle && !enabled.milestones) throw new Error('WEB_MILESTONE_LIFECYCLE_ENABLED requires WEB_ISSUE_MILESTONES_ENABLED');
  type Module = keyof typeof enabled;
  const register = (method: 'GET' | 'POST' | 'DELETE' | 'PATCH' | 'PUT', path: string, module: Module, query: boolean, handler: (c: MetadataContext, r: FastifyRequest, params: Record<string, string>) => Promise<unknown>) => {
    app.route({ method, url: root + path, bodyLimit: 16 * 1024, handler: async (request, reply) => {
      await options.requireUser(request);
      if (!enabled[module]) throw new PortalError(503, 'ISSUE_METADATA_DISABLED', '当前环境未开放此元数据模块。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_METADATA', '演示环境不模拟真实元数据写入。');
      const params = request.params as Record<string, string>, id = metadataId(params.id);
      for (const key of ['number', 'labelId', 'userId', 'milestoneId']) if (params[key] !== undefined) metadataId(params[key]);
      if (!query) metadataInput(request.query, []);
      if ((method === 'GET' || method === 'DELETE') && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
      const c = await MetadataContext.open(adapter, id, repoId => options.access(request, repoId), options.audit, method !== 'GET');
      const result = await handler(c, request, params); return reply.code(method === 'POST' && ['/labels', '/milestones'].includes(path) ? 201 : 200).send(result);
    } });
  };
  register('GET', '/labels', 'labels', true, (c, r) => listLabels(c, r.query));
  register('POST', '/labels', 'labels', false, (c, r) => createLabel(c, r.body));
  register('GET', '/labels/:labelId', 'lifecycle', false, (c, _r, p) => labelSnapshot(c, metadataId(p.labelId)));
  register('PATCH', '/labels/:labelId', 'lifecycle', false, (c, r, p) => mutateLabel(c, metadataId(p.labelId), r.body, false));
  register('POST', '/labels/:labelId/delete', 'lifecycle', false, (c, r, p) => mutateLabel(c, metadataId(p.labelId), r.body, true));
  register('GET', '/issues/:number/labels', 'labels', false, (c, _r, p) => issueLabels(c, metadataId(p.number)));
  register('POST', '/issues/:number/labels', 'labels', false, (c, r, p) => changeLabel(c, metadataId(p.number), r.body, true));
  register('DELETE', '/issues/:number/labels/:labelId', 'labels', false, (c, _r, p) => changeLabel(c, metadataId(p.number), metadataId(p.labelId), false));
  register('GET', '/assignees', 'assignees', false, c => assignableUsers(c));
  register('GET', '/issues/:number/assignees', 'assignees', false, (c, _r, p) => issueAssignees(c, metadataId(p.number)));
  register('POST', '/issues/:number/assignees', 'assignees', false, (c, r, p) => changeAssignee(c, metadataId(p.number), r.body, true));
  register('DELETE', '/issues/:number/assignees/:userId', 'assignees', false, (c, _r, p) => changeAssignee(c, metadataId(p.number), metadataId(p.userId), false));
  register('GET', '/milestones', 'milestones', true, (c, r) => listMilestones(c, r.query));
  register('POST', '/milestones', 'milestones', false, (c, r) => createMilestone(c, r.body));
  register('PATCH', '/milestones/:milestoneId', 'milestones', false, (c, r, p) => milestoneState(c, metadataId(p.milestoneId), r.body));
  register('GET', '/issues/:number/milestone', 'milestones', false, (c, _r, p) => issueMilestone(c, metadataId(p.number)));
  register('PUT', '/issues/:number/milestone', 'milestones', false, (c, r, p) => setMilestone(c, metadataId(p.number), r.body));
  // Separate paths preserve the old state-only PATCH contract and independent default-off gate.
  for (const [method, suffix] of [['GET', '/management'], ['PATCH', '/management'], ['POST', '/delete']] as const) app.route({ method, url: root + '/milestones/:milestoneId' + suffix, bodyLimit: 16 * 1024, handler: async request => {
    await options.requireUser(request);
    if (!milestoneLifecycle) throw new PortalError(503, 'MILESTONE_LIFECYCLE_DISABLED', '当前环境未开放里程碑编辑和删除。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_METADATA', '演示环境不模拟真实里程碑管理。');
    metadataInput(request.query, []);
    if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
    const p = request.params as Record<string, string>, id = metadataId(p.milestoneId), c = await openMilestoneContext(adapter, metadataId(p.id), repo => options.access(request, repo), options.audit);
    return method === 'GET' ? milestoneSnapshot(c, id) : mutateMilestone(c, id, request.body, method === 'POST');
  } });
}
