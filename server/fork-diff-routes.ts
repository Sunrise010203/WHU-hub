import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { forkDiff, forkDiffEnabled, forkDiffId, validateForkDiff } from './fork-diff';

export function forkDiffRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
}) {
  const enabled = forkDiffEnabled(options.env);
  app.get('/api/portal/v1/repos/:id/pulls/:number/fork-diff', async request => {
    const params = request.params as Record<string, string>, id = forkDiffId(params.id), number = forkDiffId(params.number), input = validateForkDiff(request.query);
    await options.requireUser(request);
    if (!enabled) throw new PortalError(503, 'FORK_DIFF_DISABLED', '当前环境未开放跨 Fork 固定差异读取。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_FORK_DIFF', '演示环境不模拟跨 Fork 差异。');
    return forkDiff(adapter, id, number, input, repoId => options.access(request, repoId));
  });
}
