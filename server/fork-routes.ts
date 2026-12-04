import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import { createFork, createForkPull, forkStatus, forkId, forkWriteEnabled, type ForkAudit } from './forks';
import { forkSyncWriteConfig, readForkSyncPlan, writeForkSync } from './fork-sync-write';
import { forkConflictConfig, readForkConflict, planForkConflict, writeForkConflict } from './fork-conflict-resolution';

export function forkRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  withPublishedFork?<T>(id: number, action: (commit?: string) => Promise<T>): Promise<T>;
  audit: ForkAudit;
}) {
  const enabled = forkWriteEnabled(options.env), sync = forkSyncWriteConfig(options.env), conflict = forkConflictConfig(options.env), root = '/api/portal/v1/repos/:id';
  const params = (request: FastifyRequest, key: string) => {
    const value = (request.params as Record<string, string>)[key]; if (!/^[1-9]\d*$/.test(value)) throw new PortalError(400, 'INVALID_FORK_REQUEST', '仓库编号无效。'); return forkId(Number(value));
  };
  const query = (request: FastifyRequest) => { if (Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_FORK_REQUEST', '不支持额外查询参数。'); };
  const writes = () => { if (!enabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'FORK_WRITE_DISABLED', '当前环境未开放 Fork 与跨 Fork PR 写入。'); };
  const syncAdapter = () => {
    if (!sync.enabled) throw new PortalError(503, 'FORK_SYNC_WRITE_DISABLED', '当前环境未开放Fork同步写入。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_FORK_SYNC_WRITE', '演示环境不模拟真实Fork同步。');
    return adapter;
  };
  const conflictAdapter = () => {
    if (!conflict.enabled) throw new PortalError(503, 'FORK_CONFLICT_RESOLUTION_DISABLED', '当前环境未开放Fork冲突解决写入。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_FORK_CONFLICT', '演示环境不模拟真实Fork冲突解决。');
    return adapter;
  };
  app.get(root + '/forks/:forkId/conflicts', async request => {
    await options.requireUser(request); const native = conflictAdapter();
    if (request.headers['content-length'] && request.headers['content-length'] !== '0' || request.headers['transfer-encoding']) throw new PortalError(400, 'INVALID_FORK_CONFLICT_REQUEST', '读取冲突不接受请求正文。');
    return readForkConflict(native, params(request, 'id'), params(request, 'forkId'), request.query, id => options.access(request, id), conflict);
  });
  app.post(root + '/forks/:forkId/conflict-plan', { bodyLimit: 512 * 1024 }, async request => {
    await options.requireUser(request); const native = conflictAdapter(); query(request);
    return planForkConflict(native, params(request, 'id'), params(request, 'forkId'), request.body, id => options.access(request, id), conflict);
  });
  app.post(root + '/forks/:forkId/conflict-resolution', { bodyLimit: 512 * 1024 }, async request => {
    await options.requireUser(request); const native = conflictAdapter(); query(request);
    return writeForkConflict(native, params(request, 'id'), params(request, 'forkId'), request.body, id => options.access(request, id), conflict, options.audit);
  });
  app.get(root + '/forks/:forkId/sync-plan', async request => {
    await options.requireUser(request); const native = syncAdapter();
    if (request.headers['content-length'] && request.headers['content-length'] !== '0' || request.headers['transfer-encoding']) throw new PortalError(400, 'INVALID_FORK_SYNC_WRITE', '读取同步计划不接受请求正文。');
    return readForkSyncPlan(native, params(request, 'id'), params(request, 'forkId'), request.query, id => options.access(request, id), sync);
  });
  app.post(root + '/forks/:forkId/sync', { bodyLimit: 16 * 1024 }, async request => {
    await options.requireUser(request); const native = syncAdapter(); query(request);
    return writeForkSync(native, params(request, 'id'), params(request, 'forkId'), request.body, id => options.access(request, id), sync, options.audit);
  });
  app.post(root + '/forks', { bodyLimit: 16 * 1024 }, async (request, reply) => {
    await options.requireUser(request); writes(); query(request);
    const id = params(request, 'id');
    await options.access(request, id);
    const create = (commit?: string) => createFork(adapter as GiteaAdapter, id, request.body, repoId => options.access(request, repoId), options.audit, commit);
    return reply.code(202).send(await (options.withPublishedFork ? options.withPublishedFork(id, create) : create()));
  });
  app.get(root + '/forks/:forkId', async request => {
    await options.requireUser(request); query(request);
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_FORK', '演示环境不模拟真实 Fork 状态。');
    const id = params(request, 'id'), fork = params(request, 'forkId');
    await options.access(request, id);
    const read = (commit?: string) => forkStatus(adapter, id, fork, repoId => options.access(request, repoId), commit);
    return options.withPublishedFork ? options.withPublishedFork(id, read) : read();
  });
  app.post(root + '/fork-pulls', { bodyLimit: 48 * 1024 }, async (request, reply) => {
    await options.requireUser(request); writes(); query(request);
    return reply.code(201).send(await createForkPull(adapter as GiteaAdapter, params(request, 'id'), request.body, id => options.access(request, id), options.audit));
  });
}
