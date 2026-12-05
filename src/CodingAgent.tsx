import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AgentInfo, AgentTask, AgentTaskSummary, MeResponse, Repository } from '../shared/contracts';
import { VSIX_RELEASE } from '../shared/vsix-release';
import { API, request } from './api';
import AssistantMarkdown from './AssistantMarkdown';
import CloudAgentPanel from './CloudAgentPanel';
import CopilotAgentPanel from './CopilotAgentPanel';
import './coding-agent.css';

const states: Record<AgentTask['state'], string> = { proposed: '待人工审核', verifying: '隔离验证中', verified: '验证通过，待发布确认', failed: '未通过验证', publishing: '正在发布', published: '已创建 PR', 'publish-uncertain': '发布结果待人工核对' };
export default function CodingAgent({ me, repo }: { me: MeResponse; repo: Repository }) {
  const [searchParams] = useSearchParams();
  const initialIssue = searchParams.get('issue') || '';
  return <>
    <h2>Coding Agent</h2>
    <p className="collab-notice">你可以直接在网页使用 <strong>在线 Coding Agent</strong>（自然语言描述需求、自动检索改代码、一键提 PR），也可以下载 <strong>VS Code 本机扩展（v{VSIX_RELEASE.version}）</strong> 在本地编辑器流畅改代码。</p>
    {!repo.permissions.write ? <p role="alert">需要项目写入权限。</p> : <>
      {me.collaborationFeatures?.copilotAgent && <CopilotAgentPanel key={`copilot:${repo.id}:${initialIssue}`} me={me} repo={repo} initialIssue={initialIssue} />}
      <LocalVsixCodingAgent me={me} repo={repo} />
      {me.collaborationFeatures?.cloudAgent && <CloudAgentPanel key={repo.id} me={me} repo={repo} />}
      <ManualCodingAgent me={me} repo={repo} hideWhenDisabled={!!me.collaborationFeatures?.copilotAgent} />
    </>}
  </>;
}

export function CodingAgentHub({ me }: { me: MeResponse }) {
  return <div className="collaboration">
    <Link to="/tools" className="back-link">← 全部功能</Link>
    <h1>Coding Agent</h1>
    <p className="collab-notice">在网页直接选仓对话改代码并一键提 PR，或下载 VS Code 扩展（v{VSIX_RELEASE.version}）在任意本机目录使用。</p>
    {me.collaborationFeatures?.copilotAgent && <CopilotAgentPanel key="copilot:hub" me={me} />}
    <LocalVsixCodingAgent me={me} />
    <section className="collab-section">
      <h3>关联网页项目（可选）</h3>
      <p className="muted">只有当你需要复制某个网页仓库的协作配对地址 / Git 克隆地址，或进入特定项目的 Coding Agent 页面时，才需要选择具体网页项目。</p>
      <div className="collab-actions">
        <Link className="button secondary" to="/tools?tool=agent">选择项目进入项目内 Coding Agent</Link>
      </div>
    </section>
  </div>;
}

