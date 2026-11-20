import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { writeFlag } from './management-auth';
import { metadataId } from './issue-metadata';
import { editNativeIssueContent, invalidText, nativeTextJSON, readNativeIssueContent, type NativeTextAudit } from './native-issue-content';

export function nativeIssueContentRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv; requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>; audit: NativeTextAudit;
}) {
  const enabled = writeFlag(options.env, 'WEB_NATIVE_ISSUE_TEXT_ENABLED');
  app.register(async scope => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'buffer', bodyLimit: 128 * 1024 }, (_request, body, done) => {
      try { done(null, nativeTextJSON(body as Buffer)); } catch { done(invalidText()); }
    });
    for (const kind of ['issues', 'pulls'] as const) for (const method of ['GET', 'PATCH'] as const) scope.route({ method, url: `/api/portal/v1/repos/:id/${kind}/:number/native-content`, bodyLimit: 128 * 1024, handler: async (request, reply) => {
      await options.requireUser(request);
      if (!enabled) throw new PortalError(503, 'NATIVE_ISSUE_TEXT_DISABLED', '当前环境未开放原生版本内容编辑。');
      if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'NATIVE_ISSUE_TEXT_UNSUPPORTED', '演示环境不模拟原生内容CAS。');
      if (Object.keys(request.query as object).length || method === 'GET' && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw invalidText();
      const p = request.params as Record<string, string>, id = metadataId(p.id), number = metadataId(p.number), access = (id: number) => options.access(request, id);
      try { return method === 'GET' ? await readNativeIssueContent(adapter, id, kind, number, access) : await editNativeIssueContent(adapter, id, kind, number, request.body, access, options.audit); }
      catch (e) {
        if (e instanceof PortalError && e.code === 'NATIVE_ISSUE_TEXT_OUTCOME_UNKNOWN') return reply.code(503).send({ outcome: 'UNKNOWN', error: { code: e.code, message: e.message } });
        throw e;
      }
    } });
  });
}
