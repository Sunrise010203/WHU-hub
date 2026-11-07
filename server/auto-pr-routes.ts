import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { webWriteEnabled, type WebChangeAudit } from './web-changes';
import { publishAutoPr, readAutoPr, reopenAutoPr } from './auto-pr';
import { gitAppendConfig } from './git-append';
import { recoverAutoPr, startAutoPrCycle } from './auto-pr-lifecycle';

export function autoPrRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: WebChangeAudit;
}) {
  if (options.env.AUTO_PR_ENABLED !== undefined && !['true', 'false'].includes(options.env.AUTO_PR_ENABLED)) throw new Error('AUTO_PR_ENABLED must be true or false');
  const enabled = options.env.AUTO_PR_ENABLED === 'true' && webWriteEnabled(options.env);
  const append = gitAppendConfig(options.env);
  for (const [method, suffix, bodyLimit] of [['GET', '', 1024 * 1024], ['POST', '', 1024 * 1024], ['POST', '/reopen', 8192], ['POST', '/recover', 8192], ['POST', '/cycle', 1024 * 1024]] as const) app.route({ method, url: '/api/portal/v1/repos/:id/auto-pr' + suffix, bodyLimit, handler: async (request, reply) => {
    await options.requireUser(request);
    if (!enabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'AUTO_PR_DISABLED', '当前环境未启用自动审核提交。');
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_AUTO_PR', '项目编号或参数无效。');
    const access = () => options.access(request, Number(id));
    if (suffix === '/reopen') return reopenAutoPr(adapter, request.body, access, options.audit, append);
    if (suffix === '/recover') return reply.code(201).send(await recoverAutoPr(adapter, request.body, access, options.audit, append));
    if (suffix === '/cycle') return reply.code(201).send(await startAutoPrCycle(adapter, request.body, access, options.audit, append));
    if (method === 'GET') return readAutoPr(adapter, access, append);
    return reply.code(201).send(await publishAutoPr(adapter, request.body, access, options.audit, append));
  } });
}
