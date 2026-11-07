import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { forkReviews, forkReviewFlags, forkReviewId, validateForkReviews } from './fork-reviews';

export function forkReviewRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
}) {
  const flags = forkReviewFlags(options.env), root = '/api/portal/v1/repos/:id/pulls/:number/fork-reviews';
  app.get(root, async request => {
    const params = request.params as Record<string, string>, id = forkReviewId(params.id), number = forkReviewId(params.number), input = validateForkReviews(request.query);
    await options.requireUser(request);
    if (!flags.read) throw new PortalError(503, 'FORK_REVIEWS_DISABLED', '当前环境未开放跨 Fork 审核列表。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_FORK_REVIEW', '演示环境不模拟跨 Fork 审核。');
    return forkReviews(adapter, id, number, input, repoId => options.access(request, repoId));
  });
  app.post(root, { bodyLimit: 48 * 1024 }, async request => {
    const params = request.params as Record<string, string>; forkReviewId(params.id); forkReviewId(params.number);
    await options.requireUser(request);
    if (!flags.read) throw new PortalError(503, 'FORK_REVIEWS_DISABLED', '当前环境未开放跨 Fork 审核列表。');
    if (!flags.write) throw new PortalError(503, 'FORK_REVIEW_WRITE_DISABLED', '当前环境未开放跨 Fork 审核提交。');
    // Native create publishes pre-existing drafts and unseen line comments. Flags cannot bypass this NO_GO.
    throw new PortalError(422, 'UNSUPPORTED_FORK_REVIEW', '原生审核创建无法安全隔离已有草稿，门户暂不支持跨 Fork 审核提交。');
  });
}
