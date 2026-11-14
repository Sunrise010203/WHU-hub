import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { metadataFlag, type MetadataAccess } from './issue-metadata';
import { issueSearchQuery, searchInvalid, searchIssues, searchPulls } from './issue-search';

export function issueSearchRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const enabled = metadataFlag(options.env, 'WEB_ISSUE_SEARCH_ENABLED'), pullsEnabled = metadataFlag(options.env, 'WEB_PULL_SEARCH_ENABLED');
  const filtersEnabled = metadataFlag(options.env, 'WEB_DISCUSSION_SEARCH_FILTERS_ENABLED');
  if (filtersEnabled && !enabled && !pullsEnabled) throw Error('WEB_DISCUSSION_SEARCH_FILTERS_ENABLED requires WEB_ISSUE_SEARCH_ENABLED=true or WEB_PULL_SEARCH_ENABLED=true');
  for (const pulls of [false, true]) app.get('/api/portal/v1/search/' + (pulls ? 'pulls' : 'issues'), async r => {
    await options.current(r);
    if (!(pulls ? pullsEnabled : enabled)) throw new PortalError(503, pulls ? 'PULL_SEARCH_DISABLED' : 'ISSUE_SEARCH_DISABLED', '当前环境未开放此跨仓搜索。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, pulls ? 'UNSUPPORTED_PULL_SEARCH' : 'UNSUPPORTED_ISSUE_SEARCH', '演示环境不模拟真实跨仓讨论搜索。');
    const query = issueSearchQuery(r.query, filtersEnabled);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw searchInvalid();
    return (pulls ? searchPulls : searchIssues)(adapter, query, () => options.current(r), id => options.access(r, id));
  });
}
