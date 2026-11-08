import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { archiveFlag, archiveInvalid, readRepositoryArchive, setRepositoryArchive, type ArchiveAudit } from './repository-archive';

export function repositoryArchiveRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; audit: ArchiveAudit;
}) {
  const enabled = archiveFlag(options.env);
  for (const method of ['GET', 'POST'] as const) app.route({ method, url: '/api/portal/v1/repos/:id/archive', bodyLimit: 8192, handler: async request => {
    await options.requireUser(request);
    if (!enabled) throw new PortalError(503, 'REPOSITORY_ARCHIVE_DISABLED', '当前环境未开放项目归档和恢复。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_REPOSITORY_ARCHIVE', '演示环境不模拟真实项目归档和恢复。');
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || Object.keys(request.query as object).length) throw archiveInvalid();
    if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw archiveInvalid();
    const access = () => options.access(request, Number(id));
    return method === 'GET' ? readRepositoryArchive(Number(id), access) : setRepositoryArchive(adapter, Number(id), request.body, access, options.audit);
  } });
}
