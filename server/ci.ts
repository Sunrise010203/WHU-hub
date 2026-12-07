import { parse as parseYaml } from 'yaml';
import {
  CI_TEMPLATES,
  type BuildLog,
  type CiJob,
  type CiJobStep,
  type CiOverview,
  type CiRun,
  type CiRunConclusion,
  type CiRunJobs,
  type CiRunStatus,
  type CiTemplateId,
  type CiWorkflow,
  type CiWorkflowCreateRequest,
  type CiWorkflowCreateResult,
  type Repository,
} from '../shared/contracts';
import { redact } from './ai-collaboration';
import { readBuildLog } from './build-log';
import type { DemoAdapter } from './demo';
import { PortalError, validCommit, validRef, type Identity } from './domain';
import { GiteaAdapter } from './gitea';

const VALID_WORKFLOW_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;
const VALID_FILENAME = /^[a-z0-9][a-z0-9._-]{0,60}\.ya?ml$/i;
const VALID_STATUS_FILTERS = new Set(['queued', 'waiting', 'in_progress', 'completed', 'success', 'failure', 'cancelled', 'skipped']);
const MAX_WORKFLOW_BYTES = 16 * 1024;

function safeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !redact(value).redactions
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

function cleanText(value: unknown, fallback = '', max = 200): string {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  return redact(value.trim()).text.slice(0, max);
}

function normalizeStatusAndConclusion(rawStatus: unknown, rawConclusion: unknown): { status: CiRunStatus; conclusion: CiRunConclusion } {
  const s = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : '';
  const c = typeof rawConclusion === 'string' ? rawConclusion.trim().toLowerCase() : '';
  const conclusionSet = new Set<string>(['success', 'failure', 'cancelled', 'skipped', 'timed_out', 'action_required']);
  const conclusion: CiRunConclusion = conclusionSet.has(c)
    ? (c as CiRunConclusion)
    : conclusionSet.has(s)
      ? (s as CiRunConclusion)
      : '';
  let status: CiRunStatus = 'unknown';
  if (s === 'completed' || conclusion !== '') status = 'completed';
  else if (s === 'in_progress' || s === 'running') status = 'in_progress';
  else if (s === 'waiting' || s === 'blocked') status = 'waiting';
  else if (s === 'queued' || s === 'pending') status = 'queued';
  return { status, conclusion };
}

function normalizeBranch(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/^refs\/heads\//, '').trim();
}

function normalizeWorkflow(raw: Record<string, unknown>): CiWorkflow | null {
  const path = typeof raw.path === 'string' ? raw.path : '';
  const rawId = raw.id !== undefined && raw.id !== null ? String(raw.id) : path.split('/').pop() || '';
  if (!rawId) return null;
  const htmlUrl = safeUrl(raw.html_url ?? raw.url);
  return {
    id: rawId,
    name: cleanText(raw.name, path.split('/').pop() || rawId, 160),
    path: cleanText(path, rawId, 240),
    state: cleanText(raw.state, 'active', 40),
    ...(htmlUrl ? { htmlUrl } : {}),
  };
}

