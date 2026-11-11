import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { advancedProtectionFlags, protectionId, readCodeownerProtection, changeCodeownerProtection, type ProtectionAudit } from './advanced-protection';

export function advancedProtectionRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; audit: ProtectionAudit;
}) {
  const flags = advancedProtectionFlags(options.env), root = '/api/portal/v1/repos/:id/security/codeowner-protection';
  const enabled = async (request: FastifyRequest, write = false) => {
    await options.requireUser(request);
    if (!flags.read || write && !flags.write) throw new PortalError(503, 'CODEOWNER_PROTECTION_DISABLED', '当前环境未开放此CODEOWNERS保护操作。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_CODEOWNER_PROTECTION', '演示环境不模拟真实保护策略。');
    return protectionId((request.params as Record<string, string>).id);
  };
  app.get(root, async request => readCodeownerProtection(adapter as GiteaAdapter, await enabled(request), request.query, id => options.access(request, id)));
  app.post(root, { bodyLimit: 8192 }, async request => {
    const id = await enabled(request, true); if (Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_CODEOWNER_PROTECTION', '写入不接受额外查询字段。');
    return changeCodeownerProtection(adapter as GiteaAdapter, id, request.body, id => options.access(request, id), options.audit);
  });
}
