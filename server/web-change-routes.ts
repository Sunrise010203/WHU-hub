import type { FastifyInstance, FastifyRequest } from 'fastify';
import { documentReviewRoutes } from './document-review-routes';
import type { Collaboration } from './collaboration';
import { GiteaAdapter } from './gitea';
import type { DemoAdapter } from './demo';
import { PortalError, type Identity } from './domain';
import type { Repository } from '../shared/contracts';
import { publishWebChanges, publishBinaryChanges, reconcileWebChanges, validateDefaultBranchChange, validateInitialBranchChange, webWriteEnabled, type WebChangeAudit } from './web-changes';
import { appendGitChanges, gitAppendConfig, initializeWebRepository } from './git-append';
import { writeFlag } from './management-auth';
import { BINARY_CHANGE_BODY_LIMIT } from '../shared/version-lifecycle';
import { WEB_ZIP_BYTES } from '../shared/web-edit';
import { readWebZip } from './web-zip';

export function webChangeRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: {
  env: NodeJS.ProcessEnv;
  requireUser(request: FastifyRequest): Promise<Identity>;
  access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
  audit: WebChangeAudit;
  publicationLocked?: (id: number) => boolean;
  collaboration?: Collaboration;
}) {
  const enabled = webWriteEnabled(options.env);
  const binaryEnabled = writeFlag(options.env, 'WEB_BINARY_WRITE_ENABLED');
  if (binaryEnabled && !enabled) throw Error('WEB_BINARY_WRITE_ENABLED requires WEB_WRITE_ENABLED=true');
  const largeBodyEnabled = binaryEnabled && adapter instanceof GiteaAdapter;
  const requireWrite = async (request: FastifyRequest) => {
    await options.requireUser(request);
    if (!enabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未启用真实网页写入。');
  };
  const repoId = (request: FastifyRequest) => {
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new PortalError(400, 'INVALID_CHANGE', '项目编号无效。');
    return Number(id);
  };
  const writeAccess = async (request: FastifyRequest, id: number) => {
    const current = await options.access(request, id);
    if (current.repo.id !== id) throw new PortalError(404, 'NOT_FOUND', '项目不存在，或你没有访问权限。');
    if (options.publicationLocked?.(id)) throw new PortalError(409, 'PUBLICATION_LOCKED', '此仓库受发布审核保护，请在私有候选仓库提交更新。');
    return current;
  };
  const documentGit = binaryEnabled ? gitAppendConfig(options.env) : undefined;
  if (enabled && documentGit && adapter instanceof GiteaAdapter && options.collaboration) {
    documentReviewRoutes(app, adapter, options.collaboration, {
      config: documentGit, requireUser: options.requireUser, repoId, writeAccess, audit: options.audit,
    });
  }
  for (const target of ['default-branch', 'branch', 'initial'] as const) {
    app.post('/api/portal/v1/repos/:id/changes/' + target, { bodyLimit: 1024 * 1024 }, async (request, reply) => {
      await requireWrite(request);
      if (!(adapter instanceof GiteaAdapter) || Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_CHANGE', '提交参数无效。');
      const id = repoId(request), access = () => writeAccess(request, id);
      const config = gitAppendConfig(options.env) ?? { executable: 'git' };
      if (target === 'initial') {
        const result = await initializeWebRepository(adapter, validateInitialBranchChange(request.body), access, config, options.audit);
        return reply.code(201).send(result);
      }
      const input = validateDefaultBranchChange(request.body);
      const result = await appendGitChanges(adapter, { ...input, branch: input.baseBranch, expectedSha: input.baseSha, direct: true,
        ...(target === 'branch' && { existingBranch: true }) }, access, async () => {}, config, options.audit);
      return reply.code(201).send(result);
    });
  }
  app.register(async scope => {
    scope.addContentTypeParser('application/zip', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    scope.post('/api/portal/v1/repos/:id/zip-preview', {
      bodyLimit: WEB_ZIP_BYTES,
      onRequest: async request => {
        await requireWrite(request);
        const { repo } = await writeAccess(request, repoId(request));
        if (!repo.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要项目写入权限。');
        if (repo.archived) throw new PortalError(422, 'REPOSITORY_READ_ONLY', '归档项目不能进行网页写入。');
      },
    }, async request => {
      if (!Buffer.isBuffer(request.body) || Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_WEB_ZIP', '请选择 ZIP 压缩包。');
      return readWebZip(request.body);
    });
  });
  app.post('/api/portal/v1/repos/:id/changes/reconcile', { bodyLimit: 128 * 1024 }, async request => {
    await options.requireUser(request);
    if (!enabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未启用网页提交核对。');
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_CHANGE', '核对参数无效。');
    return reconcileWebChanges(adapter, request.body, async () => {
      const current = await options.access(request, Number(id));
      if (current.repo.id !== Number(id)) throw new PortalError(404, 'NOT_FOUND', '项目不存在，或你没有访问权限。');
      return current;
    });
  });
  for (const binary of [false, true]) app.post('/api/portal/v1/repos/:id/' + (binary ? 'binary-changes' : 'changes'), {
    bodyLimit: binary && largeBodyEnabled ? BINARY_CHANGE_BODY_LIMIT : 1024 * 1024,
    ...(binary && largeBodyEnabled ? { onRequest: async (request: FastifyRequest) => { await options.requireUser(request); } } : {}),
  }, async (request, reply) => {
    if (!binary || !largeBodyEnabled) await options.requireUser(request);
    if (!enabled || binary && !binaryEnabled || !(adapter instanceof GiteaAdapter)) throw new PortalError(503, 'WEB_WRITE_DISABLED', '当前环境未启用真实网页写入。');
    const { id } = request.params as { id: string };
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new PortalError(400, 'INVALID_CHANGE', '项目编号无效。');
    if (binary && Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_CHANGE', '二进制提交不接受查询参数。');
    const result = await (binary ? publishBinaryChanges : publishWebChanges)(adapter, request.body, () => writeAccess(request, Number(id)), options.audit);
    return reply.code(201).send(result);
  });
}
