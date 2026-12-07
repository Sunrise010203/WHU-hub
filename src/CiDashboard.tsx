import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Play, RefreshCw, RotateCcw, Square, Wrench } from 'lucide-react';
import {
  CI_TEMPLATES,
  type BuildLog,
  type CiJob,
  type CiOverview,
  type CiRun,
  type CiRunJobs,
  type CiTemplate,
  type CiWorkflow,
  type CiWorkflowCreateResult,
  type MeResponse,
  type Repository,
  type TreeResponse,
} from '../shared/contracts';
import { API, post, request } from './api';
import CollaborationAssistant, { type PresetBuildLog } from './CollaborationAssistant';
import './ci.css';

function statusBadge(status: string, conclusion: string): { label: string; tone: string } {
  if (status === 'completed' || conclusion) {
    switch (conclusion) {
      case 'success':
        return { label: '通过', tone: 'success' };
      case 'failure':
        return { label: '失败', tone: 'failure' };
      case 'cancelled':
        return { label: '已取消', tone: 'cancelled' };
      case 'skipped':
        return { label: '已跳过', tone: 'skipped' };
      case 'timed_out':
        return { label: '超时', tone: 'timed_out' };
      case 'action_required':
        return { label: '需人工处理', tone: 'waiting' };
      default:
        return { label: '已完成', tone: 'unknown' };
    }
  }
  switch (status) {
    case 'in_progress':
      return { label: '运行中', tone: 'in_progress' };
    case 'queued':
      return { label: '排队中', tone: 'queued' };
    case 'waiting':
      return { label: '等待中', tone: 'waiting' };
    default:
      return { label: '未知状态', tone: 'unknown' };
  }
}

function isRunActive(run: CiRun) {
  return ['queued', 'waiting', 'in_progress'].includes(run.status);
}

function JobLogViewer({ repoId, runId, job }: { repoId: number; runId: number; job: CiJob }) {
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['ci-job-log', repoId, runId, job.id],
    queryFn: ({ signal }) => request<BuildLog>(`${API}/repos/${repoId}/ci/runs/${runId}/jobs/${job.id}/log`, signal),
  });
  return (
    <div className="ci-log-box">
      <div className="ci-job-head">
        <strong>日志预览 · {job.name}</strong>
        <button type="button" className="button secondary small" onClick={() => void refetch()}>
          刷新日志
        </button>
      </div>
      {isPending && <p className="muted" role="status">正在读取并脱敏日志…</p>}
      {error && <p className="inline-error" role="alert">{error instanceof Error ? error.message : '读取日志失败。'}</p>}
      {data && (
        <>
          <p className="muted">
            共 {data.totalLines} 行 · 提交 <code>{data.commitSha?.slice(0, 12) || '—'}</code>
            {data.redactions > 0 ? ` · 已自动脱敏 ${data.redactions} 处疑似凭据` : ''}
          </p>
          <pre className="ci-log-pre">{data.text}</pre>
        </>
      )}
    </div>
  );
}

function RunJobsPanel({
  me,
  repo,
  run,
  onDiagnoseJob,
}: {
  me: MeResponse;
  repo: Repository;
  run: CiRun;
  onDiagnoseJob: (runId: number, jobId: number) => void;
}) {
  const [openLogJobId, setOpenLogJobId] = useState<number | null>(null);
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['ci-run-jobs', me.user!.id, repo.id, run.id],
    queryFn: ({ signal }) => request<CiRunJobs>(`${API}/repos/${repo.id}/ci/runs/${run.id}/jobs`, signal),
    refetchInterval: isRunActive(run) ? 5000 : false,
  });

  return (
    <div className="ci-jobs-panel">
      <div className="ci-job-head">
        <strong>任务与步骤明细</strong>
        <button type="button" className="button secondary small" onClick={() => void refetch()}>
          刷新任务
        </button>
      </div>
      {isPending && <p className="muted" role="status">正在加载任务与步骤…</p>}
      {error && <p className="inline-error" role="alert">{error instanceof Error ? error.message : '无法加载任务列表。'}</p>}
      {data && data.jobs.length === 0 && <p className="muted">当前运行尚无任务记录（可能在排队等待 Runner 分配）。</p>}
      {data?.jobs.map(job => {
        const badge = statusBadge(job.status, job.conclusion);
        const showingLog = openLogJobId === job.id;
        return (
          <article className="ci-job-item" key={job.id}>
            <div className="ci-job-head">
              <div>
                <strong>{job.name}</strong>
                {job.runnerName && <span className="muted"> · Runner: <code>{job.runnerName}</code></span>}
              </div>
              <span className={`ci-badge ${badge.tone}`}>{badge.label}</span>
            </div>
            {job.steps.length > 0 && (
              <ol className="ci-steps-list">
                {job.steps.map(step => {
                  const stepBadge = statusBadge(step.status, step.conclusion);
                  return (
                    <li key={`${job.id}:${step.number}`} className="ci-step-row">
                      <span>{step.name}</span>
                      <span className={`ci-badge ${stepBadge.tone}`}>{stepBadge.label}</span>
                    </li>
                  );
                })}
              </ol>
            )}
            <div className="collab-actions">
              <button
                type="button"
                className="button secondary small"
                onClick={() => setOpenLogJobId(showingLog ? null : job.id)}
              >
                {showingLog ? '收起脱敏日志' : '查看脱敏日志'}
              </button>
              <button
                type="button"
                className="button primary small"
                onClick={() => onDiagnoseJob(run.id, job.id)}
              >
                AI 诊断此任务
              </button>
            </div>
            {showingLog && <JobLogViewer repoId={repo.id} runId={run.id} job={job} />}
          </article>
        );
      })}
    </div>
  );
}