function normalizeRun(raw: Record<string, unknown>): CiRun | null {
  const id = Number(raw.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const runNumberRaw = Number(raw.run_number ?? raw.index_in_repo ?? id);
  const runNumber = Number.isSafeInteger(runNumberRaw) && runNumberRaw > 0 ? runNumberRaw : id;
  const { status, conclusion } = normalizeStatusAndConclusion(raw.status, raw.conclusion);
  const actorObj = raw.actor ?? raw.trigger_user;
  const actor = actorObj && typeof actorObj === 'object' ? cleanText((actorObj as { login?: unknown }).login, '', 80) : '';
  const workflowName = cleanText(raw.workflow_name ?? raw.name, cleanText(raw.workflow_id, '工作流', 120), 160);
  const workflowId = typeof raw.workflow_id === 'string' && raw.workflow_id ? raw.workflow_id : undefined;
  const htmlUrl = safeUrl(raw.html_url);
  return {
    id,
    runNumber,
    title: cleanText(raw.display_title ?? raw.title ?? raw.name, `运行 #${runNumber}`, 240),
    ...(workflowId ? { workflowId } : {}),
    workflowName,
    event: cleanText(raw.event ?? raw.trigger_event, 'push', 40),
    branch: cleanText(normalizeBranch(raw.head_branch ?? raw.ref), '', 160),
    commitSha: typeof raw.head_sha === 'string' ? raw.head_sha : '',
    status,
    conclusion,
    ...(actor ? { actor } : {}),
    createdAt: typeof raw.created_at === 'string' ? raw.created_at : typeof raw.started_at === 'string' ? raw.started_at : '',
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : typeof raw.stopped_at === 'string' ? raw.stopped_at : '',
    ...(htmlUrl ? { htmlUrl } : {}),
  };
}

function normalizeStep(raw: Record<string, unknown>, fallbackIndex: number): CiJobStep {
  const num = Number(raw.number);
  const { status, conclusion } = normalizeStatusAndConclusion(raw.status, raw.conclusion);
  return {
    number: Number.isSafeInteger(num) && num > 0 ? num : fallbackIndex + 1,
    name: cleanText(raw.name, `步骤 ${fallbackIndex + 1}`, 200),
    status,
    conclusion,
    ...(typeof raw.started_at === 'string' && raw.started_at ? { startedAt: raw.started_at } : {}),
    ...(typeof raw.completed_at === 'string' && raw.completed_at ? { completedAt: raw.completed_at } : {}),
  };
}

function normalizeJob(raw: Record<string, unknown>, fallbackRunId: number): CiJob | null {
  const id = Number(raw.id);
  const runId = Number(raw.run_id ?? fallbackRunId);
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(runId) || runId <= 0) return null;
  const { status, conclusion } = normalizeStatusAndConclusion(raw.status, raw.conclusion);
  const runnerName = cleanText(raw.runner_name, '', 120);
  const htmlUrl = safeUrl(raw.html_url);
  const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];
  const steps = rawSteps
    .filter((step): step is Record<string, unknown> => !!step && typeof step === 'object')
    .map((step, index) => normalizeStep(step, index));
  return {
    id,
    runId,
    name: cleanText(raw.name, `任务 #${id}`, 200),
    status,
    conclusion,
    ...(typeof raw.started_at === 'string' && raw.started_at ? { startedAt: raw.started_at } : {}),
    ...(typeof raw.completed_at === 'string' && raw.completed_at ? { completedAt: raw.completed_at } : {}),
    ...(runnerName ? { runnerName } : {}),
    ...(htmlUrl ? { htmlUrl } : {}),
    steps,
  };
}

function hasUnsafeWorkflowOption(node: unknown): string | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      if (typeof item === 'string' && /docker\.sock/i.test(item)) return '工作流禁止挂载 Docker Socket。';
      const found = hasUnsafeWorkflowOption(item);
      if (found) return found;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  if (obj.privileged === true) return '工作流禁止开启 privileged 特权模式。';
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string' && ['volumes', 'options', 'container'].includes(key.toLowerCase()) && /docker\.sock/i.test(value)) {
      return '工作流禁止挂载 Docker Socket。';
    }
    const found = hasUnsafeWorkflowOption(value);
    if (found) return found;
  }
  return null;
}

export function validateWorkflowCreateInput(raw: unknown): CiWorkflowCreateRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new PortalError(400, 'INVALID_WORKFLOW_INPUT', '工作流提交参数无效。');
  }
  const body = raw as Record<string, unknown>;
  const allowedKeys = ['templateId', 'branch', 'baseSha', 'filename', 'content', 'message'];
  if (Object.keys(body).some(k => !allowedKeys.includes(k))) {
    throw new PortalError(400, 'INVALID_WORKFLOW_INPUT', '包含不支持的工作流参数。');
  }
  let templateId: CiTemplateId | undefined;
  if (body.templateId !== undefined) {
    if (typeof body.templateId !== 'string' || !CI_TEMPLATES.some(t => t.id === body.templateId)) {
      throw new PortalError(400, 'INVALID_WORKFLOW_INPUT', '工作流模板不存在。');
    }
    templateId = body.templateId as CiTemplateId;
  }
  const branch = validRef(body.branch);
  const baseSha = validCommit(body.baseSha);
  if (typeof body.filename !== 'string' || !VALID_FILENAME.test(body.filename) || body.filename.includes('..')) {
    throw new PortalError(400, 'INVALID_WORKFLOW_FILENAME', '工作流文件名须为字母/数字开头的 .yml 或 .yaml 文件，不能包含路径斜杠。');
  }
  if (typeof body.content !== 'string' || !body.content.trim() || body.content.includes('\0') || Buffer.from(body.content).toString('utf8') !== body.content) {
    throw new PortalError(400, 'INVALID_WORKFLOW_CONTENT', '请提供有效的 UTF-8 YAML 工作流内容。');
  }
  if (Buffer.byteLength(body.content) > MAX_WORKFLOW_BYTES) {
    throw new PortalError(413, 'WORKFLOW_TOO_LARGE', '工作流配置文件不能超过 16 KiB。');
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(body.content);
  } catch {
    throw new PortalError(422, 'INVALID_WORKFLOW_YAML', 'YAML 语法解析失败，请检查缩进与字段格式。');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new PortalError(422, 'INVALID_WORKFLOW_YAML', '工作流配置必须是 YAML 对象结构。');
  }
  const root = parsed as Record<string, unknown>;
  const hasTrigger = Object.hasOwn(root, 'on') || Object.hasOwn(root, 'true');
  const jobs = root.jobs;
  if (!hasTrigger || !jobs || typeof jobs !== 'object' || Array.isArray(jobs) || Object.keys(jobs).length === 0) {
    throw new PortalError(422, 'INVALID_WORKFLOW_YAML', '工作流必须包含有效的触发条件（on）和至少一个任务（jobs）。');
  }
  const unsafeReason = hasUnsafeWorkflowOption(parsed);
  if (unsafeReason) {
    throw new PortalError(422, 'UNSAFE_WORKFLOW', unsafeReason);
  }
  let message: string | undefined;
  if (body.message !== undefined) {
    if (typeof body.message !== 'string' || /[\x00-\x1f\x7f]/.test(body.message) || body.message.trim().length > 200) {
      throw new PortalError(400, 'INVALID_WORKFLOW_INPUT', '提交说明无效或过长（最多 200 字符）。');
    }
    message = body.message.trim() || undefined;
  }
  return {
    ...(templateId ? { templateId } : {}),
    branch,
    baseSha,
    filename: body.filename,
    content: body.content,
    ...(message ? { message } : {}),
  };
}

