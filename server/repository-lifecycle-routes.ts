import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { lifecycleConfig, lifecycleInvalid, operationId, RepositoryLifecycle } from './repository-lifecycle';
import { RepositoryLifecycleStore } from './repository-lifecycle-store';

export function repositoryLifecycleRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; current(request: FastifyRequest): Promise<Identity>;
  audit(event: string, repo: number, actor: number, detail: string): void;
}) {
  const config = lifecycleConfig(options.env);
  // Enabled mutations always require an explicit store. Legacy disabled deployments need no new writable directory.
  const file = options.env.REPOSITORY_LIFECYCLE_DB_PATH || ':memory:';
  if (config.enabled && !options.env.REPOSITORY_LIFECYCLE_DB_PATH) throw new Error('Lifecycle requires an explicit persistent REPOSITORY_LIFECYCLE_DB_PATH');
  if (file === ':memory:') {
    if (options.env.NODE_ENV !== 'test' && (config.enabled || options.env.REPOSITORY_LIFECYCLE_DB_PATH)) throw new Error('Explicit in-memory lifecycle storage is only allowed in tests');
  } else {
    if (!isAbsolute(file)) throw new Error('REPOSITORY_LIFECYCLE_DB_PATH must be absolute');
    for (const dir of ['public', 'dist']) { const rel = relative(resolve(dir), resolve(file)); if (!rel || !rel.startsWith('..') && !isAbsolute(rel)) throw new Error('Lifecycle database must not be publicly served'); }
    mkdirSync(dirname(file), { recursive: true });
  }
  const store = new RepositoryLifecycleStore(file);
  // Blocking remains active when mutation flags are disabled, so switching features off does not restore deleted projects.
  if (adapter instanceof GiteaAdapter) adapter.setRepositoryUnavailable(id => store.blocked(id));
  app.addHook('onClose', async () => store.close());
  const service = adapter instanceof GiteaAdapter ? new RepositoryLifecycle(adapter, store, config, options.audit) : undefined;
  const id = (request: FastifyRequest) => {
    const raw = (request.params as { id: string }).id;
    if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw lifecycleInvalid(); return Number(raw);
  };
  const route = (method: 'GET' | 'POST', url: string, handler: (request: FastifyRequest, service: RepositoryLifecycle, current: () => Promise<Identity>) => Promise<unknown>, paginated = false) => app.route({ method, url: '/api/portal/v1/' + url, bodyLimit: 8192, handler: async request => {
    const initial = await options.current(request), actor = { id: initial.user.id, login: initial.user.login };
    if (!config.enabled) throw new PortalError(503, 'REPOSITORY_LIFECYCLE_DISABLED', '当前环境未开放项目生命周期管理。');
    if (!service) throw new PortalError(422, 'UNSUPPORTED_REPOSITORY_LIFECYCLE', '演示模式不模拟真实导入、转移、删除或恢复。');
    const q = request.query as Record<string, unknown>;
    if (Object.keys(q).some(key => !paginated || key !== 'page') || paginated && q.page !== undefined && (typeof q.page !== 'string' || !/^[1-9]\d{0,4}$/.test(q.page))) throw lifecycleInvalid();
    if (method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw lifecycleInvalid();
    const result = await handler(request, service, () => options.current(request));
    try {
      const final = await options.current(request);
      if (final.user.id !== actor.id || final.user.login !== actor.login) throw new PortalError(409, 'REPOSITORY_LIFECYCLE_CHANGED', '当前登录身份已变化，请重新核对。');
    } catch (error) {
      // The handler already returned an operation: a command may have completed.
      // Never disguise this final identity failure as a pre-dispatch rejection.
      if (method === 'POST') throw new PortalError(503, 'REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN', '项目操作可能已经生效，请恢复原身份后按原操作编号核对，不要重复提交。');
      throw error;
    }
    return result;
  } });
  route('POST', 'repos/import', (r, s, c) => s.import(r.body, c));
  route('GET', 'repos/:id/lifecycle', (r, s, c) => s.getState(id(r), c));
  route('POST', 'repos/:id/template', (r, s, c) => s.setTemplate(id(r), r.body, c));
  route('POST', 'repos/:id/generate', (r, s, c) => s.generate(id(r), r.body, c));
  route('POST', 'repos/:id/transfer', (r, s, c) => s.transfer(id(r), r.body, c));
  route('POST', 'repos/:id/transfer-organization', (r, s, c) => s.transferOrganization(id(r), r.body, c));
  for (const decision of ['accept', 'reject'] as const) route('POST', `repos/:id/transfer/${decision}`, (r, s, c) => s.decide(id(r), decision, r.body, c));
  route('POST', 'repos/:id/recycle', (r, s, c) => s.recycle(id(r), r.body, c));
  route('GET', 'repository-recycle-bin', (r, s, c) => s.bin(c, Number((r.query as { page?: string }).page || 1)), true);
  for (const kind of ['restore', 'purge'] as const) route('POST', `repository-recycle-bin/:id/${kind}`, (r, s, c) => s.recover(id(r), kind, r.body, c));
  route('GET', 'repository-operations/:operation', (r, s, c) => s.operation(operationId((r.params as { operation: string }).operation), c));
  route('POST', 'repository-operations/:operation/reconcile', async (r, s, c) => {
    if (!r.body || typeof r.body !== 'object' || Object.keys(r.body).length !== 1 || (r.body as { confirm?: unknown }).confirm !== true) throw lifecycleInvalid();
    return s.reconcile(operationId((r.params as { operation: string }).operation), c);
  });
}
