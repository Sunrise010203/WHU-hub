import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import type { ProjectCustomView } from './project-custom-view';
import { metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import { projectSchedulingDatabasePath } from './project-scheduling-config-path';
import { ProjectSchedulingConfigs } from './project-scheduling-config-store';
import { projectSchedulingConfig } from './project-scheduling-config-worker';

export function projectSchedulingConfigRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { customView?: ProjectCustomView; env: NodeJS.ProcessEnv; staticRoots: string[]; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED');
  if (enabled && options.env.WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED !== 'true') throw Error('WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED requires WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED=true');
  if (enabled) metadataFlag(options.env, 'WEB_WRITE_ENABLED');
  let store: ProjectSchedulingConfigs | undefined, assertPath = () => {};
  if (enabled || options.env.PROJECT_SCHEDULING_DB_PATH && existsSync(options.env.PROJECT_SCHEDULING_DB_PATH)) {
    const file = projectSchedulingDatabasePath(options.env, options.staticRoots);
    if (enabled && adapter instanceof GiteaAdapter) {
      mkdirSync(path.dirname(file), { recursive: true }); store = new ProjectSchedulingConfigs(file, adapter.config.giteaUrl); const initial = statSync(file, { bigint: true });
      assertPath = () => { const current = statSync(file, { bigint: true }); if (projectSchedulingDatabasePath(options.env, options.staticRoots) !== file || current.dev !== initial.dev || current.ino !== initial.ino) throw new PortalError(503, 'PROJECT_SCHEDULING_STORE_CHANGED', '排程配置私有存储路径或文件身份已变化。'); };
      app.addHook('onClose', async () => store?.close());
    }
  }
  app.register(async scope => {
    scope.removeContentTypeParser('application/json'); scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 32768 }, (_r, body, done) => { try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(metadataInvalid()); } });
    const root = '/api/portal/v1/repos/:id/projects/:projectId/scheduling-configs/:configId';
    for (const action of ['get','preview','create','update','archive','restore'] as const) scope.route({ method: action === 'get' ? 'GET' : 'POST', url: root + (action === 'get' ? '' : '/' + action), bodyLimit: 32768, handler: async r => {
      await options.current(r);
      if (!enabled) throw new PortalError(503, 'PROJECT_SCHEDULING_CONFIG_DISABLED', '当前环境未开放持久排程配置。');
      if (!(adapter instanceof GiteaAdapter) || !store || !options.customView) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟持久排程配置。');
      metadataInput(r.query, []); if (action === 'get' && (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
      const p = r.params as Record<string, string>; assertPath();
      return projectSchedulingConfig(action, metadataId(p.id), metadataId(p.projectId), p.configId, r.body, adapter, store, { env: options.env, current: () => options.current(r), access: id => options.access(r,id), customView: options.customView, audit: options.audit, assertPath });
    } });
  });
}