export function validateWorkflowId(value: unknown): string {
  if (typeof value !== 'string' || !VALID_WORKFLOW_ID.test(value) || value.includes('..')) {
    throw new PortalError(400, 'INVALID_WORKFLOW_ID', '工作流标识无效。');
  }
  return value;
}

export function validatePositiveInt(value: unknown, label = '编号'): number {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new PortalError(400, 'INVALID_CI_ID', `${label}无效。`);
  }
  return Number(value);
}

export function validateDispatchInputs(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new PortalError(400, 'INVALID_DISPATCH_INPUTS', '工作流输入参数无效。');
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 10) {
    throw new PortalError(400, 'INVALID_DISPATCH_INPUTS', '最多支持 10 个输入参数。');
  }
  const result: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(key) || typeof value !== 'string' || Buffer.byteLength(value) > 1024 || value.includes('\0')) {
      throw new PortalError(400, 'INVALID_DISPATCH_INPUTS', '工作流输入参数格式无效。');
    }
    result[key] = value;
  }
  return Object.keys(result).length ? result : undefined;
}

export class CiService {
  constructor(readonly adapter: DemoAdapter | GiteaAdapter) {}

  private actionsRoot(repo: Repository) {
    return `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/actions`;
  }

  private giteaActionsUrl(repo: Repository): string | undefined {
    const base = safeUrl(repo.htmlUrl);
    return base ? `${base.replace(/\/+$/, '')}/actions` : undefined;
  }

  private requireGiteaWritable(repo: Repository) {
    if (!(this.adapter instanceof GiteaAdapter)) {
      throw new PortalError(422, 'ACTIONS_UNAVAILABLE', '演示模式未连接真实 Gitea Actions，无法操作工作流或运行任务。');
    }
    if (!repo.permissions.write) {
      throw new PortalError(403, 'CI_PERMISSION_DENIED', '此操作需要项目写入权限。');
    }
    if (repo.archived) {
      throw new PortalError(409, 'REPOSITORY_ARCHIVED', '项目已归档，无法修改或触发 CI。');
    }
  }

