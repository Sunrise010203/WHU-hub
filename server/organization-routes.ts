import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { OrganizationContext } from './organizations';

export function organizationRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { enabled: boolean; current(request: FastifyRequest): Promise<Identity> }) {
  for (const kind of ['orgs', 'teams'] as const) app.get('/api/portal/v1/' + kind, async request => {
    await options.current(request);
    if (!options.enabled) throw new PortalError(503, 'ORGANIZATION_READ_DISABLED', '当前环境未开放组织和团队清单。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ORGANIZATION_READ', '演示环境不模拟真实组织和团队。');
    if (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined) throw new PortalError(400, 'INVALID_ORGANIZATION_REQUEST', '组织清单读取不接受请求正文。');
    return OrganizationContext.list(adapter, () => options.current(request), kind, request.query);
  });
}
