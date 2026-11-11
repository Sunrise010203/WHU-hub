import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { reviewCommentFlags, reviewCommentId, readReviewComments, changeResolution, type ResolutionAudit } from './pr-review-threads';

export function prReviewCommentRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; audit: ResolutionAudit;
}) {
  const flags = reviewCommentFlags(options.env), root = '/api/portal/v1/repos/:id/pulls/:number/reviews/:reviewId/line-comments';
  const enabled = async (request: FastifyRequest, write = false) => {
    await options.requireUser(request);
    if (!flags.read || write && !flags.write) throw new PortalError(503, 'REVIEW_COMMENTS_DISABLED', '当前环境未开放此已提交行评论操作。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_REVIEW_COMMENTS', '演示环境不模拟真实行评论。');
    const p = request.params as Record<string, string>; return [reviewCommentId(p.id), reviewCommentId(p.number), reviewCommentId(p.reviewId)] as const;
  };
  app.get(root, async request => {
    const [id, number, reviewId] = await enabled(request);
    return readReviewComments(adapter as GiteaAdapter, id, number, reviewId, request.query, id => options.access(request, id));
  });
  app.post(root + '/:commentId/resolution', { bodyLimit: 8192 }, async request => {
    const [id, number, reviewId] = await enabled(request, true);
    if (Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_REVIEW_COMMENTS', '写入不接受额外查询字段。');
    return changeResolution(adapter as GiteaAdapter, id, number, reviewId, reviewCommentId((request.params as Record<string, string>).commentId), request.body, id => options.access(request, id), options.audit);
  });
}
