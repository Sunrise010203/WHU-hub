import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, metadataInput, type MetadataAccess } from './issue-metadata';
import type { ProjectCustomView } from './project-custom-view';
import { projectPortfolio, projectPortfolioInput } from './project-portfolio';

export function projectPortfolioRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { customView?: ProjectCustomView; env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_PORTFOLIO_ENABLED');
  if (enabled && options.env.WEB_PROJECTS_ROADMAP_ENABLED !== 'true') throw Error('WEB_PROJECTS_PORTFOLIO_ENABLED requires WEB_PROJECTS_ROADMAP_ENABLED=true');
  app.post('/api/portal/v1/projects/roadmap/preview', { bodyLimit: 32 * 1024 }, async r => {
    await options.current(r);
    if (!enabled) throw new PortalError(503, 'PROJECT_PORTFOLIO_DISABLED', '当前环境未开放多项目统一路线图。');
    if (!(adapter instanceof GiteaAdapter) || !options.customView) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟多项目统一路线图。');
    metadataInput(r.query, []);
    const targets = projectPortfolioInput(r.body, options.env);
    return projectPortfolio(adapter, targets, options.customView, () => options.current(r), id => options.access(r, id));
  });
}
