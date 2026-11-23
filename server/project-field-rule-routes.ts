import type { FastifyInstance, FastifyRequest } from 'fastify';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { ProjectFieldRuleStatus, ProjectFieldRuleAcknowledgement } from '../shared/project-field-rules';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { projectsActor } from './projects-read';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import { ProjectFieldRuleWorker, projectFieldRuleFeatures } from './project-field-rule-worker';
import { ProjectCustomFields, projectFieldChanged } from './project-custom-fields';
import { ProjectEventStore } from './project-event-store';
import { projectFieldRuleConfiguration, projectFieldRuleAcknowledgement } from './project-field-rule-input';
function resolved(file: string): string {
  const absolute = path.resolve(file); let parent = absolute;
  while (!existsSync(parent)) { const next = path.dirname(parent); if (next === parent) throw Error('Cannot resolve field rule database path'); parent = next; }
  return path.resolve(realpathSync(parent), path.relative(parent, absolute));
}
export function projectFieldRuleRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; staticRoots: string[]; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_FIELD_RULES_CONFIG_ENABLED'), write = metadataFlag(options.env, 'WEB_WRITE_ENABLED'), features = projectFieldRuleFeatures(options.env);
  if (enabled && !features.enabled) throw Error('WEB_PROJECTS_FIELD_RULES_CONFIG_ENABLED requires WEB_PROJECTS_FIELD_RULES_ENABLED=true');
  let events: ProjectEventStore | undefined, fields: ProjectCustomFields | undefined;
  if (enabled) {
    const files = ['PROJECT_EVENT_DB_PATH', 'PROJECT_FIELDS_DB_PATH'].map(key => {
      const file = options.env[key]; if (!file || !path.isAbsolute(file)) throw Error('Field rule HTTP requires explicit absolute persistent ' + key);
      const target = resolved(file);
      for (const root of ['public', 'dist', ...options.staticRoots]) { const rel = path.relative(resolved(root), target); if (!rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) throw Error('Field rule databases must not be publicly served'); }
      for (const [name, value] of Object.entries(options.env)) if (name !== key && name.endsWith('_DB_PATH') && value && value !== ':memory:' && path.relative(resolved(value), target) === '') throw Error('Field rule databases require distinct dedicated database paths');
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
    const root = '/api/portal/v1/repos/:id/projects/:projectId/field-rules';
    for (const [method, suffix] of [['GET', ''], ['POST', '/configure'], ['POST', '/acknowledge']] as const) scope.route({ method, url: root + suffix, bodyLimit: 32768, handler: async r => {
      const identity = await options.current(r), bound = projectsActor(identity);
      if (!enabled) throw new PortalError(503, 'PROJECT_FIELD_RULE_CONFIG_DISABLED', '当前环境未开放通用字段规则配置入口。');
      if (!(adapter instanceof GiteaAdapter) || !fields || !events) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟通用字段规则执行。');
      if (method === 'POST' && !write) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未开放网页修改。');
      metadataInput(r.query, []);
      if (method === 'GET' && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
      const p = r.params as Record<string, string>, id = metadataId(p.id), project = metadataId(p.projectId), input = suffix === '/configure' ? projectFieldRuleConfiguration(r.body, identity.user.id) : undefined, ack = suffix === '/acknowledge' ? projectFieldRuleAcknowledgement(r.body, identity.user.id) : undefined;
      const check = (current: Identity) => { if (projectsActor(identity) !== bound || projectsActor(current) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。'); };
      const worker = new ProjectFieldRuleWorker(adapter, events, fields, id, project, async repo => { check(identity); const current = await options.access(r, repo); check(current.identity); return current; }, features);
      const before = await worker.status(); check(identity);
      const status = (value: typeof before): ProjectFieldRuleStatus => ({ actorId: identity.user.id, ...value, workerManagedExternally: true });
      if (!input && !ack) return status(before);
      let committed = false;
      try {
        if (input) {
          if (before.currentFieldRevision !== input.fieldRevision || (before.policy?.revision || 0) !== input.revision) throw projectFieldChanged();
          const policy = await worker.configure(input.revision, input.fieldRevision, input.rules, input.enabled); committed = true;
          options.audit('projects.field-rules.configure', id, identity.user.id, JSON.stringify({ projectId: project, revision: policy.revision, enabled: policy.enabled }));
          const after = await worker.status(); check(identity); if (after.policy?.revision !== policy.revision) throw projectFieldChanged(); return status(after);
        }
        const receipt = await worker.acknowledge(ack!.eventKey, ack!.fieldRevision, ack!.ruleRevision, ack!.confirm); committed = true;
        options.audit('projects.field-rules.acknowledge', id, identity.user.id, JSON.stringify({ projectId: project, key: receipt.key, originalAuthorizationCertified: false }));
        await worker.status(); check(identity); return { receipt, repeatsEffect: false, originalAuthorizationCertified: false } satisfies ProjectFieldRuleAcknowledgement;
      } catch (error) {
        if (committed) throw new PortalError(409, 'PROJECT_FIELD_RULE_CONFIG_UNCERTAIN', '配置或只读确认可能已经保存，请读取当前状态核对版本；不会重放规则效果。');
        if (error instanceof Error && error.message === 'project field automation engines conflict') throw new PortalError(409, 'PROJECT_FIELD_RULE_ENGINE_CONFLICT', '原自动规则仍启用或有未确认结果；不能切换执行引擎。');
        throw error;
      }
    } });
  });
}
