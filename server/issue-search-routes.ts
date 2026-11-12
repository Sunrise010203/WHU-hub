import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, type MetadataAccess } from './issue-metadata';
import { issueSearchQuery, searchInvalid, searchIssues } from './issue-search';

export function issueSearchRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const enabled = metadataFlag(options.env, 'WEB_ISSUE_SEARCH_ENABLED');
  app.get('/api/portal/v1/search/issues', async r => {
    await options.current(r);
    if (!enabled) throw new PortalError(503, 'ISSUE_SEARCH_DISABLED', '当前环境未开放跨仓Issue搜索。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_SEARCH', '演示环境不模拟真实跨仓Issue搜索。');
    const query = issueSearchQuery(r.query);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw searchInvalid();
    return searchIssues(adapter, query, () => options.current(r), id => options.access(r, id));
  });
}
