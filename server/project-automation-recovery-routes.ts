import type { FastifyInstance, FastifyRequest } from 'fastify';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { projectsActor } from './projects-read';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import { ProjectCustomFields, projectFieldId } from './project-custom-fields';
import { ProjectEventStore } from './project-event-store';
import { ProjectAutomationRecoveryWorker, projectAutomationRecoveryFeatures } from './project-automation-recovery-worker';
import { projectAutomationRecoveryInput } from './project-automation-recovery-input';
import { controlProjectAutomationRecovery } from './project-automation-recovery-control';
function resolved(file: string): string {
  const absolute = path.resolve(file); let parent = absolute;
  while (!existsSync(parent)) { const next = path.dirname(parent); if (next === parent) throw Error('Cannot resolve recovery database path'); parent = next; }
  return path.resolve(realpathSync(parent), path.relative(parent, absolute));
}
export function projectAutomationRecoveryRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; staticRoots: string[]; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const features = projectAutomationRecoveryFeatures(options.env), write = metadataFlag(options.env, 'WEB_WRITE_ENABLED'); let fields: ProjectCustomFields | undefined, events: ProjectEventStore | undefined;
  if (features.enabled) {
    const files = ['PROJECT_EVENT_DB_PATH', 'PROJECT_FIELDS_DB_PATH'].map(key => {
      const file = options.env[key]; if (!file || !path.isAbsolute(file)) throw Error('Recovery requires explicit absolute persistent ' + key); const target = resolved(file);
      for (const root of ['public', 'dist', ...options.staticRoots]) { const rel = path.relative(resolved(root), target); if (!rel || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) throw Error('Recovery databases must not be publicly served'); }
      for (const [name, value] of Object.entries(options.env)) if (name !== key && name.endsWith('_DB_PATH') && value && value !== ':memory:' && path.relative(resolved(value), target) === '') throw Error('Recovery requires distinct dedicated databases'); return file;
    });
    if (adapter instanceof GiteaAdapter) { for (const file of files) mkdirSync(path.dirname(file), { recursive: true }); events = new ProjectEventStore(files[0]); try { fields = new ProjectCustomFields(files[1], adapter.config.giteaUrl); } catch (error) { events.close(); throw error; } app.addHook('onClose', async () => { fields?.close(); events?.close(); }); }
  }
  app.register(async scope => {
    scope.removeContentTypeParser('application/json'); scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 32768 }, (_r, body, done) => { try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(metadataInvalid()); } });
    const root = '/api/portal/v1/repos/:id/projects/:projectId/automation/recoveries';
    for (const action of ['prepare', 'status', 'review', 'resolve', 'cancel', 'accept'] as const) {
      const method = action === 'status' ? 'GET' : 'POST', suffix = action === 'prepare' ? '/prepare' : '/:recoveryId' + (action === 'status' ? '' : '/' + action);
      scope.route({ method, url: root + suffix, bodyLimit: 32768, handler: async r => {
        const identity = await options.current(r), bound = projectsActor(identity); if (!features.enabled) throw new PortalError(503, 'PROJECT_AUTOMATION_RECOVERY_DISABLED', '当前环境未开放显式管理员恢复。');
        if (!(adapter instanceof GiteaAdapter) || !fields || !events) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟管理员恢复。'); if (method === 'POST' && !write) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未开放网页修改。');
        metadataInput(r.query, []); if (method === 'GET' && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
        const p = r.params as Record<string, string>, repo = metadataId(p.id), project = metadataId(p.projectId), id = action === 'prepare' ? undefined : projectFieldId(p.recoveryId), input = action === 'status' ? undefined : projectAutomationRecoveryInput(r.body, identity.user.id, action);
        const check = (current: Identity) => { if (projectsActor(identity) !== bound || projectsActor(current) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。'); };
        const worker = new ProjectAutomationRecoveryWorker(adapter, fields, repo, project, async id => { check(identity); const current = await options.access(r, id); check(current.identity); return current; }, features, events);
        const after = await controlProjectAutomationRecovery(worker, identity.user.id, id, input, detail => options.audit('projects.automation.recovery.' + action, repo, identity.user.id, JSON.stringify({ projectId: project, ...detail, originalAuthorizationCertified: false })));
        check(identity); return after;
      } });
    }
  });
}
