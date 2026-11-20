import type { FastifyInstance, FastifyRequest } from 'fastify';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import type { Repository } from '../shared/contracts';
import { publishWebChanges, publishBinaryChanges, reconcileWebChanges, webWriteEnabled, type WebChangeAudit } from './web-changes';
import { writeFlag } from './management-auth';
import { BINARY_CHANGE_BODY_LIMIT } from '../shared/version-lifecycle';

export function webChangeRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: WebChangeAudit;
}) {
  const enabled = webWriteEnabled(options.env);
  const binaryEnabled = writeFlag(options.env, 'WEB_BINARY_WRITE_ENABLED');
  if (binaryEnabled && !enabled) throw Error('WEB_BINARY_WRITE_ENABLED requires WEB_WRITE_ENABLED=true');
  const largeBodyEnabled = binaryEnabled && adapter instanceof GiteaAdapter;
  app.post('/api/portal/v1/repos/:id/changes/reconcile', { bodyLimit: 128 * 1024 }, async request => {
    await options.requireUser(request);
    if (!enabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未启用网页提交核对。');
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_CHANGE', '核对参数无效。');
    return reconcileWebChanges(adapter, request.body, async () => {
      const current = await options.access(request, Number(id));
      if (current.repo.id !== Number(id)) throw new PortalError(404, 'NOT_FOUND', '项目不存在，或你没有访问权限。');
      return current;
    });
  });
  for (const binary of [false, true]) app.post('/api/portal/v1/repos/:id/' + (binary ? 'binary-changes' : 'changes'), {
    bodyLimit: binary && largeBodyEnabled ? BINARY_CHANGE_BODY_LIMIT : 1024 * 1024,
    ...(binary && largeBodyEnabled ? { onRequest: async (request: FastifyRequest) => { await options.requireUser(request); } } : {}),
  }, async (request, reply) => {
    if (!binary || !largeBodyEnabled) await options.requireUser(request);
    if (!enabled || binary && !binaryEnabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未启用真实网页写入。');
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new PortalError(400, 'INVALID_CHANGE', '项目编号无效。');
    if (binary && Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_CHANGE', '二进制提交不接受查询参数。');
    const result = await (binary ? publishBinaryChanges : publishWebChanges)(adapter, request.body, () => options.access(request, Number(id)), options.audit);
    return reply.code(201).send(result);
  });
}