function WorkflowCreator({
  me,
  repo,
  templates,
  branches,
  onCreated,
}: {
  me: MeResponse;
  repo: Repository;
  templates: readonly CiTemplate[];
  branches: string[];
  onCreated: () => void;
}) {
  const [selectedId, setSelectedId] = useState(templates[0]?.id || 'basic');
  const initialTemplate = templates.find(t => t.id === selectedId) || templates[0];
  const [branch, setBranch] = useState(repo.defaultBranch);
  const [filename, setFilename] = useState(initialTemplate?.filename || 'ci-basic.yml');
  const [content, setContent] = useState(initialTemplate?.content || '');
  const [message, setMessage] = useState('');
  const [createdResult, setCreatedResult] = useState<CiWorkflowCreateResult | null>(null);

  const tree = useQuery({
    queryKey: ['ci-branch-head', me.user!.id, repo.id, branch],
    enabled: !repo.empty && !!branch,
    queryFn: ({ signal }) => request<TreeResponse>(`${API}/repos/${repo.id}/tree?ref=${encodeURIComponent(branch)}`, signal),
  });

  const create = useMutation({
    retry: false,
    mutationFn: () =>
      post<CiWorkflowCreateResult>(`${API}/repos/${repo.id}/ci/workflows`, me.csrfToken, {
        templateId: selectedId,
        branch,
        baseSha: tree.data?.commitSha || '',
        filename: filename.trim(),
        content,
        ...(message.trim() ? { message: message.trim() } : {}),
      }),
    onSuccess: result => {
      setCreatedResult(result);
      onCreated();
    },
  });

  function selectTemplate(template: CiTemplate) {
    setSelectedId(template.id);
    setFilename(template.filename);
    setContent(template.content);
    setCreatedResult(null);
    create.reset();
  }

  return (
    <section className="collab-section" aria-label="添加基础 CI 工作流">
      <h3>添加基础 CI 工作流</h3>
      <p className="muted">
        选择语言模板并创建 <code>.gitea/workflows/</code> 配置。工作流会在受限容器 Runner（<code>ubuntu-latest</code>）中执行，操作记录会写入项目安全审计。
      </p>
      <div className="ci-template-grid" role="group" aria-label="CI 工作流模板">
        {templates.map(template => (
          <button
            key={template.id}
            type="button"
            className="ci-template-card"
            aria-pressed={selectedId === template.id}
            onClick={() => selectTemplate(template)}
          >
            <strong>{template.name}</strong>
            <small>{template.description}</small>
          </button>
        ))}
      </div>

      {!repo.permissions.write ? (
        <p className="collab-notice">当前为只读权限，仅可预览模板内容；需要写入权限才可提交工作流。</p>
      ) : repo.archived ? (
        <p className="collab-notice">项目已归档，暂停创建新的 CI 工作流。</p>
      ) : repo.empty ? (
        <p className="collab-notice">空仓库尚无默认分支，请先初始化 README 或上传代码文件后再添加 CI 工作流。</p>
      ) : (
        <form
          className="collab-form wide"
          onSubmit={e => {
            e.preventDefault();
            setCreatedResult(null);
            create.mutate();
          }}
        >
          <div className="collab-branches">
            <label>
              目标分支
              <select value={branch} onChange={e => setBranch(e.target.value)} disabled={create.isPending}>
                {[...new Set([branch, ...branches])].map(item => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              工作流文件名
              <div className="ci-filename-row">
                <code>.gitea/workflows/</code>
                <input
                  type="text"
                  value={filename}
                  onChange={e => setFilename(e.target.value)}
                  placeholder="ci-basic.yml"
                  required
                  disabled={create.isPending}
                />
              </div>
            </label>
          </div>
          {tree.data?.commitSha && (
            <small className="muted">当前分支基准提交：<code>{tree.data.commitSha.slice(0, 12)}</code></small>
          )}
          {tree.error && <p className="inline-error" role="alert">无法读取分支最新提交，请刷新后重试。</p>}
          <label>
            工作流 YAML 配置
            <textarea
              className="ci-yaml-editor"
              rows={14}
              value={content}
              onChange={e => setContent(e.target.value)}
              required
              disabled={create.isPending}
            />
          </label>
          <label>
            提交说明（可选）
            <input
              type="text"
              maxLength={200}
              value={message}
              onChange={e => setMessage(e.target.value)}
              placeholder={`ci: add ${filename || 'workflow'}`}
              disabled={create.isPending}
            />
          </label>
          {create.error && (
            <p className="inline-error" role="alert">
              {create.error instanceof Error ? create.error.message : '创建工作流失败，请稍后重试。'}
            </p>
          )}
          {createdResult && (
            <p className="collab-notice" role="status">
              已创建工作流 <code>{createdResult.path}</code>（分支 <code>{createdResult.branch}</code> · 提交{' '}
              <code>{createdResult.commitSha.slice(0, 12)}</code>）。如果仓库与 Runner 已开启 Actions，推送后将自动触发运行。
            </p>
          )}
          <button
            type="submit"
            className="button primary"
            disabled={create.isPending || !tree.data?.commitSha || !filename.trim() || !content.trim()}
          >
            {create.isPending ? '正在提交工作流…' : '创建工作流'}
          </button>
        </form>
      )}
    </section>
  );
}

export default function CiDashboard({ me, repo }: { me: MeResponse; repo: Repository }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'runs' | 'workflows'>('runs');
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [expandedRunId, setExpandedRunId] = useState<number | null>(null);
  const [dispatchBranch, setDispatchBranch] = useState(repo.defaultBranch);
  const [actionMessage, setActionMessage] = useState('');
  const [presetLog, setPresetLog] = useState<PresetBuildLog | null>(null);

  const overviewQueryKey = ['ci-overview', me.user!.id, repo.id, page, branchFilter, statusFilter];
  const overview = useQuery({
    queryKey: overviewQueryKey,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ page: String(page) });
      if (branchFilter) params.set('branch', branchFilter);
      if (statusFilter) params.set('status', statusFilter);
      return request<CiOverview>(`${API}/repos/${repo.id}/ci/overview?${params}`, signal);
    },
    refetchInterval: query => (query.state.data?.available && query.state.data.runs.some(isRunActive) ? 8000 : false),
  });

  const templates = useQuery({
    queryKey: ['ci-templates', me.user!.id, repo.id],
    queryFn: ({ signal }) => request<{ items: CiTemplate[] }>(`${API}/repos/${repo.id}/ci/templates`, signal),
  });

  const branches = useQuery({
    queryKey: ['ci-branches', me.user!.id, repo.id],
    queryFn: ({ signal }) => request<{ items: string[] }>(`${API}/repos/${repo.id}/branches`, signal),
  });

  useEffect(() => {
    setDispatchBranch(repo.defaultBranch);
  }, [repo.defaultBranch]);

  function invalidateCi() {
    void queryClient.invalidateQueries({ queryKey: ['ci-overview', me.user!.id, repo.id] });
    void queryClient.invalidateQueries({ queryKey: ['ci-run-jobs', me.user!.id, repo.id] });
  }

  const rerun = useMutation({
    retry: false,
    mutationFn: (runId: number) => post<{ ok: boolean }>(`${API}/repos/${repo.id}/ci/runs/${runId}/rerun`, me.csrfToken, {}),
    onSuccess: (_res, runId) => {
      setActionMessage(`已请求重新运行 #${runId}，请等待 Runner 接单执行。`);
      invalidateCi();
    },
  });

  const cancel = useMutation({
    retry: false,
    mutationFn: (runId: number) => post<{ ok: boolean }>(`${API}/repos/${repo.id}/ci/runs/${runId}/cancel`, me.csrfToken, {}),
    onSuccess: (_res, runId) => {
      setActionMessage(`已发送取消运行 #${runId} 请求。`);
      invalidateCi();
    },
  });

  const dispatch = useMutation({
    retry: false,
    mutationFn: ({ workflowId, ref }: { workflowId: string; ref: string }) =>
      post<{ ok: boolean }>(`${API}/repos/${repo.id}/ci/workflows/${encodeURIComponent(workflowId)}/dispatch`, me.csrfToken, { ref }),
    onSuccess: (_res, vars) => {
      setActionMessage(`已触发工作流 ${vars.workflowId}（分支 ${vars.ref}）。`);
      setTab('runs');
      invalidateCi();
    },
  });

  const branchList = branches.data?.items || [repo.defaultBranch];
  const templateList = templates.data?.items || [...CI_TEMPLATES];
  const data = overview.data;
  const activeCount = data?.runs.filter(isRunActive).length || 0;

  function triggerAiDiagnosis(runId: number, jobId: number) {
    setPresetLog({ run: runId, job: jobId, requestId: Date.now() + Math.random() });
  }

  return (
    <div className="ci-dashboard">
      <div className="ci-header-bar">
        <div>
          <h2>CI 流水线与构建诊断</h2>
          <p className="muted">
            查看工作流、运行记录、任务日志与 AI 诊断；容器化 Runner 隔离执行，结果同步回写提交状态与 PR 门禁。
          </p>
        </div>
        <div className="collab-actions">
          <button type="button" className="button secondary small" onClick={() => void overview.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> 刷新状态
          </button>
          {data?.giteaActionsUrl && (
            <a className="button secondary small" href={data.giteaActionsUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={14} aria-hidden="true" /> 在 Gitea 中查看 Actions
            </a>
          )}
        </div>
      </div>

      {data && !data.available && (
        <div className="collab-notice" role="status">
          <p>{data.reason}</p>
          <p>
            你仍可使用右下角 <strong>AI 助手</strong>手动粘贴构建日志做脱敏诊断，或前往{' '}
            <Link to={`/repo/${repo.id}/security`}>安全与自动化</Link> 运行静态安全检查与配置分支保护。
          </p>
        </div>
      )}

      {overview.error && (
        <p className="inline-error" role="alert">
          {overview.error instanceof Error ? overview.error.message : '无法读取 CI 状态，请稍后重试。'}
        </p>
      )}

      {actionMessage && (
        <p className="collab-notice" role="status">
          {actionMessage}
        </p>
      )}
      {(rerun.error || cancel.error || dispatch.error) && (
        <p className="inline-error" role="alert">
          {((rerun.error || cancel.error || dispatch.error) as Error).message}
        </p>
      )}

      <div className="ci-tabs" role="tablist" aria-label="CI 功能视图">
        <button
          type="button"
          role="tab"
          className="ci-tab"
          aria-selected={tab === 'runs'}
          onClick={() => setTab('runs')}
        >
          运行记录{data?.available ? ` (${data.totalRuns})` : ''}
        </button>
        <button
          type="button"
          role="tab"
          className="ci-tab"
          aria-selected={tab === 'workflows'}
          onClick={() => setTab('workflows')}
        >
          工作流与模板{data?.available ? ` (${data.workflows.length})` : ''}
        </button>
      </div>

      {tab === 'runs' && (
        <section aria-label="CI 运行记录">
          {data?.available && (
            <>
              <div className="ci-filters">
                <label className="collab-filter">
                  分支筛选
                  <select
                    value={branchFilter}
                    onChange={e => {
                      setBranchFilter(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">全部分支</option>
                    {branchList.map(item => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="collab-filter">
                  状态筛选
                  <select
                    value={statusFilter}
                    onChange={e => {
                      setStatusFilter(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">全部状态</option>
                    <option value="in_progress">运行中</option>
                    <option value="queued">排队中</option>
                    <option value="waiting">等待中</option>
                    <option value="completed">已完成</option>
                    <option value="success">通过</option>
                    <option value="failure">失败</option>
                    <option value="cancelled">已取消</option>
                  </select>
                </label>
                {activeCount > 0 && (
                  <span className="muted" role="status">
                    当前有 {activeCount} 个运行处于活跃状态，页面每 8 秒自动刷新。
                  </span>
                )}
              </div>

              {overview.isPending && <p className="muted" role="status">正在读取构建记录…</p>}
              {data.runs.length === 0 ? (
                <div className="collab-empty">
                  暂无符合条件的 CI 运行记录。你可以切换到「工作流与模板」创建基础工作流或手动触发运行。
                </div>
              ) : (
                data.runs.map(run => {
                  const badge = statusBadge(run.status, run.conclusion);
                  const expanded = expandedRunId === run.id;
                  return (
                    <article className="ci-run-card" key={run.id}>
                      <div className="ci-run-top">
                        <div className="ci-run-title">
                          <strong>
                            #{run.runNumber} · {run.title}
                          </strong>
                          <div className="ci-run-meta">
                            <span>工作流：{run.workflowName}</span>
                            {run.branch && (
                              <span>
                                分支：<code>{run.branch}</code>
                              </span>
                            )}
                            {run.commitSha && (
                              <span>
                                提交：
                                <Link to={`/repo/${repo.id}?ref=${encodeURIComponent(run.commitSha)}`}>
                                  <code>{run.commitSha.slice(0, 12)}</code>
                                </Link>
                              </span>
                            )}
                            <span>触发：{run.event}</span>
                            {run.actor && <span>执行者：{run.actor}</span>}
                            {run.updatedAt && <span>更新时间：{new Date(run.updatedAt).toLocaleString('zh-CN')}</span>}
                          </div>
                        </div>
                        <span className={`ci-badge ${badge.tone}`}>{badge.label}</span>
                      </div>

                      <div className="collab-actions" style={{ marginTop: 12 }}>
                        <button
                          type="button"
                          className="button secondary small"
                          onClick={() => setExpandedRunId(expanded ? null : run.id)}
                        >
                          <Wrench size={14} aria-hidden="true" /> {expanded ? '收起任务与日志' : '查看任务与日志'}
                        </button>
                        {repo.permissions.write && !repo.archived && run.status === 'completed' && (
                          <button
                            type="button"
                            className="button secondary small"
                            disabled={rerun.isPending}
                            onClick={() => rerun.mutate(run.id)}
                          >
                            <RotateCcw size={14} aria-hidden="true" /> 重新运行
                          </button>
                        )}
                        {repo.permissions.write && !repo.archived && isRunActive(run) && (
                          <button
                            type="button"
                            className="button secondary small"
                            disabled={cancel.isPending}
                            onClick={() => cancel.mutate(run.id)}
                          >
                            <Square size={14} aria-hidden="true" /> 取消运行
                          </button>
                        )}
                      </div>

                      {expanded && (
                        <RunJobsPanel me={me} repo={repo} run={run} onDiagnoseJob={triggerAiDiagnosis} />
                      )}
                    </article>
                  );
                })
              )}

              {(page > 1 || data.hasMore) && (
                <div className="collab-actions">
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={page <= 1}
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                  >
                    上一页
                  </button>
                  <span className="muted">第 {page} 页</span>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={!data.hasMore}
                    onClick={() => setPage(p => p + 1)}
                  >
                    下一页
                  </button>
                </div>
              )}
            </>
          )}

          {overview.isPending && !data && <p className="muted" role="status">正在检查 CI 服务状态…</p>}
        </section>
      )}

      {tab === 'workflows' && (
        <section aria-label="仓库工作流与模板">
          {data?.available && (
            <div className="collab-section" style={{ marginTop: 0, borderTop: 0, paddingTop: 0 }}>
              <h3>已有工作流 ({data.workflows.length})</h3>
              {data.workflows.length === 0 ? (
                <p className="muted">仓库尚无工作流文件，可在下方选择基础模板直接创建。</p>
              ) : (
                <>
                  {repo.permissions.write && !repo.archived && !repo.empty && (
                    <label className="collab-filter">
                      手动触发目标分支
                      <select value={dispatchBranch} onChange={e => setDispatchBranch(e.target.value)}>
                        {branchList.map(item => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="collab-list">
                    {data.workflows.map((wf: CiWorkflow) => (
                      <div className="collab-row" key={wf.id}>
                        <span>
                          <strong>{wf.name}</strong>
                          <small>
                            <code>{wf.path}</code> · 状态：{wf.state}
                          </small>
                        </span>
                        <div className="collab-actions">
                          {repo.permissions.write && !repo.archived && !repo.empty && (
                            <button
                              type="button"
                              className="button primary small"
                              disabled={dispatch.isPending}
                              onClick={() => dispatch.mutate({ workflowId: wf.id, ref: dispatchBranch })}
                            >
                              <Play size={14} aria-hidden="true" /> 手动触发
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <WorkflowCreator
            me={me}
            repo={repo}
            templates={templateList}
            branches={branchList}
            onCreated={() => {
              invalidateCi();
            }}
          />
        </section>
      )}

      <CollaborationAssistant me={me} repo={repo} presetBuildLog={presetLog} />
    </div>
  );
}
