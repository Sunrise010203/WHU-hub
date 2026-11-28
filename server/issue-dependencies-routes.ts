import { existsSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { writeFlag } from './management-auth';
import { metadataId } from './issue-metadata';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import { dependencyHash, openDependencySession } from './issue-dependencies';
import { IssueDependencies, invalidDependencyInput, type DependencyAudit } from './issue-dependencies-execution';
import { IssueDependencyStore } from './issue-dependencies-store';

export function issueDependenciesRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; staticRoots: string[]; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; audit: DependencyAudit;
}) {
  const enabled = writeFlag(options.env, 'WEB_ISSUE_DEPENDENCIES_ENABLED'), file = options.env.SECURITY_DB_PATH;
  if (enabled && (!file || file === ':memory:' && options.env.NODE_ENV !== 'test')) throw Error('Reliable dependencies require explicit persistent SECURITY_DB_PATH');
  const protectStorage = () => { if (file && file !== ':memory:') {
    if (enabled && !isAbsolute(file)) throw Error('Reliable dependencies require absolute SECURITY_DB_PATH');
    for (const dir of ['public', 'dist', ...options.staticRoots]) { const rel = relative(resolve(dir), resolve(file)); if (!rel || !rel.startsWith('..') && !isAbsolute(rel)) throw Error('Dependency operation records must not be publicly served'); }
  } };
  if (enabled) protectStorage();
  let store = file && (enabled || file !== ':memory:' && existsSync(file)) ? new IssueDependencyStore(file, enabled) : undefined;
  if (store && !store.available) { store.close(); store = undefined; }
  if (store && !enabled) { try { protectStorage(); } catch (e) { store.close(); throw e; } }
  app.addHook('onClose', async () => store?.close());
  app.register(async scope => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 16384 }, (_request, body, done) => {
      try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(invalidDependencyInput()); }
    });
    const prepare = async (request: FastifyRequest, recovery = false) => {
      await options.requireUser(request);
      if (!enabled && !recovery) throw new PortalError(503, 'ISSUE_DEPENDENCIES_DISABLED', '当前环境未开放可靠依赖入口。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'ISSUE_DEPENDENCIES_UNSUPPORTED', '演示环境不模拟原生可靠依赖写。');
      const id = metadataId((request.params as Record<string, string>).id), access = (repo: number) => options.access(request, repo);
      return { id, access, adapter };
    };
    const noBody = (request: FastifyRequest) => { if (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined) throw invalidDependencyInput(); };
    for (const kind of ['issues', 'pulls'] as const) scope.get(`/api/portal/v1/repos/:id/${kind}/:number/dependencies/reliable`, async request => {
      const c = await prepare(request); noBody(request);
      const q = request.query as Record<string, unknown>; if (Object.keys(q).length !== 1 || !Object.hasOwn(q, 'dependencyId')) throw invalidDependencyInput();
      const number = metadataId((request.params as Record<string, string>).number), dependencyId = metadataId(q.dependencyId), edit = { kind: kind === 'issues' ? 'issue' as const : 'pull' as const, number, dependencyId, operation: 'add' as const };
      const s = await openDependencySession(c.adapter, c.id, c.access), observed = await s.observe([edit]);
      return { context: observed.contexts[0], revision: dependencyHash([observed.binding, edit, observed.contexts]), complete: true, nonAtomic: true };
    });
    scope.get('/api/portal/v1/repos/:id/issue-dependencies/operations/:operationId', async request => {
      const c = await prepare(request, true); noBody(request); if (Object.keys(request.query as object).length) throw invalidDependencyInput();
      if (!store) throw new PortalError(404, 'NOT_FOUND', '操作不存在或当前不可读取。');
      return new IssueDependencies(c.adapter, store, c.id, c.access, options.audit).operation((request.params as Record<string, string>).operationId);
    });
    for (const action of ['preview', 'apply'] as const) scope.post(`/api/portal/v1/repos/:id/issue-dependencies/${action}`, async (request, reply) => {
      const c = await prepare(request); if (Object.keys(request.query as object).length) throw invalidDependencyInput();
      const service = new IssueDependencies(c.adapter, store!, c.id, c.access, options.audit);
      try { return action === 'preview' ? await service.preview(request.body) : await service.apply(request.body); }
      catch (e) {
        if (e instanceof PortalError && e.code === 'ISSUE_DEPENDENCIES_OUTCOME_UNKNOWN') return reply.code(503).send({ outcome: 'UNKNOWN', operationId: (request.body as Record<string, unknown>).operationId, error: { code: e.code, message: e.message } });
        throw e;
      }
    });
  });
}
