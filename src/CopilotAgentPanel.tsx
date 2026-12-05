import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CopilotAgentStatus,
  CopilotSessionDetail,
  CopilotSessionState,
  CopilotSessionSummary,
  MeResponse,
  PageResult,
  Repository,
} from '../shared/contracts';
import { API, post, request } from './api';
import AssistantMarkdown from './AssistantMarkdown';

const STATE_LABELS: Record<CopilotSessionState, string> = {
  queued: '排队中',
  running: '自动分析与修改中',
  verifying: '沙箱验证中',
  ready: '已就绪 · 待提 PR',
  failed: '未完成',
  cancelled: '已取消',
  publishing: '正在创建分支与 PR',
  published: '已创建 PR',
  'publish-uncertain': '发布结果待核对',
};

const QUICK_PROMPTS = [
  '修复报错与 Bug',
  '重构并补充中文注释',
  '完善 README 文档',
  '新增功能并补测试',
];

export default function CopilotAgentPanel({
  me,
  repo,
  initialIssue = '',
}: {
  me: MeResponse;
  repo?: Repository;
  initialIssue?: string;
}) {
  const client = useQueryClient();
  const [chosenRepoId, setChosenRepoId] = useState<number | null>(repo?.id ?? null);
  const reposQuery = useQuery({
    queryKey: ['copilot-agent', me.user!.id, 'writable-repos'],
    queryFn: ({ signal }) => request<PageResult<Repository>>(`${API}/repos?scope=mine&page=1&limit=50`, signal),
    enabled: !repo && !!me.collaborationFeatures?.copilotAgent,
  });
  const writableRepos = repo
    ? [repo]
    : (reposQuery.data?.items || []).filter(item => item.permissions.write && !item.archived && !item.empty);
  const activeRepo = repo ?? writableRepos.find(item => item.id === chosenRepoId) ?? writableRepos[0];

  const statusQuery = useQuery({
    queryKey: ['copilot-agent', 'status', me.user?.id],
    queryFn: ({ signal }) => request<CopilotAgentStatus>(`${API}/copilot-agent/status`, signal),
    enabled: !!me.collaborationFeatures?.copilotAgent,
  });

  const [instruction, setInstruction] = useState('');
  const [base, setBase] = useState(activeRepo?.defaultBranch || '');
  const [issue, setIssue] = useState(initialIssue);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState('');
  const [prTitle, setPrTitle] = useState('');

  const effectiveBase = base && (!activeRepo || base === activeRepo.defaultBranch) ? activeRepo?.defaultBranch || '' : base || activeRepo?.defaultBranch || '';
  const root = activeRepo ? `${API}/repos/${activeRepo.id}/copilot-agent` : '';

  const sessionsQuery = useQuery({
    queryKey: ['copilot-agent', me.user!.id, activeRepo?.id, 'sessions'],
    queryFn: ({ signal }) => request<{ items: CopilotSessionSummary[] }>(`${root}/sessions`, signal),
    enabled: !!activeRepo && !!me.collaborationFeatures?.copilotAgent,
  });

  const currentSessionId = activeId ?? sessionsQuery.data?.items[0]?.id ?? null;

  const branchesQuery = useQuery({
    queryKey: ['copilot-agent', me.user!.id, activeRepo?.id, 'branches'],
    queryFn: ({ signal }) => request<{ items: string[] }>(`${API}/repos/${activeRepo!.id}/branches`, signal),
    enabled: !!activeRepo && !activeRepo.empty && !!me.collaborationFeatures?.copilotAgent,
  });

  const detailQuery = useQuery({
    queryKey: ['copilot-agent', me.user!.id, activeRepo?.id, 'session', currentSessionId],
    queryFn: ({ signal }) => request<CopilotSessionDetail>(`${root}/sessions/${currentSessionId}`, signal),
    enabled: !!activeRepo && !!currentSessionId && !!me.collaborationFeatures?.copilotAgent,
    refetchInterval: q => {
      const state = q.state.data?.state;
      return state && ['queued', 'running', 'verifying', 'publishing'].includes(state) ? 1200 : false;
    },
  });

  const invalidateSessions = () => {
    if (!activeRepo) return;
    void client.invalidateQueries({ queryKey: ['copilot-agent', me.user!.id, activeRepo.id] });
  };

  const startSession = useMutation({
    mutationFn: () =>
      post<CopilotSessionDetail>(`${root}/sessions`, me.csrfToken, {
        instruction,
        ...(effectiveBase ? { base: effectiveBase } : {}),
        ...(issue.trim() ? { issue: Number(issue) } : {}),
      }),
    onSuccess: created => {
      setActiveId(created.id);
      setInstruction('');
      setPrTitle('');
      client.setQueryData(['copilot-agent', me.user!.id, activeRepo?.id, 'session', created.id], created);
      invalidateSessions();
    },
  });

  const sendFollowUp = useMutation({
    mutationFn: () => post<CopilotSessionDetail>(`${root}/sessions/${currentSessionId}/followup`, me.csrfToken, { instruction: followUp }),
    onSuccess: updated => {
      setFollowUp('');
      client.setQueryData(['copilot-agent', me.user!.id, activeRepo?.id, 'session', updated.id], updated);
      invalidateSessions();
    },
  });

  const cancelSession = useMutation({
    mutationFn: () => post<CopilotSessionDetail>(`${root}/sessions/${currentSessionId}/cancel`, me.csrfToken, {}),
    onSuccess: updated => {
      client.setQueryData(['copilot-agent', me.user!.id, activeRepo?.id, 'session', updated.id], updated);
      invalidateSessions();
    },
  });

  const publishSession = useMutation({
    mutationFn: () =>
      post<CopilotSessionDetail>(`${root}/sessions/${currentSessionId}/publish`, me.csrfToken, {
        digest: detailQuery.data?.digest,
        ...(prTitle.trim() ? { title: prTitle.trim() } : {}),
      }),
    onSuccess: updated => {
      client.setQueryData(['copilot-agent', me.user!.id, activeRepo?.id, 'session', updated.id], updated);
      invalidateSessions();
    },
  });

  const detail = detailQuery.data;
  const busy = startSession.isPending || sendFollowUp.isPending || cancelSession.isPending || publishSession.isPending;
  const activeRun = !!detail && ['queued', 'running', 'verifying', 'publishing'].includes(detail.state);
  const error = reposQuery.error || statusQuery.error || sessionsQuery.error || detailQuery.error || startSession.error || sendFollowUp.error || cancelSession.error || publishSession.error;

  const statusInfo = statusQuery.data;

  return (
    <section className="collab-card copilot-panel" aria-labelledby="copilot-panel-heading">
      <header className="vsix-agent-header">
        <div>
          <h3 id="copilot-panel-heading">在线 Coding Agent（Copilot 对话式自动改代码）</h3>
          <p className="muted">无需手动列文件，只需用自然语言描述需求：Agent 自动检索仓库、读取源码、生成补丁并展示实时进度与 Diff，确认后一键创建分支并提交 PR。</p>
        </div>
        <span className="vsix-agent-badge">{statusInfo?.enabled ? '在线已启用' : '检查中'}</span>
      </header>

      <div className="copilot-status-pills">
        <span className="copilot-pill">
          {statusInfo?.enabled ? `模型已就绪（${statusInfo.modelOrigin || 'DeepSeek'}）` : '正在读取模型状态…'}
        </span>
        <span className="copilot-pill">
          {statusInfo?.verifier
            ? `独立沙箱已接入（${statusInfo.profiles.join(' / ')}）`
            : '独立沙箱未接入（支持审阅 Diff 后直接提 PR）'}
        </span>
      </div>

      {!repo && (
        <div className="copilot-repo-select">
          {reposQuery.isPending ? (
            <p className="muted" role="status">正在加载可写项目…</p>
          ) : writableRepos.length === 0 ? (
            <p className="muted">
              当前没有已初始化的可写项目。<Link to="/projects">前往我的项目创建或初始化仓库</Link>，即可直接在网页使用在线 Coding Agent。
            </p>
          ) : (
            <label>
              选择目标项目
              <select
                aria-label="选择目标项目"
                value={activeRepo?.id || ''}
                onChange={e => {
                  const nextId = Number(e.target.value);
                  const nextRepo = writableRepos.find(item => item.id === nextId);
                  setChosenRepoId(nextId);
                  setBase(nextRepo?.defaultBranch || '');
                  setActiveId(null);
                }}
              >
                {writableRepos.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.owner}/{item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {activeRepo && activeRepo.empty && (
        <p className="collab-notice" role="status">当前项目还是空仓库，请先上传或创建至少一个初始文件后再使用在线 Coding Agent。</p>
      )}

      {activeRepo && !activeRepo.empty && (
        <>
          <div className="copilot-chips" aria-label="快捷任务模板">
            {QUICK_PROMPTS.map(prompt => (
              <button
                key={prompt}
                type="button"
                className="button secondary small"
                onClick={() => setInstruction(prev => (prev.trim() ? `${prev.trim()}；${prompt}` : prompt))}
              >
                {prompt}
              </button>
            ))}
          </div>

          <form
            className="collab-form wide copilot-composer"
            onSubmit={e => {
              e.preventDefault();
              startSession.mutate();
            }}
          >
            <label>
              描述你想让在线 Coding Agent 完成的任务
              <textarea
                aria-label="给在线 Coding Agent 的任务说明"
                required
                rows={3}
                maxLength={2000}
                value={instruction}
                onChange={e => setInstruction(e.target.value)}
                placeholder="例如：检查登录或分页逻辑中的边界情况，修复空列表报错并补充中文注释"
              />
            </label>

            <div className="copilot-options-row">
              <label>
                基于分支
                <select aria-label="基于分支" value={effectiveBase} onChange={e => setBase(e.target.value)}>
                  {[...new Set([activeRepo.defaultBranch, ...(branchesQuery.data?.items || [])])].filter(Boolean).map(branch => (
                    <option key={branch} value={branch}>{branch}</option>
                  ))}
                </select>
              </label>
              <label>
                关联 Issue 编号（可选）
                <input
                  aria-label="关联 Issue 编号"
                  type="number"
                  min={1}
                  step={1}
                  value={issue}
                  onChange={e => setIssue(e.target.value)}
                  placeholder="例如 12"
                />
              </label>
              <button type="submit" className="button primary" disabled={!instruction.trim() || busy}>
                {startSession.isPending ? '正在启动…' : '发送给 Coding Agent'}
              </button>
            </div>
          </form>

          {!!sessionsQuery.data?.items.length && (
            <div className="copilot-sessions" aria-label="最近会话">
              <span className="muted">最近任务：</span>
              {sessionsQuery.data.items.slice(0, 8).map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={`button small ${item.id === currentSessionId ? 'primary' : 'secondary'}`}
                  onClick={() => { setActiveId(item.id); setPrTitle(''); }}
                >
                  {item.instruction.slice(0, 18)}{item.instruction.length > 18 ? '…' : ''} · {STATE_LABELS[item.state]}
                </button>
              ))}
            </div>
          )}

          {detail && (
            <div className="copilot-session-detail" aria-live="polite">
              <div className="copilot-session-header">
                <div>
                  <strong>{STATE_LABELS[detail.state]}</strong>
                  <span className="muted">
                    {' '}· 目标分支 <code>{detail.base}</code> · 任务分支 <code>{detail.branch}</code>
                    {detail.issueNumber ? ` · Issue #${detail.issueNumber}` : ''}
                  </span>
                </div>
                {activeRun && detail.state !== 'publishing' && (
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={cancelSession.isPending}
                    onClick={() => cancelSession.mutate()}
                  >
                    取消任务
                  </button>
                )}
              </div>

              {detail.steps.length > 0 && (
                <details open={activeRun || detail.state === 'failed'} className="copilot-timeline-box">
                  <summary>执行步骤与实时进度（{detail.steps.length} 步）</summary>
                  <ol className="copilot-timeline">
                    {detail.steps.map(step => (
                      <li key={step.id} data-kind={step.kind}>
                        <strong>{step.title}</strong>
                        {step.detail && <span>{step.detail}</span>}
                      </li>
                    ))}
                  </ol>
                </details>
              )}

              {detail.messages.length > 0 && (
                <div className="copilot-messages">
                  {detail.messages.map((msg, idx) => (
                    <div key={`${msg.at}:${idx}`} className={`copilot-msg copilot-msg-${msg.role}`}>
                      <span className="copilot-msg-role">{msg.role === 'user' ? '你' : 'Coding Agent'}</span>
                      <div className="collab-markdown">
                        <AssistantMarkdown>{msg.text}</AssistantMarkdown>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {detail.verification && (
                <p className="collab-notice" role="status">
                  <strong>验证状态（{detail.verification.profile}）：</strong>{detail.verification.message}
                  {detail.verification.output && <pre className="copilot-verify-output">{detail.verification.output}</pre>}
                </p>
              )}

              {detail.error && <p className="inline-error" role="alert">{detail.error}</p>}

              {detail.changes.length > 0 && (
                <div className="copilot-changes">
                  <h4>代码改动预览（{detail.changes.length} 个文件）</h4>
                  {detail.changes.map(change => (
                    <details className="collab-card" key={change.path} open>
                      <summary className="copilot-change-summary">
                        <strong>{change.path}</strong>
                        <span className="copilot-diff-stats">
                          {change.before === null ? '新增' : change.after === null ? '删除' : '修改'} · +{change.added} / -{change.removed}
                        </span>
                      </summary>
                      <div className="agent-diff">
                        <div>
                          <h4>− 修改前</h4>
                          <pre tabIndex={0}>{change.before ?? '（文件不存在）'}</pre>
                        </div>
                        <div>
                          <h4>+ 修改后</h4>
                          <pre tabIndex={0}>{change.after ?? '（删除文件）'}</pre>
                        </div>
                      </div>
                    </details>
                  ))}
                </div>
              )}

              {['ready', 'failed'].includes(detail.state) && (
                <form
                  className="copilot-followup-form"
                  onSubmit={e => {
                    e.preventDefault();
                    sendFollowUp.mutate();
                  }}
                >
                  <input
                    type="text"
                    aria-label="继续追问或微调要求"
                    maxLength={2000}
                    value={followUp}
                    onChange={e => setFollowUp(e.target.value)}
                    placeholder="需要微调？输入追问指令（例如：再补一下空值判断并简化变量名）"
                  />
                  <button type="submit" className="button secondary" disabled={!followUp.trim() || busy}>
                    {sendFollowUp.isPending ? '发送中…' : '继续修改'}
                  </button>
                </form>
              )}

              {detail.state === 'ready' && detail.changes.length > 0 && (
                <div className="copilot-publish-bar">
                  <label>
                    PR 标题（可选）
                    <input
                      type="text"
                      aria-label="PR 标题"
                      maxLength={180}
                      value={prTitle}
                      onChange={e => setPrTitle(e.target.value)}
                      placeholder={`[Copilot] ${detail.instruction.slice(0, 60)}`}
                    />
                  </label>
                  <button
                    type="button"
                    className="button primary"
                    disabled={busy}
                    onClick={() => publishSession.mutate()}
                  >
                    {publishSession.isPending ? '正在创建分支与 PR…' : '一键创建分支并提交 PR'}
                  </button>
                  <small className="muted">只推送到独立分支 <code>{detail.branch}</code> 并创建 PR，不会直接修改默认分支。</small>
                </div>
              )}

              {detail.pullNumber && (
                <div className="collab-actions">
                  <Link className="button primary" to={`/repo/${activeRepo.id}/pulls/${detail.pullNumber}`}>
                    查看 PR #{detail.pullNumber}
                  </Link>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {error && <p className="inline-error" role="alert">{error instanceof Error ? error.message : '操作失败，请重试'}</p>}
    </section>
  );
}
