import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import { forkReviewId } from './fork-reviews';
import { GiteaAdapter } from './gitea';
import { previewIsolatedReview, readIsolatedReviewContext, submitIsolatedReview, type IsolatedReviewAudit } from './isolated-pull-review';
import { writeFlag } from './management-auth';

export function isolatedPullReviewRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: IsolatedReviewAudit;
}) {
  const enabled = writeFlag(options.env, 'WEB_ISOLATED_PULL_REVIEWS_ENABLED');
  app.get('/api/portal/v1/repos/:id/pulls/:number/isolated-review/context', async request => {
    await options.requireUser(request);
    if (!enabled) throw new PortalError(503, 'ISOLATED_REVIEWS_DISABLED', '当前环境未开放原生v2隔离审核。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'ISOLATED_REVIEW_UNSUPPORTED', '演示环境不模拟隔离审核。');
    if (Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_ISOLATED_REVIEW', '审核不接受额外查询字段。');
    const p = request.params as Record<string, string>;
    return readIsolatedReviewContext(adapter, forkReviewId(p.id), forkReviewId(p.number), id => options.access(request, id));
  });
  for (const preview of [true, false]) app.post('/api/portal/v1/repos/:id/pulls/:number/isolated-review' + (preview ? '/preview' : ''), { bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
    await options.requireUser(request);
    if (!enabled) throw new PortalError(503, 'ISOLATED_REVIEWS_DISABLED', '当前环境未开放原生v2隔离审核。');
    if (options.env.MAINTENANCE_MODE === 'true') throw new PortalError(503, 'MAINTENANCE_MODE', '维护期间不能预览或提交审核。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'ISOLATED_REVIEW_UNSUPPORTED', '演示环境不模拟隔离审核。');
    if (Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_ISOLATED_REVIEW', '审核不接受额外查询字段。');
    const p = request.params as Record<string, string>, id = forkReviewId(p.id), number = forkReviewId(p.number), access = (id: number) => options.access(request, id);
    const result = preview ? await previewIsolatedReview(adapter, id, number, request.body, access) : await submitIsolatedReview(adapter, id, number, request.body, access, options.audit);
    return reply.code(preview ? 200 : 201).send(result);
  });
}
