import type { FastifyInstance, FastifyRequest } from 'fastify';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import type { Repository } from '../shared/contracts';
import { createRef, listRefs, resolveRef, refWriteEnabled, type RefAudit } from './refs';

export function refRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: RefAudit;
}) {
  const enabled = refWriteEnabled(options.env), root = '/api/portal/v1/repos/:id/refs';
  const access = (request: FastifyRequest) => {
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new PortalError(400, 'INVALID_REF_REQUEST', '项目编号无效。');
    return () => options.access(request, Number(id));
  };
  app.get(root, async request => { await options.requireUser(request); return listRefs(adapter, request.query, access(request)); });
  app.get(root + '/resolve', async request => { await options.requireUser(request); return resolveRef(adapter, request.query, access(request)); });
  app.post(root, { bodyLimit: 16 * 1024 }, async (request, reply) => {
    await options.requireUser(request);
    if (!enabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'REF_WRITE_DISABLED', '当前环境未开放真实版本创建。');
    return reply.code(201).send(await createRef(adapter, request.body, access(request), options.audit));
  });
}