function LocalVsixCodingAgent({ me, repo }: { me: MeResponse; repo?: Repository }) {
  const [copied, setCopied] = useState<'idle' | 'portal' | 'clone' | 'error'>('idle');
  const portalUrl = repo && typeof window !== 'undefined' ? `${window.location.origin}/repo/${repo.id}` : '';
  const cloneUrl = repo?.htmlUrl ? `${repo.htmlUrl}.git` : '';
  const signalsEnabled = !!me.collaborationFeatures?.vsixSignals;
  const workbenchEnabled = !!me.collaborationFeatures?.vsixWorkbench;
  const copyText = async (value: string, kind: 'portal' | 'clone') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
    } catch {
      setCopied('error');
    }
  };
  return <section className="collab-card vsix-agent-card" aria-labelledby="vsix-agent-heading">
    <header className="vsix-agent-header">
      <div>
        <h3 id="vsix-agent-heading">本机 Coding Agent（VS Code 扩展 v{VSIX_RELEASE.version}）</h3>
        <p className="muted">在本机 VS Code 中启用 <code>⚡ 流畅</code> Copilot Edits 自动写入与一键撤销：支持非 Git 目录、C++/Python/Java/JS/TS/Markdown、<code>#</code> 文件引用、快捷终端报错一键修复、<code>Ctrl+Shift+I</code> 行内编辑及珞珈代码浅/深色主题。</p>
      </div>
      <span className="vsix-agent-badge">已启用 · 本机运行</span>
    </header>
    <div className="collab-actions">
      <a className="button primary" href={VSIX_RELEASE.downloadPath} download={VSIX_RELEASE.filename}>下载 VS Code 扩展（v{VSIX_RELEASE.version}）</a>
      <Link className="button secondary" to="/help?topic=coding-agent">查看完整图文教程</Link>
      <Link className="button secondary" to="/help?topic=vscode-workbench">协作工作台联动说明</Link>
      {signalsEnabled && <Link className="button secondary" to="/workbench/connect">打开协作工作台配对</Link>}
    </div>
    <p className="vsix-agent-meta">
      <span>{VSIX_RELEASE.platform} · {VSIX_RELEASE.sizeLabel}</span>
      <span>SHA-256：<code className="agent-hash">{VSIX_RELEASE.sha256}</code></span>
    </p>
    <div className="vsix-agent-repo-tools">
      {repo && <div className="collab-actions">
        <button type="button" className="button secondary" onClick={() => void copyText(portalUrl, 'portal')}>复制当前项目地址（协作工作台配对用）</button>
        {cloneUrl && <button type="button" className="button secondary" onClick={() => void copyText(cloneUrl, 'clone')}>复制 Git 克隆地址</button>}
        {copied === 'portal' && <span className="muted" role="status">已复制项目地址</span>}
        {copied === 'clone' && <span className="muted" role="status">已复制克隆地址</span>}
        {copied === 'error' && <span className="muted" role="status">剪贴板不可用，请从浏览器地址栏或代码页复制。</span>}
      </div>}
      <p className="muted">
        当前门户联动状态：协作雷达 / 交付预检（<code>vsixSignals</code>）{signalsEnabled ? '已开启' : '未开启'} · 工作项交接（<code>vsixWorkbench</code>）{workbenchEnabled ? '已开启' : '未开启'}。即使门户协作信号未开启，本机 VS Code 扩展的 AI 改代码功能仍可独立完整使用。
      </p>
    </div>
    <ol className="vsix-agent-steps">
      <li>
        <strong>1. 下载并安装 VSIX</strong>
        <p>下载上方安装包，在 VS Code 扩展面板点击右上角 <code>...</code> →「从 VSIX 安装…」，或运行 <code>code --install-extension {VSIX_RELEASE.filename}</code>。</p>
      </li>
      <li>
        <strong>2. 配置模型与 API Key</strong>
        <p>打开左侧「珞珈代码」活动栏 → 点击右上角 ⚙️ 设置 → 填写 DeepSeek / OpenAI 兼容接口地址、模型名与个人 API Key（仅存本机 SecretStorage）。</p>
      </li>
      <li>
        <strong>3. 打开任意文件夹，流畅改代码</strong>
        <p>无需初始化 Git；输入需求或用 <code>#</code> 引用文件；默认 <code>⚡ 流畅</code> 模式会自动写入改动并弹出 Diff，核对后点「保留改动」或一键「撤销改动」。</p>
      </li>
      <li>
        <strong>4. 快捷终端与内联编辑</strong>
        <p>选中代码按 <code>Ctrl+Shift+I</code> 行内修改；点底部 <code>&gt;_</code> 快捷终端运行编译/测试，报错后一键发给 Agent 修复；需要团队协作信号时点顶部「工作台 ▾ → 连接项目」。</p>
      </li>
    </ol>
  </section>;
}