  async overview(identity: Identity, repo: Repository, options: { page?: number; branch?: string; status?: string } = {}): Promise<CiOverview> {
    const page = options.page && options.page > 0 ? options.page : 1;
    if (!(this.adapter instanceof GiteaAdapter)) {
      return {
        available: false,
        mode: 'demo',
        reason: '演示模式未连接真实 Gitea Actions，不模拟 CI 记录；仍可在右下角 AI 助手中手动粘贴日志进行诊断。',
        workflows: [],
        runs: [],
        totalRuns: 0,
        page: 1,
        hasMore: false,
      };
    }

    const giteaActionsUrl = this.giteaActionsUrl(repo);
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (options.branch) params.set('branch', validRef(options.branch));
    if (options.status) {
      if (!VALID_STATUS_FILTERS.has(options.status)) {
        throw new PortalError(400, 'INVALID_CI_FILTER', '状态筛选参数无效。');
      }
      params.set('status', options.status);
    }

    const root = this.actionsRoot(repo);
    let runsRaw: unknown;
    try {
      runsRaw = (await this.adapter.request<unknown>(`${root}/runs?${params}`, identity)).data;
    } catch (error) {
      if (error instanceof PortalError && error.status === 404) {
        return {
          available: false,
          mode: 'gitea',
          reason: '当前仓库或 Gitea 实例尚未启用 Actions。管理员开启 Actions 并接入隔离 Runner 后，此处将自动展示工作流与运行记录。',
          workflows: [],
          runs: [],
          totalRuns: 0,
          page,
          hasMore: false,
          ...(giteaActionsUrl ? { giteaActionsUrl } : {}),
        };
      }
      throw error;
    }

    let workflowsRaw: unknown = null;
    try {
      workflowsRaw = (await this.adapter.request<unknown>(`${root}/workflows`, identity)).data;
    } catch (error) {
      if (!(error instanceof PortalError && error.status === 404)) throw error;
    }

    const rawWorkflowList = Array.isArray(workflowsRaw)
      ? workflowsRaw
      : workflowsRaw && typeof workflowsRaw === 'object' && Array.isArray((workflowsRaw as { workflows?: unknown }).workflows)
        ? (workflowsRaw as { workflows: unknown[] }).workflows
        : [];
    const workflows = rawWorkflowList
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(normalizeWorkflow)
      .filter((item): item is CiWorkflow => item !== null);

    const runListObj = runsRaw && typeof runsRaw === 'object' && !Array.isArray(runsRaw)
      ? (runsRaw as { workflow_runs?: unknown; total_count?: unknown })
      : null;
    const rawRunList = Array.isArray(runsRaw)
      ? runsRaw
      : Array.isArray(runListObj?.workflow_runs)
        ? runListObj!.workflow_runs
        : [];
    const runs = rawRunList
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map(normalizeRun)
      .filter((item): item is CiRun => item !== null);
    const totalRuns = typeof runListObj?.total_count === 'number' && Number.isSafeInteger(runListObj.total_count)
      ? runListObj.total_count
      : runs.length;

    return {
      available: true,
      mode: 'gitea',
      workflows,
      runs,
      totalRuns,
      page,
      hasMore: page * 20 < totalRuns,
      ...(giteaActionsUrl ? { giteaActionsUrl } : {}),
    };
  }

  private async verifyRunOwnership(identity: Identity, repo: Repository, runId: number): Promise<CiRun> {
    if (!(this.adapter instanceof GiteaAdapter)) {
      throw new PortalError(422, 'ACTIONS_UNAVAILABLE', '演示模式未连接真实 Gitea Actions。');
    }
    const { data: rawRun } = await this.adapter.request<Record<string, unknown>>(`${this.actionsRoot(repo)}/runs/${runId}`, identity);
    if (!rawRun || typeof rawRun !== 'object') {
      throw new PortalError(404, 'RUN_NOT_FOUND', '未找到对应的构建运行记录。');
    }
    const runRepo = rawRun.repository as { id?: unknown } | undefined;
    if (Number(rawRun.id) !== runId || (runRepo && runRepo.id !== undefined && Number(runRepo.id) !== repo.id)) {
      throw new PortalError(404, 'RUN_NOT_FOUND', '构建运行不属于此项目，或没有访问权限。');
    }
    const run = normalizeRun(rawRun);
    if (!run) throw new PortalError(502, 'INVALID_CI_RESPONSE', '代码服务返回了无效的运行记录。');
    return run;
  }

  async runJobs(identity: Identity, repo: Repository, runId: number): Promise<CiRunJobs> {
    const run = await this.verifyRunOwnership(identity, repo, runId);
    const { data: rawJobsResponse } = await (this.adapter as GiteaAdapter).request<unknown>(`${this.actionsRoot(repo)}/runs/${runId}/jobs`, identity);
    const rawJobList = Array.isArray(rawJobsResponse)
      ? rawJobsResponse
      : rawJobsResponse && typeof rawJobsResponse === 'object' && Array.isArray((rawJobsResponse as { jobs?: unknown }).jobs)
        ? (rawJobsResponse as { jobs: unknown[] }).jobs
        : [];
    const jobs: CiJob[] = [];
    for (const item of rawJobList) {
      if (!item || typeof item !== 'object') continue;
      const job = normalizeJob(item as Record<string, unknown>, runId);
      if (!job) continue;
      if (job.runId !== runId) {
        throw new PortalError(404, 'JOB_NOT_FOUND', '构建任务不属于此运行记录。');
      }
      jobs.push(job);
    }
    return { run, jobs };
  }

