import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import { forkReviewId } from './fork-reviews';
import { GiteaAdapter } from './gitea';
import { writeFlag } from './management-auth';
import { fields, invalid, parseNativeReviewJSON, type ReviewOperation } from './native-review-thread-contract';
import { previewNativeReview, readNativeReview, submitNativeReview, type NativeReviewAudit, type ReviewRead } from './native-review-threads';

export function nativeReviewThreadRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; audit: NativeReviewAudit;
}) {
  const enabled = writeFlag(options.env, 'WEB_NATIVE_REVIEW_THREADS_ENABLED'), root = '/api/portal/v1/repos/:id/pulls/:number/review-threads';
  // Encapsulation keeps strict JSON parsing local to the new opt-in endpoints.
  app.register(async scope => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 8 * 1024 * 1024 }, (_request, body, done) => {
      try { done(null, parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(body as Buffer))); } catch { done(invalid()); }
    });
    const context = async (request: FastifyRequest) => {
      await options.requireUser(request);
      if (!enabled) throw new PortalError(503, 'NATIVE_REVIEWS_DISABLED', '当前环境未开放原生线程与建议门户。');
      if (options.env.MAINTENANCE_MODE === 'true' && request.method !== 'GET') throw new PortalError(503, 'MAINTENANCE_MODE', '维护期间不能预览或提交审核操作。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'NATIVE_REVIEW_UNSUPPORTED', '演示环境不模拟原生线程与建议。');
      const p = request.params as Record<string, string>;
      return { adapter, p, id: forkReviewId(p.id), number: forkReviewId(p.number), access: (id: number) => options.access(request, id) };
    };
    const reads: Array<[string, ReviewRead['kind']]> = [['/context', 'context'], ['/capabilities', 'capabilities'], ['', 'threads'], ['/:thread', 'thread'], ['/:thread/suggestions', 'suggestions'], ['/:thread/suggestions/:suggestion', 'suggestion'], ['/:thread/suggestion-intents/:intent', 'intent']];
    for (const [suffix, kind] of reads) scope.get(root + suffix, async request => {
      const c = await context(request), read: ReviewRead = { kind, ...(c.p.thread ? { thread: forkReviewId(c.p.thread) } : {}), ...(c.p.suggestion ? { suggestion: forkReviewId(c.p.suggestion) } : {}), ...(c.p.intent ? { intent: forkReviewId(c.p.intent) } : {}) };
      return readNativeReview(c.adapter, c.id, c.number, read, request.query, c.access);
    });
    const writes: Array<[string, ReviewOperation['kind']]> = [['', 'create'], ['/:thread', 'mutate'], ['/:thread/suggestions', 'suggest'], ['/:thread/suggestions/:suggestion/apply', 'apply'], ['/:thread/suggestion-intents/:intent/recover', 'recover']];
    for (const [suffix, kind] of writes) for (const preview of [true, false]) scope.post(root + suffix + (preview ? '/preview' : ''), { bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
      const c = await context(request); fields(request.query, []);
      const op: ReviewOperation = kind === 'create' ? { kind } : kind === 'apply' ? { kind, thread: forkReviewId(c.p.thread), suggestion: forkReviewId(c.p.suggestion) } : kind === 'recover' ? { kind, thread: forkReviewId(c.p.thread), intent: forkReviewId(c.p.intent) } : { kind, thread: forkReviewId(c.p.thread) };
      try {
        const result = preview ? await previewNativeReview(c.adapter, c.id, c.number, op, request.body, c.access) : await submitNativeReview(c.adapter, c.id, c.number, op, request.body, c.access, options.audit);
        return reply.code(!preview && ['create', 'suggest'].includes(kind) ? 201 : 200).send(result);
      } catch (e) {
        if (e instanceof PortalError && e.code === 'NATIVE_REVIEW_OUTCOME_UNKNOWN') return reply.code(503).send({ outcome: 'UNKNOWN', error: { code: e.code, message: e.message } });
        throw e;
      }
    });
  });
}
