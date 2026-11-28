import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { metadataId, metadataInput, metadataInvalid } from './issue-metadata';
import { OrganizationLabels } from './organization-labels';

export function organizationLabelRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { enabled: boolean; current(request: FastifyRequest): Promise<Identity>; audit(event: string, actor: number, detail: string): void }) {
  for (const [method, suffix] of [['GET', '/management'], ['POST', '/management'], ['GET', '/:labelId/management'], ['PATCH', '/:labelId/management'], ['POST', '/:labelId/management/delete']] as const) app.route({ method, url: '/api/portal/v1/orgs/:org/labels' + suffix, bodyLimit: 16 * 1024, handler: async (request, reply) => {
    await options.current(request);
    if (!options.enabled) throw new PortalError(503, 'ORGANIZATION_WRITE_DISABLED', '当前环境未开放组织写管理。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ORGANIZATION_WRITE', '演示环境不模拟组织标签治理。');
    metadataInput(request.query, []);
    if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw metadataInvalid();
    const p = request.params as Record<string, string>, id = p.labelId === undefined ? undefined : metadataId(p.labelId), c = await OrganizationLabels.open(adapter, () => options.current(request), p.org, options.audit);
    if (id !== undefined) return method === 'GET' ? c.snapshot(id) : c.mutate(id, request.body, method === 'POST');
    return method === 'GET' ? c.catalog() : reply.code(201).send(await c.create(request.body));
  } });
}
