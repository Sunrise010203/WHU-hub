import type { FastifyInstance, FastifyRequest } from 'fastify';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { ProjectAutomationHandoffStatus } from '../shared/project-automation-handoff';
import type { ProjectAutomationStatus, ProjectAutomationAcknowledgement, ProjectAutomationBoard } from '../shared/project-automation';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { projectsActor } from './projects-read';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import { ProjectAutomation, projectAutomationFeatures } from './project-automation';
import { ProjectCustomFields, projectFieldChanged } from './project-custom-fields';
import { ProjectEventStore } from './project-event-store';
import { projectAutomationConfiguration, projectAutomationAcknowledgement, projectAutomationHandoffInput } from './project-automation-input';
function resolved(file: string): string {
  const absolute = path.resolve(file); let parent = absolute;
  while (!existsSync(parent)) { const next = path.dirname(parent); if (next === parent) throw Error('Cannot resolve automation database path'); parent = next; }
  return path.resolve(realpathSync(parent), path.relative(parent, absolute));
}
export function projectAutomationRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; bindings?: Map<number, ProjectAutomationBoard[]>; staticRoots: string[]; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED'), write = metadataFlag(options.env, 'WEB_WRITE_ENABLED'), features = projectAutomationFeatures(options.env);
  if (enabled && !features.enabled) throw Error('WEB_PROJECTS_AUTOMATION_CONFIG_ENABLED requires WEB_PROJECTS_AUTOMATION_ENABLED=true');
  let events: ProjectEventStore | undefined, fields: ProjectCustomFields | undefined;
  if (enabled) {
    const files = ['PROJECT_EVENT_DB_PATH', 'PROJECT_FIELDS_DB_PATH'].map(key => {
      const file = options.env[key]; if (!file || !path.isAbsolute(file)) throw Error('Automation HTTP requires explicit absolute persistent ' + key);
      const target = resolved(file);
      for (const root of ['public', 'dist', ...options.staticRoots]) { const rel = path.relative(resolved(root), target); if (!rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) throw Error('Automation databases must not be publicly served'); }
      for (const [name, value] of Object.entries(options.env)) if (name !== key && name.endsWith('_DB_PATH') && value && value !== ':memory:' && path.relative(resolved(value), target) === '') throw Error('Automation databases require distinct dedicated database paths');
      return file;
    });
    if (adapter instanceof GiteaAdapter) {
      for (const file of files) mkdirSync(path.dirname(file), { recursive: true });
      events = new ProjectEventStore(files[0]); try { fields = new ProjectCustomFields(files[1], adapter.config.giteaUrl); } catch (error) { events.close(); throw error; }
      app.addHook('onClose', async () => { fields?.close(); events?.close(); });
    }
  }
  app.register(async scope => {
    scope.removeContentTypeParser('application/json'); scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 32768 }, (_r, body, done) => {
      try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(metadataInvalid()); }
    });
    const root = '/api/portal/v1/repos/:id/projects/:projectId/automation';
    for (const [method, suffix] of [['GET', ''], ['POST', '/configure'], ['POST', '/acknowledge'], ['POST', '/handoffs/offer'], ['GET', '/handoffs/:handoffId'], ['POST', '/handoffs/:handoffId/cancel'], ['POST', '/handoffs/:handoffId/accept']] as const) scope.route({ method, url: root + suffix, bodyLimit: suffix.startsWith('/handoffs/') ? 32768 : 4096, handler: async r => {
      const identity = await options.current(r), bound = projectsActor(identity);
      if (!enabled) throw new PortalError(503, 'PROJECT_AUTOMATION_CONFIG_DISABLED', '当前环境未开放自动规则配置入口。');
      if (!(adapter instanceof GiteaAdapter) || !fields || !events) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟自动规则执行。');
      if (method === 'POST' && !write) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未开放网页修改。');
      metadataInput(r.query, []);
      if (method === 'GET' && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
      const p = r.params as Record<string, string>, id = metadataId(p.id), project = metadataId(p.projectId);
      if (options.bindings && !options.bindings.get(identity.user.id)?.some(board => board.repositoryId === id && board.projectId === project)) {
        throw new PortalError(404, 'PROJECT_AUTOMATION_NOT_CONFIGURED', '此看板未向当前账号开放自动规则。');
      }
      const input = suffix === '/configure' ? projectAutomationConfiguration(r.body, identity.user.id) : undefined, ack = suffix === '/acknowledge' ? projectAutomationAcknowledgement(r.body, identity.user.id) : undefined;
      const check = (current: Identity) => { if (projectsActor(identity) !== bound || projectsActor(current) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。'); };
      const worker = new ProjectAutomation(adapter, events, fields, id, project, async repo => { check(identity); const current = await options.access(r, repo); check(current.identity); return current; }, features);
      if (suffix.startsWith('/handoffs/')) {
        if (!features.handoff) throw new PortalError(503, 'PROJECT_AUTOMATION_HANDOFF_DISABLED', '当前环境未开放规则执行身份双确认交接。');
        const action = suffix === '/handoffs/offer' ? 'offer' : suffix.endsWith('/cancel') ? 'cancel' : suffix.endsWith('/accept') ? 'accept' : undefined;
        const input = action ? projectAutomationHandoffInput(r.body, identity.user.id, action) : undefined;
        if (!input) { const value = await worker.handoffStatus(p.handoffId); check(identity); return { actorId: identity.user.id, ...value, workerManagedExternally: true } satisfies ProjectAutomationHandoffStatus; }
        let committed = false;
        try {
          const handoff = input.action === 'offer' ? await worker.offerHandoff(input.revision, input.fieldRevision, input.to, input.confirm) : input.action === 'cancel' ? await worker.cancelHandoff(p.handoffId, input.revision, input.fieldRevision, input.confirm) : await worker.acceptHandoff(p.handoffId, input.revision, input.fieldRevision, input.confirm, input.skipBacklog); committed = true;
          options.audit('projects.automation.handoff.' + input.action, id, identity.user.id, JSON.stringify({ projectId: project, handoffId: handoff.id, revision: handoff.revision, status: handoff.status, originalAuthorizationCertified: false }));
          const after = await worker.handoffStatus(handoff.id); check(identity); if (after.handoff.revision !== handoff.revision || after.handoff.status !== handoff.status) throw projectFieldChanged();
          return { actorId: identity.user.id, ...after, workerManagedExternally: true } satisfies ProjectAutomationHandoffStatus;
        } catch (error) {
          if (committed) throw new PortalError(409, 'PROJECT_AUTOMATION_HANDOFF_UNCERTAIN', '交接操作可能已保存，请由明确的原执行者或目标执行者重新读取当前交接记录；不会回滚或自动重试。');
          if (error instanceof Error && error.message === 'project automation handoff changed') throw projectFieldChanged();
          throw error;
        }
      }
      const before = await worker.status(); check(identity);
      const status = (value: typeof before): ProjectAutomationStatus => ({ actorId: identity.user.id, ...value, workerManagedExternally: true });
      if (!input && !ack) return status(before);
      let committed = false;
      try {
        if (input) {
          if (before.currentFieldRevision !== input.fieldRevision || (before.policy?.revision || 0) !== input.revision) throw projectFieldChanged();
          const policy = await worker.configure(input.revision, input.defaults, input.iterations, input.enabled, input.assignee, input.fieldRevision); committed = true;
          options.audit('projects.automation.configure', id, identity.user.id, JSON.stringify({ projectId: project, revision: policy.revision, enabled: policy.enabled }));
          const after = await worker.status(); check(identity); if (after.policy?.revision !== policy.revision) throw projectFieldChanged(); return status(after);
        }
        const receipt = await worker.acknowledge(ack!.eventKey, ack!.fieldRevision, ack!.ruleRevision, ack!.confirm); committed = true;
        options.audit('projects.automation.acknowledge', id, identity.user.id, JSON.stringify({ projectId: project, key: receipt.key, originalAuthorizationCertified: false }));
        await worker.status(); check(identity); return { receipt, repeatsEffect: false, originalAuthorizationCertified: false } satisfies ProjectAutomationAcknowledgement;
      } catch (error) { if (committed) throw new PortalError(409, 'PROJECT_AUTOMATION_CONFIG_UNCERTAIN', '配置或只读确认可能已经保存，请读取当前状态核对版本；不会重放规则效果。'); if (error instanceof Error && ['project automation handoff changed', 'project field rule handoff changed', 'project field automation engines conflict'].includes(error.message)) throw projectFieldChanged(); throw error; }
    } });
  });
}