function ManualCodingAgent({ me, repo, hideWhenDisabled = false }: { me: MeResponse; repo: Repository; hideWhenDisabled?: boolean }) {
  const root = `${API}/repos/${repo.id}/agent`, client = useQueryClient();
  const [instruction, setInstruction] = useState(''), [paths, setPaths] = useState(''), [base, setBase] = useState(repo.defaultBranch), [issue, setIssue] = useState(''), [consent, setConsent] = useState(false), [selected, setSelected] = useState<AgentTask | null>(null);
  const info = useQuery({ queryKey: ['collaboration', me.user!.id, root, 'status'], queryFn: ({ signal }) => request<AgentInfo>(`${root}/status`, signal), enabled: repo.permissions.write });
  const tasks = useQuery({ queryKey: ['collaboration', me.user!.id, root, 'tasks'], queryFn: ({ signal }) => request<{ items: AgentTaskSummary[] }>(`${root}/tasks`, signal), enabled: !!info.data?.enabled });
  const load = useMutation({ mutationFn: (id: string) => request<AgentTask>(`${root}/tasks/${id}`), retry: false, onSuccess: setSelected });
  const branches = useQuery({ queryKey: ['collaboration', me.user!.id, repo.id, 'agent-branches'], queryFn: ({ signal }) => request<{ items: string[] }>(`${API}/repos/${repo.id}/branches`, signal), enabled: !!info.data?.enabled });
  const action = useMutation({ mutationFn: ({ path, body }: { path: string; body: unknown }) => request<AgentTask>(`${root}${path}`, undefined, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(body) }), retry: false, onSuccess: task => { setSelected(task); void client.invalidateQueries({ queryKey: ['collaboration', me.user!.id, root, 'tasks'] }); } });
  const error = info.error || tasks.error || branches.error || action.error || load.error;
  if (hideWhenDisabled && !info.data?.enabled) return null;
  return <section className="collab-section"><h3>网页服务端受控 Coding Agent（兼容入口）</h3>{info.isPending && <p role="status">正在检查服务端 Agent 配置…</p>}{info.data && !info.data.enabled && <p role="status">网页服务端 Coding Agent 尚未启用。管理员需配置模型、加密任务库和远程隔离服务；你可以直接使用上方 VS Code 本机 Coding Agent（v{VSIX_RELEASE.version}），只读 AI 助手不受影响。</p>}{info.data?.enabled && <><p className="muted">模型：{info.data.modelOrigin} · 隔离服务：{info.data.verifierOrigin || '未配置（禁止发布）'}</p><form className="collab-form wide" onSubmit={e => { e.preventDefault(); action.mutate({ path: '/tasks', body: { base, instruction, paths: paths.split('\n').map(p => p.trim()).filter(Boolean), consent, ...(issue ? { issue: Number(issue) } : {}) } }); }}><label>目标分支<select value={base} onChange={e => setBase(e.target.value)}>{[...new Set([base, ...(branches.data?.items || [])])].map(branch => <option key={branch}>{branch}</option>)}</select></label><label>任务说明<textarea required maxLength={2000} rows={3} value={instruction} onChange={e => setInstruction(e.target.value)} placeholder="描述一个小而明确的修改任务" /></label><label>允许修改的文件（每行一个，最多 8 个）<textarea required rows={3} value={paths} onChange={e => setPaths(e.target.value)} placeholder={'src/example.js\nsrc/example.test.js'} /></label><small>可新增或删除所选文本文件；密钥、CI、部署、脚本、锁文件与依赖清单不可修改。模型可能不修改全部所选文件。</small><label>关联 Issue 编号（可选）<input type="number" min="1" step="1" value={issue} onChange={e => setIssue(e.target.value)} /></label><label className="collab-checkbox"><input type="checkbox" required checked={consent} onChange={e => setConsent(e.target.checked)} />同意将任务、关联 Issue 和最多 80 个安全文本文件发送给已配置模型；敏感路径会排除，疑似凭据会拒绝发送</label><button className="button primary" disabled={!consent || action.isPending}>{action.isPending ? '正在处理…' : '生成修改提案'}</button></form><section className="collab-section"><h3>我的任务</h3><div className="collab-actions">{tasks.data?.items.map(task => <button className="button secondary" key={task.id} disabled={action.isPending} onClick={() => { load.mutate(task.id); action.reset(); }}>{task.instruction.slice(0, 24)} · {states[task.state]}</button>)}{!tasks.data?.items.length && <p className="muted">尚无任务。</p>}</div></section>{selected && <TaskReview key={`${selected.id}:${selected.digest}:${selected.state}`} task={selected} busy={action.isPending} verifier={info.data.verifier} repo={repo} act={(suffix, body) => action.mutate({ path: `/tasks/${selected.id}/${suffix}`, body })} />}</>}{error && <p className="inline-error" role="alert">{error instanceof Error ? error.message : '操作失败'}</p>}</section>;
}
function TaskReview({ task, busy, verifier, repo, act }: { task: AgentTask; busy: boolean; verifier: boolean; repo: Repository; act: (path: string, body: unknown) => void }) {
  const [approved, setApproved] = useState(false), [confirmed, setConfirmed] = useState(false);
  return <section className="collab-section"><h3>{states[task.state]}</h3><p>目标 {task.base} · 基线 <code>{task.baseSha.slice(0, 12)}</code></p><div className="collab-markdown"><AssistantMarkdown>{task.summary}</AssistantMarkdown></div><p className="muted">提案 SHA-256：<code className="agent-hash">{task.digest}</code></p>{task.changes.map(change => <details className="collab-card" key={change.path} open><summary><strong>{change.path}</strong> · {change.before === null ? '新增' : change.after === null ? '删除' : '修改'}</summary><div className="agent-diff"><div><h4>− 修改前</h4><pre tabIndex={0}>{change.before ?? '（文件不存在）'}</pre></div><div><h4>+ 修改后</h4><pre tabIndex={0}>{change.after ?? '（删除文件）'}</pre></div></div></details>)}{task.error && <p role="alert" className="inline-error">{task.error}</p>}{task.verification && <p role="status">{task.verification.message}</p>}{['proposed', 'failed'].includes(task.state) && <div className="collab-form"><label className="collab-checkbox"><input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} />我已审核以上全部差异，同意将修改后的安全文本快照发送给远程隔离主机执行 Node 测试</label><button className="button primary" disabled={busy || !approved || !verifier} onClick={() => act('verify', { digest: task.digest, approve: true, consent: true })}>确认并隔离验证</button>{!verifier && <p>未配置隔离主机，不会退回本机执行。</p>}</div>}{task.state === 'verified' && <div className="collab-form"><label className="collab-checkbox"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />确认将当前提案提交到新分支并创建 PR，不自动合并</label><button className="button primary" disabled={busy || !confirmed} onClick={() => act('publish', { digest: task.digest, confirm: true })}>创建新分支和 PR</button></div>}<p className="muted">任务分支：<code className="agent-hash">{task.branch}</code></p>{task.pullNumber && <Link className="button secondary" to={`/repo/${repo.id}/pulls/${task.pullNumber}`}>查看 PR #{task.pullNumber}</Link>}</section>;
}
