import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, metadataInput, metadataInvalid, type MetadataAccess } from './issue-metadata';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import type { ProjectCustomView } from './project-custom-view';
import { projectPortfolioInput } from './project-portfolio';
import { projectRecursivePlanning } from './project-recursive-planning';

export function projectRecursivePlanningRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { customView?: ProjectCustomView; env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED');
  if (enabled && options.env.WEB_PROJECTS_PORTFOLIO_ENABLED !== 'true') throw Error('WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED requires WEB_PROJECTS_PORTFOLIO_ENABLED=true');
  app.register(async scope => {
    scope.removeContentTypeParser('application/json'); scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 32 * 1024 }, (_request, body, done) => {
      try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(metadataInvalid()); }
    });
    scope.post('/api/portal/v1/projects/planning/recursive-preview', async r => {
      await options.current(r);
      if (!enabled) throw new PortalError(503, 'PROJECT_RECURSIVE_PLANNING_DISABLED', '当前环境未开放完整递归依赖规划。');
      if (!(adapter instanceof GiteaAdapter) || !options.customView) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟原生递归依赖规划。');
      metadataInput(r.query, []);
      return projectRecursivePlanning(adapter, projectPortfolioInput(r.body, options.env), options.customView, () => options.current(r), id => options.access(r, id));
    });
  });
}
