import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { reviewerRequestFlags, reviewerRequestId, readReviewerRequests, reviewerCandidates, changeReviewerRequest, type ReviewerAudit } from './pr-reviewer-requests';

export function prReviewerRequestRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: ReviewerAudit;
}) {
  const flags = reviewerRequestFlags(options.env), root = '/api/portal/v1/repos/:id/pulls/:number/reviewer-requests';
  const enabled = async (request: FastifyRequest, write = false) => {
    await options.requireUser(request);
    if (!flags.read || write && !flags.write) throw new PortalError(503, 'REVIEWER_REQUESTS_DISABLED', '当前环境未开放此审核人请求操作。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_REVIEWER_REQUEST', '演示环境不模拟真实审核人请求。');
    const p = request.params as Record<string, string>; return [reviewerRequestId(p.id), reviewerRequestId(p.number)] as const;
  };
  for (const candidates of [false, true]) app.get(root + (candidates ? '/candidates' : ''), async request => {
    const [id, number] = await enabled(request);
    return (candidates ? reviewerCandidates : readReviewerRequests)(adapter as GiteaAdapter, id, number, request.query, id => options.access(request, id));
  });
  app.post(root, { bodyLimit: 8192 }, async request => {
    const [id, number] = await enabled(request, true);
    if (Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_REVIEWER_REQUEST', '写入不接受额外查询字段。');
    return changeReviewerRequest(adapter as GiteaAdapter, id, number, request.body, id => options.access(request, id), options.audit);
  });
}
