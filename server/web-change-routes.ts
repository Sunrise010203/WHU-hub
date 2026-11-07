import type { FastifyInstance, FastifyRequest } from 'fastify';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import type { Repository } from '../shared/contracts';
import { publishWebChanges, webWriteEnabled, type WebChangeAudit } from './web-changes';

export function webChangeRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: WebChangeAudit;
}) {
  const enabled = webWriteEnabled(options.env);
  app.post('/api/portal/v1/repos/:id/changes', { bodyLimit: 1024 * 1024 }, async (request, reply) => {
    await options.requireUser(request);
    if (!enabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未启用真实网页写入。');
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new PortalError(400, 'INVALID_CHANGE', '项目编号无效。');
    const result = await publishWebChanges(adapter, request.body, () => options.access(request, Number(id)), options.audit);
    return reply.code(201).send(result);
  });
}
