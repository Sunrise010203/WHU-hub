import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { forkSyncPreview, forkSyncPreviewEnabled, forkSyncPreviewId, validateForkSyncPreview } from './fork-sync-preview';

export function forkSyncPreviewRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
}) {
  const enabled = forkSyncPreviewEnabled(options.env);
  app.get('/api/portal/v1/repos/:id/forks/:forkId/sync-preview', async request => {
    const params = request.params as Record<string, string>, id = forkSyncPreviewId(params.id), forkId = forkSyncPreviewId(params.forkId), input = validateForkSyncPreview(request.query);
    await options.requireUser(request);
    if (!enabled) throw new PortalError(503, 'FORK_SYNC_PREVIEW_DISABLED', '当前环境未开放 Fork 同步关系预览。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_FORK_SYNC_PREVIEW', '演示环境不模拟真实 Fork 父图。');
    return forkSyncPreview(adapter, id, forkId, input, repoId => options.access(request, repoId));
  });
}
