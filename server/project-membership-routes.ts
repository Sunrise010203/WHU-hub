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
import { ProjectMembership, type MembershipAudit } from './project-membership-execution';
import { ProjectMembershipStore } from './project-membership-store';
import { invalidMembershipInput } from './project-membership-plan';
import { membershipHash, openMembershipSession } from './project-membership-reliable';
export function projectMembershipRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; staticRoots: string[]; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; audit: MembershipAudit;
}) {
  const enabled = writeFlag(options.env, 'WEB_PROJECTS_NATIVE_MEMBERSHIP_ENABLED'), file = options.env.SECURITY_DB_PATH;
  if (enabled && (!file || file === ':memory:' && options.env.NODE_ENV !== 'test')) throw Error('Native project membership requires explicit persistent SECURITY_DB_PATH');
  const protectStorage = () => { if (file && file !== ':memory:') {
    if (enabled && !isAbsolute(file)) throw Error('Native project membership requires absolute SECURITY_DB_PATH');
    for (const dir of ['public', 'dist', ...options.staticRoots]) { const rel = relative(resolve(dir), resolve(file)); if (!rel || !rel.startsWith('..') && !isAbsolute(rel)) throw Error('Project membership operation records must not be publicly served'); }
  } };
  if (enabled) protectStorage();
  let store = file && (enabled || file !== ':memory:' && existsSync(file)) ? new ProjectMembershipStore(file, enabled) : undefined;
  if (store && !store.available) { store.close(); store = undefined; }
  if (store && !enabled) { try { protectStorage(); } catch (e) { store.close(); throw e; } }
  app.addHook('onClose', async () => store?.close());
  app.register(async scope => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 64 * 1024 }, (_request, body, done) => {
      try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(invalidMembershipInput()); }
    });
    const prepare = async (request: FastifyRequest, recovery = false) => {
      await options.requireUser(request);
      if (!enabled && !recovery) throw new PortalError(503, 'PROJECT_MEMBERSHIP_DISABLED', '当前环境未开放可靠原生项目成员入口。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'PROJECT_MEMBERSHIP_UNSUPPORTED', '演示环境不模拟可靠原生项目成员写。');
      const params = request.params as Record<string, string>, id = metadataId(params.id), projectId = metadataId(params.projectId), access = (repo: number) => options.access(request, repo);
      return { id, projectId, access, adapter };
    };
    const noBody = (request: FastifyRequest) => { if (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined) throw invalidMembershipInput(); };
    const root = '/api/portal/v1/repos/:id/projects/:projectId/membership';
    scope.get(root + '/reliable', async request => {
      const c = await prepare(request); noBody(request); const q = request.query as Record<string, unknown>;
      if (Object.keys(q).length !== 1 || !Object.hasOwn(q, 'targetId') || typeof q.targetId !== 'string' || !/^(0|[1-9][0-9]*)$/.test(q.targetId) || !Number.isSafeInteger(Number(q.targetId))) throw invalidMembershipInput();
      const s = await openMembershipSession(c.adapter, c.id, c.projectId, c.access), read = await s.observe([Number(q.targetId)]);
      return { context: read.contexts[0], revision: membershipHash([read.binding, read.contexts]), complete: true, nonAtomic: true };
    });
    scope.get(root + '/operations/:operationId', async request => {
      const c = await prepare(request, true); noBody(request); if (Object.keys(request.query as object).length) throw invalidMembershipInput();
      if (!store) throw new PortalError(404, 'NOT_FOUND', '操作不存在或当前不可读取。');
      return new ProjectMembership(c.adapter, store, c.id, c.projectId, c.access, options.audit).operation((request.params as Record<string, string>).operationId);
    });
    for (const action of ['preview', 'apply'] as const) scope.post(root + '/' + action, async (request, reply) => {
      const c = await prepare(request); if (Object.keys(request.query as object).length) throw invalidMembershipInput();
      const service = new ProjectMembership(c.adapter, store!, c.id, c.projectId, c.access, options.audit);
      try { return action === 'preview' ? await service.preview(request.body) : await service.apply(request.body); }
      catch (e) {
        if (e instanceof PortalError && e.code === 'PROJECT_MEMBERSHIP_OUTCOME_UNKNOWN') return reply.code(503).send({ outcome: 'UNKNOWN', operationId: (request.body as Record<string, unknown>).operationId, error: { code: e.code, message: e.message } });
        throw e;
      }
    });
  });
}
