import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CI_TEMPLATES, type Repository } from '../shared/contracts';
import { CiService, validateDispatchInputs, validatePositiveInt, validateWorkflowCreateInput, validateWorkflowId } from './ci';
import type { DemoAdapter } from './demo';
import { PortalError, validRef, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';

export function ciRoutes(
  app: FastifyInstance,
  adapter: DemoAdapter | GiteaAdapter,
  options: {
    access(request: FastifyRequest, id: number): Promise<{ identity: Identity; repo: Repository }>;
    audit?: (event: string, repo: number, actor: string, sha: string, detail: string) => void;
  },
) {
  const service = new CiService(adapter);
  const root = '/api/portal/v1/repos/:id/ci';

  const idFor = (request: FastifyRequest) => validatePositiveInt((request.params as { id: string }).id, '项目编号');

  async function access(request: FastifyRequest, requireWrite = false) {
    const id = idFor(request);
    const result = await options.access(request, id);
    if (requireWrite && !result.repo.permissions.write) {
      throw new PortalError(403, 'CI_PERMISSION_DENIED', '此操作需要项目写入权限。');
    }
    if (requireWrite && result.repo.archived) {
      throw new PortalError(409, 'REPOSITORY_ARCHIVED', '项目已归档，无法修改或触发 CI。');
    }
    return { id, ...result };
  }

  app.get(`${root}/templates`, async request => {
    await access(request);
    return { items: CI_TEMPLATES };
  });

  app.get(`${root}/overview`, async request => {
    const { id, identity, repo } = await access(request);
    const query = request.query as Record<string, unknown>;
    if (Object.keys(query).some(key => !['page', 'branch', 'status'].includes(key))) {
      throw new PortalError(400, 'INVALID_CI_QUERY', 'CI 查询参数无效。');
    }
    const page = query.page === undefined ? 1 : validatePositiveInt(query.page, '页码');
    if (page > 500) throw new PortalError(400, 'INVALID_CI_QUERY', '页码超出上限。');
    const branch = typeof query.branch === 'string' && query.branch.trim() ? query.branch.trim() : undefined;
    const status = typeof query.status === 'string' && query.status.trim() ? query.status.trim() : undefined;
    const result = await service.overview(identity, repo, { page, branch, status });
    await options.access(request, id);
    return result;
  });

  app.get(`${root}/runs/:runId/jobs`, async request => {
    const { id, identity, repo } = await access(request);
    const runId = validatePositiveInt((request.params as { runId: string }).runId, '构建运行编号');
    const result = await service.runJobs(identity, repo, runId);
    await options.access(request, id);
    return result;
  });

  app.get(`${root}/runs/:runId/jobs/:jobId/log`, async request => {
    const { id, identity, repo } = await access(request);
    const params = request.params as { runId: string; jobId: string };
    const runId = validatePositiveInt(params.runId, '构建运行编号');
    const jobId = validatePositiveInt(params.jobId, '任务编号');
    const log = await service.jobLog(identity, repo, runId, jobId);
    await options.access(request, id);
    return log;
  });

  app.post(`${root}/workflows`, { bodyLimit: 32 * 1024 }, async (request, reply) => {
    const { id, identity, repo } = await access(request, true);
    const input = validateWorkflowCreateInput(request.body);
    const result = await service.createWorkflow(identity, repo, input);
    await options.access(request, id);
    options.audit?.('ci.workflow.created', repo.id, identity.user.login, result.commitSha, `${result.path}@${result.branch}`);
    return reply.code(201).send(result);
  });

  app.post(`${root}/workflows/:workflowId/dispatch`, async request => {
    const { id, identity, repo } = await access(request, true);
    const workflowId = validateWorkflowId((request.params as { workflowId: string }).workflowId);
    const body = request.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !['ref', 'inputs'].includes(k))) {
      throw new PortalError(400, 'INVALID_DISPATCH', '触发工作流参数无效。');
    }
    const ref = validRef(body.ref);
    const inputs = validateDispatchInputs(body.inputs);
    const result = await service.dispatch(identity, repo, workflowId, ref, inputs);
    await options.access(request, id);
    options.audit?.('ci.workflow.dispatched', repo.id, identity.user.login, '', `${workflowId}@${ref}`);
    return result;
  });

  app.post(`${root}/runs/:runId/rerun`, async request => {
    const { id, identity, repo } = await access(request, true);
    const runId = validatePositiveInt((request.params as { runId: string }).runId, '构建运行编号');
    const result = await service.rerun(identity, repo, runId);
    await options.access(request, id);
    options.audit?.('ci.run.rerun', repo.id, identity.user.login, result.commitSha, `run#${runId}`);
    return result;
  });

  app.post(`${root}/runs/:runId/cancel`, async request => {
    const { id, identity, repo } = await access(request, true);
    const runId = validatePositiveInt((request.params as { runId: string }).runId, '构建运行编号');
    const result = await service.cancel(identity, repo, runId);
    await options.access(request, id);
    options.audit?.('ci.run.cancelled', repo.id, identity.user.login, result.commitSha, `run#${runId}`);
    return result;
  });
}
