import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { discussionContentSnapshot, editDiscussionContent } from './discussion-content';
import { forkContentContext } from './fork-content';

export function discussionContentRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>; access(request: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_DISCUSSION_CONTENT_ENABLED');
  const forkContent = metadataFlag(options.env, 'WEB_FORK_PULL_CONTENT_ENABLED');
  if (forkContent && !enabled) throw Error('WEB_FORK_PULL_CONTENT_ENABLED requires WEB_DISCUSSION_CONTENT_ENABLED=true');
  for (const method of ['GET', 'PATCH'] as const) app.route({ method, url: '/api/portal/v1/repos/:id/pulls/:number/fork-content', bodyLimit: 64 * 1024, handler: async request => {
    const identity = await options.requireUser(request);
    if (!forkContent) throw new PortalError(503, 'FORK_CONTENT_DISABLED', '当前环境未开放跨Fork PR内容编辑。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_FORK_CONTENT', '演示环境不模拟真实跨Fork内容编辑。');
    metadataInput(request.query, []); if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
    const p = request.params as Record<string, string>, id = metadataId(p.id), number = metadataId(p.number), guarded = forkContentContext(adapter, id, identity, repo => options.access(request, repo));
    const c = await MetadataContext.open(adapter, id, guarded.access, options.audit, false);
    return method === 'GET' ? discussionContentSnapshot(c, 'pulls', number, guarded.policy) : editDiscussionContent(c, 'pulls', number, request.body, guarded.policy);
  } });
  for (const kind of ['issues', 'pulls'] as const) for (const method of ['GET', 'PATCH'] as const) app.route({ method, url: `/api/portal/v1/repos/:id/${kind}/:number/content`, bodyLimit: 64 * 1024, handler: async request => {
    await options.requireUser(request);
    if (!enabled) throw new PortalError(503, 'DISCUSSION_CONTENT_DISABLED', '当前环境未开放标题和正文编辑。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_DISCUSSION_CONTENT', '演示环境不模拟真实讨论编辑。');
    metadataInput(request.query, []);
    if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
    const p = request.params as Record<string, string>, number = metadataId(p.number), c = await MetadataContext.open(adapter, metadataId(p.id), repo => options.access(request, repo), options.audit, false);
    return method === 'GET' ? discussionContentSnapshot(c, kind, number) : editDiscussionContent(c, kind, number, request.body);
  } });
}
