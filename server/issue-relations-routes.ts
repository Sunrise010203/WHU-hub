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
import { relationHash, openRelationSession } from './issue-relations';
import { IssueRelations, invalidRelationInput, type RelationAudit } from './issue-relations-execution';
import { IssueRelationStore } from './issue-relations-store';

export function issueRelationsRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; staticRoots: string[]; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; audit: RelationAudit;
}) {
  const enabled = writeFlag(options.env, 'WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED'), file = options.env.SECURITY_DB_PATH;
  if (enabled && (!file || file === ':memory:' && options.env.NODE_ENV !== 'test')) throw Error('Reliable structured relations require explicit persistent SECURITY_DB_PATH');
  const protectStorage = () => { if (file && file !== ':memory:') {
    if (enabled && !isAbsolute(file)) throw Error('Reliable structured relations require absolute SECURITY_DB_PATH');
    for (const dir of ['public', 'dist', ...options.staticRoots]) { const rel = relative(resolve(dir), resolve(file)); if (!rel || !rel.startsWith('..') && !isAbsolute(rel)) throw Error('Structured relation operation records must not be publicly served'); }
  } };
  if (enabled) protectStorage();
  let store = file && (enabled || file !== ':memory:' && existsSync(file)) ? new IssueRelationStore(file, enabled) : undefined;
  if (store && !store.available) { store.close(); store = undefined; }
  if (store && !enabled) { try { protectStorage(); } catch (e) { store.close(); throw e; } }
  app.addHook('onClose', async () => store?.close());
  app.register(async scope => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 16384 }, (_request, body, done) => {
      try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(invalidRelationInput()); }
    });
    const prepare = async (request: FastifyRequest, recovery = false) => {
      await options.requireUser(request);
      if (!enabled && !recovery) throw new PortalError(503, 'ISSUE_RELATIONS_DISABLED', '当前环境未开放可靠结构化关系入口。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'ISSUE_RELATIONS_UNSUPPORTED', '演示环境不模拟原生可靠结构化关系写。');
      const id = metadataId((request.params as Record<string, string>).id), access = (repo: number) => options.access(request, repo);
      return { id, access, adapter };
    };
    const noBody = (request: FastifyRequest) => { if (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined) throw invalidRelationInput(); };
    for (const kind of ['issues', 'pulls'] as const) scope.get(`/api/portal/v1/repos/:id/${kind}/:number/relations/reliable`, async request => {
      const c = await prepare(request); noBody(request);
      const q = request.query as Record<string, unknown>; if (Object.keys(q).length !== 1 || !Object.hasOwn(q, 'targetId')) throw invalidRelationInput();
      const number = metadataId((request.params as Record<string, string>).number), targetId = metadataId(q.targetId), edit = { kind: kind === 'issues' ? 'issue' as const : 'pull' as const, number, targetId, type: 'related' as const, operation: 'add' as const };
      const s = await openRelationSession(c.adapter, c.id, c.access), observed = await s.observe([edit]);
      return { context: observed.contexts[0], revision: relationHash([observed.binding, edit, observed.contexts]), complete: true, nonAtomic: true };
    });
    scope.get('/api/portal/v1/repos/:id/issue-relations/operations/:operationId', async request => {
      const c = await prepare(request, true); noBody(request); if (Object.keys(request.query as object).length) throw invalidRelationInput();
      if (!store) throw new PortalError(404, 'NOT_FOUND', '操作不存在或当前不可读取。');
      return new IssueRelations(c.adapter, store, c.id, c.access, options.audit).operation((request.params as Record<string, string>).operationId);
    });
    for (const action of ['preview', 'apply'] as const) scope.post(`/api/portal/v1/repos/:id/issue-relations/${action}`, async (request, reply) => {
      const c = await prepare(request); if (Object.keys(request.query as object).length) throw invalidRelationInput();
      const service = new IssueRelations(c.adapter, store!, c.id, c.access, options.audit);
      try { return action === 'preview' ? await service.preview(request.body) : await service.apply(request.body); }
      catch (e) {
        if (e instanceof PortalError && e.code === 'ISSUE_RELATIONS_OUTCOME_UNKNOWN') return reply.code(503).send({ outcome: 'UNKNOWN', operationId: (request.body as Record<string, unknown>).operationId, error: { code: e.code, message: e.message } });
        throw e;
      }
    });
  });
}
