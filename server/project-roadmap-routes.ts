import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, type MetadataAccess } from './issue-metadata';
import { projectCustomViewQuery, type ProjectCustomView } from './project-custom-view';
import { projectRoadmap, projectRoadmapOptions, roadmapInvalid } from './project-roadmap';

export function projectRoadmapRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { customView?: ProjectCustomView; env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const enabled = metadataFlag(options.env, 'WEB_PROJECTS_ROADMAP_ENABLED');
  if (enabled && ['WEB_PROJECTS_CUSTOM_FIELDS_ENABLED', 'WEB_PROJECTS_MEMBERSHIP_ENABLED'].some(k => options.env[k] !== 'true')) throw Error('WEB_PROJECTS_ROADMAP_ENABLED requires CUSTOM_FIELDS=true and MEMBERSHIP=true');
  app.get('/api/portal/v1/repos/:id/projects/:projectId/roadmap', async r => {
    await options.current(r);
    if (!enabled) throw new PortalError(503, 'PROJECT_ROADMAP_DISABLED', '当前环境未开放Projects路线图。');
    if (!(adapter instanceof GiteaAdapter) || !options.customView) throw new PortalError(422, 'UNSUPPORTED_PROJECT', '演示环境不模拟Projects路线图。');
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw roadmapInvalid();
    const { options: timeline, native } = projectRoadmapOptions(r.query as Record<string, unknown>), env = options.env;
    const filters = projectCustomViewQuery(native, env.WEB_PROJECTS_COMBINED_FILTERS_ENABLED === 'true', true, env.WEB_PROJECTS_MULTI_SELECT_ENABLED === 'true', (env.WEB_PROJECTS_ITERATIONS_ENABLED === 'true' || env.WEB_PROJECTS_RECURRING_ENABLED === 'true'));
    const p = r.params as { id: string; projectId: string }, id = metadataId(p.id), projectId = metadataId(p.projectId), c = await MetadataContext.open(adapter, id, repo => options.access(r, repo), () => {}, false);
    const view = await options.customView(c, projectId, filters, full => { projectRoadmap(full, timeline); });
    return projectRoadmap(view, timeline);
  });
}
