import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import { forkDiffId } from './fork-diff';
import { mergeForkPull } from './fork-merge';

export function forkMergeRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { enabled: boolean; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; guard(identity: Identity, repo: Repository, sha: string, branch: string): Promise<void>; audit(repo: number, actor: number, detail: string): void }) {
  app.post('/api/portal/v1/repos/:id/pulls/:number/fork-merge', async request => {
    const actor = await options.current(request);
    if (!options.enabled) throw new PortalError(503, 'FORK_MERGE_DISABLED', '当前环境未开放跨 Fork 合并。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_FORK_MERGE', '演示环境不模拟跨 Fork 合并。');
    if (Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_FORK_MERGE', '合并不接受查询参数。');
    const p = request.params as Record<string, string>, id = forkDiffId(p.id);
    const result = await mergeForkPull(adapter, id, forkDiffId(p.number), request.body, repoId => options.access(request, repoId), options.guard);
    options.audit(id, actor.user.id, JSON.stringify(result)); return result;
  });
}
