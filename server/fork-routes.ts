import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import { createFork, createForkPull, forkStatus, forkId, forkWriteEnabled, type ForkAudit } from './forks';

export function forkRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: ForkAudit;
}) {
  const enabled = forkWriteEnabled(options.env), root = '/api/portal/v1/repos/:id';
  const params = (request: FastifyRequest, key: string) => {
    const value = (request.params as Record<string, string>)[key]; if (!/^[1-9]\d*$/.test(value)) throw new PortalError(400, 'INVALID_FORK_REQUEST', '仓库编号无效。'); return forkId(Number(value));
  };
  const query = (request: FastifyRequest) => { if (Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_FORK_REQUEST', '不支持额外查询参数。'); };
  const writes = () => { if (!enabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'FORK_WRITE_DISABLED', '当前环境未开放 Fork 与跨 Fork PR 写入。'); };
  app.post(root + '/forks', { bodyLimit: 16 * 1024 }, async (request, reply) => {
    await options.requireUser(request); writes(); query(request);
    return reply.code(202).send(await createFork(adapter as GiteaAdapter, params(request, 'id'), request.body, id => options.access(request, id), options.audit));
  });
  app.get(root + '/forks/:forkId', async request => {
    await options.requireUser(request); query(request);
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_FORK', '演示环境不模拟真实 Fork 状态。');
    return forkStatus(adapter, params(request, 'id'), params(request, 'forkId'), id => options.access(request, id));
  });
  app.post(root + '/fork-pulls', { bodyLimit: 48 * 1024 }, async (request, reply) => {
    await options.requireUser(request); writes(); query(request);
    return reply.code(201).send(await createForkPull(adapter as GiteaAdapter, params(request, 'id'), request.body, id => options.access(request, id), options.audit));
  });
}