  async jobLog(identity: Identity, repo: Repository, runId: number, jobId: number): Promise<BuildLog> {
    if (!(this.adapter instanceof GiteaAdapter)) {
      throw new PortalError(422, 'ACTIONS_UNAVAILABLE', '演示模式没有真实 CI 日志。请手动提供日志；Gitea 需启用 Actions 并已有可读构建记录。');
    }
    return readBuildLog(this.adapter, identity, repo, runId, jobId);
  }

  async dispatch(identity: Identity, repo: Repository, workflowId: string, ref: string, inputs?: Record<string, string>) {
    this.requireGiteaWritable(repo);
    if (repo.empty) throw new PortalError(422, 'EMPTY_REPOSITORY', '空仓库无法触发工作流，请先初始化代码。');
    const id = validateWorkflowId(workflowId);
    const branch = validRef(ref);
    await (this.adapter as GiteaAdapter).request(
      `${this.actionsRoot(repo)}/workflows/${encodeURIComponent(id)}/dispatches`,
      identity,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: branch, ...(inputs ? { inputs } : {}) }),
      },
    );
    return { ok: true };
  }

  async rerun(identity: Identity, repo: Repository, runId: number) {
    this.requireGiteaWritable(repo);
    const run = await this.verifyRunOwnership(identity, repo, runId);
    await (this.adapter as GiteaAdapter).request(`${this.actionsRoot(repo)}/runs/${runId}/rerun`, identity, { method: 'POST' });
    return { ok: true, commitSha: run.commitSha };
  }

  async cancel(identity: Identity, repo: Repository, runId: number) {
    this.requireGiteaWritable(repo);
    const run = await this.verifyRunOwnership(identity, repo, runId);
    await (this.adapter as GiteaAdapter).request(`${this.actionsRoot(repo)}/runs/${runId}/cancel`, identity, { method: 'POST' });
    return { ok: true, commitSha: run.commitSha };
  }

  async createWorkflow(identity: Identity, repo: Repository, input: CiWorkflowCreateRequest): Promise<CiWorkflowCreateResult> {
    this.requireGiteaWritable(repo);
    if (repo.empty) {
      throw new PortalError(422, 'EMPTY_REPOSITORY', '空仓库尚无默认分支，请先初始化 README 或提交初始文件后再创建工作流。');
    }
    const gitea = this.adapter as GiteaAdapter;
    const repoRoot = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
    let headSha = '';
    try {
      const { data: branchInfo } = await gitea.request<{ commit?: { id?: string } }>(`${repoRoot}/branches/${encodeURIComponent(input.branch)}`, identity);
      headSha = validCommit(branchInfo?.commit?.id);
    } catch (error) {
      if (error instanceof PortalError && error.status === 404) {
        throw new PortalError(409, 'BRANCH_CHANGED', '目标分支不存在或已更新，请刷新后重试。');
      }
      throw error;
    }
    if (headSha !== input.baseSha) {
      throw new PortalError(409, 'BRANCH_CHANGED', '目标分支已有新提交，请刷新后再创建工作流。');
    }

    const path = `.gitea/workflows/${input.filename}`;
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    let exists = false;
    try {
      await gitea.request(`${repoRoot}/contents/${encodedPath}?ref=${encodeURIComponent(input.branch)}`, identity);
      exists = true;
    } catch (error) {
      if (!(error instanceof PortalError && error.status === 404)) throw error;
    }
    if (exists) {
      throw new PortalError(409, 'WORKFLOW_EXISTS', `工作流文件 ${path} 已存在，请更换文件名或通过 Git 更新。`);
    }

    const { data: created } = await gitea.request<{
      content?: { path?: string; html_url?: string };
      commit?: { sha?: string };
    }>(`${repoRoot}/contents/${encodedPath}`, identity, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch: input.branch,
        content: Buffer.from(input.content, 'utf8').toString('base64'),
        message: input.message || `ci: add ${input.filename}`,
      }),
    });

    const htmlUrl = safeUrl(created?.content?.html_url);
    return {
      path: created?.content?.path || path,
      branch: input.branch,
      commitSha: typeof created?.commit?.sha === 'string' && /^[a-f0-9]{40}$/i.test(created.commit.sha) ? created.commit.sha : input.baseSha,
      ...(htmlUrl ? { htmlUrl } : {}),
    };
  }
}
