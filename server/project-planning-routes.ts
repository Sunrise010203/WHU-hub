import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, metadataInput, type MetadataAccess } from './issue-metadata';
import type { ProjectCustomView } from './project-custom-view';
import { projectPortfolioInput } from './project-portfolio';
import { projectPlanning } from './project-planning';

export function projectPlanningRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { customView?: ProjectCustomView; env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_PLANNING_ENABLED');
  if (enabled && options.env.WEB_PROJECTS_PORTFOLIO_ENABLED !== 'true') throw Error('WEB_PROJECTS_PLANNING_ENABLED requires WEB_PROJECTS_PORTFOLIO_ENABLED=true');
  app.post('/api/portal/v1/projects/planning/preview', { bodyLimit: 32 * 1024 }, async r => {
    await options.current(r);
    if (!enabled) throw new PortalError(503, 'PROJECT_PLANNING_DISABLED', '当前环境未开放跨项目依赖与关键路径。');
    if (!(adapter instanceof GiteaAdapter) || !options.customView) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟跨项目依赖规划。');
    metadataInput(r.query, []);
    return projectPlanning(adapter, projectPortfolioInput(r.body, options.env), options.customView, () => options.current(r), id => options.access(r, id));
  });
}
