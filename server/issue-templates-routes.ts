import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { MetadataContext, metadataFlag, metadataId, metadataInput, metadataInvalid, type MetadataAccess } from './issue-metadata';
import { issueTemplates } from './issue-templates';

export function issueTemplatesRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess> }) {
  const enabled = metadataFlag(options.env, 'WEB_ISSUE_TEMPLATES_ENABLED');
  app.get('/api/portal/v1/repos/:id/issue-templates', async r => {
    await options.current(r);
    if (!enabled) throw new PortalError(503, 'ISSUE_TEMPLATES_DISABLED', '当前环境未开放Issue模板目录。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_ISSUE_TEMPLATES', '演示环境不模拟真实Issue模板。');
    metadataInput(r.query, []);
    if (r.body !== undefined || Number(r.headers['content-length'] || 0) > 0 || r.headers['transfer-encoding'] !== undefined) throw metadataInvalid();
    const c = await MetadataContext.open(adapter, metadataId((r.params as { id: string }).id), id => options.access(r, id), () => {}, false); return issueTemplates(c);
  });
}
