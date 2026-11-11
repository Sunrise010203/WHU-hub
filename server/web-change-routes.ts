import type { FastifyInstance, FastifyRequest } from 'fastify';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import type { Repository } from '../shared/contracts';
import { publishWebChanges, publishBinaryChanges, webWriteEnabled, type WebChangeAudit } from './web-changes';
import { writeFlag } from './management-auth';

export function webChangeRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: WebChangeAudit;
}) {
  const enabled = webWriteEnabled(options.env);
  const binaryEnabled = writeFlag(options.env, 'WEB_BINARY_WRITE_ENABLED');
  if (binaryEnabled && !enabled) throw Error('WEB_BINARY_WRITE_ENABLED requires WEB_WRITE_ENABLED=true');
  for (const binary of [false, true]) app.post('/api/portal/v1/repos/:id/' + (binary ? 'binary-changes' : 'changes'), { bodyLimit: 1024 * 1024 }, async (request, reply) => {
    await options.requireUser(request);
    if (!enabled || binary && !binaryEnabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未启用真实网页写入。');
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new PortalError(400, 'INVALID_CHANGE', '项目编号无效。');
    if (binary && Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_CHANGE', '二进制提交不接受查询参数。');
    const result = await (binary ? publishBinaryChanges : publishWebChanges)(adapter, request.body, () => options.access(request, Number(id)), options.audit);
    return reply.code(201).send(result);
  });
}
