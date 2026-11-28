import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { writeFlag } from './management-auth';
import { fields, invalid, positive } from './native-pr-draft-contract';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import { previewNativeDraft, readNativeDraft, readNativeDraftCreation, submitNativeDraft, type DraftOperation, type NativeDraftAudit } from './native-pr-drafts';

export function nativePrDraftRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; audit: NativeDraftAudit;
}) {
  const enabled = writeFlag(options.env, 'WEB_NATIVE_PR_DRAFTS_ENABLED'), root = '/api/portal/v1/repos/:id', transition = root + '/pulls/:number/draft-state', creation = root + '/pull-drafts';
  const idOf = (v: string) => { if (!/^[1-9]\d*$/.test(v) || !positive(Number(v))) throw invalid(); return Number(v); };
  app.register(async scope => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 256 * 1024 }, (_request, body, done) => {
      try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(invalid()); }
    });
    const context = async (request: FastifyRequest) => {
      await options.requireUser(request);
      if (!enabled) throw new PortalError(503, 'NATIVE_PR_DRAFTS_DISABLED', '当前环境未开放原生PR草稿门户。');
      if (options.env.MAINTENANCE_MODE === 'true' && request.method !== 'GET') throw new PortalError(503, 'MAINTENANCE_MODE', '维护期间不能预览或提交草稿操作。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'NATIVE_PR_DRAFT_UNSUPPORTED', '演示环境不模拟原生草稿。');
      const p = request.params as Record<string, string>;
      return { adapter, id: idOf(p.id), number: p.number ? idOf(p.number) : undefined, access: (id: number) => options.access(request, id) };
    };
    scope.get(transition, async request => { const c = await context(request); fields(request.query, []); return readNativeDraft(c.adapter, c.id, c.number!, c.access); });
    scope.get(creation + '/context', async request => { const c = await context(request); return readNativeDraftCreation(c.adapter, c.id, request.query, c.access); });
    for (const [path, kind] of [[transition, 'transition'], [creation, 'create']] as const) for (const preview of [true, false]) scope.post(path + (preview ? '/preview' : ''), { bodyLimit: 256 * 1024 }, async (request, reply) => {
      const c = await context(request); fields(request.query, []);
      const op: DraftOperation = kind === 'create' ? { kind } : { kind, number: c.number! };
      try {
        const result = preview ? await previewNativeDraft(c.adapter, c.id, op, request.body, c.access) : await submitNativeDraft(c.adapter, c.id, op, request.body, c.access, options.audit);
        return reply.code(!preview && kind === 'create' ? 201 : 200).send(result);
      } catch (e) {
        if (e instanceof PortalError && e.code === 'NATIVE_PR_DRAFT_OUTCOME_UNKNOWN') return reply.code(503).send({ outcome: 'UNKNOWN', error: { code: e.code, message: e.message } });
        throw e;
      }
    });
  });
}
