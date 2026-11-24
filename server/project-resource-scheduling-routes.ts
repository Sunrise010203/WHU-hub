import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, metadataInput, metadataInvalid, type MetadataAccess } from './issue-metadata';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import type { ProjectCustomView } from './project-custom-view';
import { projectPortfolioInput } from './project-portfolio';
import type { ProjectResourceSchedulingInput } from '../shared/project-resource-scheduling';
import { projectResourceSchedulingPreview } from './project-resource-scheduling-preview';

export function projectResourceSchedulingRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { customView?: ProjectCustomView; env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED');
  if (enabled && options.env.WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED !== 'true') throw Error('WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED requires WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED=true');
  app.register(async scope => {
    scope.removeContentTypeParser('application/json'); scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 32 * 1024 }, (_request, body, done) => {
      try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(metadataInvalid()); }
    });
    scope.post('/api/portal/v1/projects/planning/resource-preview', async r => {
      await options.current(r);
      if (!enabled) throw new PortalError(503, 'PROJECT_RESOURCE_SCHEDULING_DISABLED', '当前环境未开放资源日历约束排程预览。');
      if (!(adapter instanceof GiteaAdapter) || !options.customView) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟原生资源约束规划。');
      metadataInput(r.query, []); const body = metadataInput(r.body, ['planning', 'scheduling']);
      return projectResourceSchedulingPreview(body.scheduling as ProjectResourceSchedulingInput, adapter, projectPortfolioInput(body.planning, options.env), options.customView, () => options.current(r), id => options.access(r, id));
    });
  });
}
