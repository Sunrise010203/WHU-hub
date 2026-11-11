import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Code2, GitBranch, GitCommitHorizontal, GitFork, GitPullRequest, MessageSquare, Package, ShieldCheck, Upload, Users } from 'lucide-react';
import type { Comment, Commit, DiffResponse, Discussion, MeResponse, Member, PageResult, PullRequest, RepoInput, Repository, RepoSettings, Review, MergeGate } from '../shared/contracts';
import SecurityPage, { PullChecks } from './Security';
import CodingAgent from './CodingAgent';
import CollaborationAssistant from './CollaborationAssistant';
import AssistantMarkdown from './AssistantMarkdown';
import WebUpload from './WebUpload';
import RepositoryRefs from './RepositoryRefs';
import ForkCollaboration, { CrossForkPullTools } from './ForkCollaboration';
import { emptyMetadata, IssueMetadataFields, IssueMetadataPanel, PendingIssueCreation, useCreateIssue, type MetadataDraft } from './IssueMetadata';
import PagesSettings from './PagesSettings';
import RepositoryReleases from './RepositoryReleases';
import RepositoryArchive, { ArchivedNotice } from './RepositoryArchive';
import RepositoryLifecycle from './RepositoryLifecycle';
import RepositoryMilestones from './RepositoryMilestones';
import { useDisplayMode } from './DisplayMode';
import { IssueSubscriptionControl, RepositoryWatch } from './Subscriptions';
import { useNextStep } from './NextStep';
import { API, request } from './api';
import './collaboration.css';

const stamp = (value: string) => value ? new Date(value).toLocaleString('zh-CN') : '—';
const roleName = { read: '只读', write: '写入', admin: '管理员' };
function Failure({ error }: { error: unknown }) { return error ? <p className="inline-error" role="alert">{error instanceof Error ? error.message : '操作失败，请重试。'}</p> : null; }
function Wait() { return <p className="loading" role="status">正在读取协作数据…</p>; }
function Pages({ page, hasMore, change }: { page: number; hasMore: boolean; change: (page: number) => void }) {
  return <div className="pagination"><button className="button secondary" disabled={page <= 1} onClick={() => change(page - 1)}>上一页</button><span>第 {page} 页</span><button className="button secondary" disabled={!hasMore} onClick={() => change(page + 1)}>下一页</button></div>;
}
function Markdown({ children }: { children: string }) { return <div className="collab-markdown"><AssistantMarkdown>{children || '暂无说明。'}</AssistantMarkdown></div>; }
function useRead<T>(me: MeResponse, path: string, enabled = true) {
  return useQuery({ queryKey: ['collaboration', me.user!.id, path], queryFn: ({ signal }) => request<T>(`${API}${path}`, signal), enabled });
}
function useWrite<T, R = unknown>(me: MeResponse, path: string, method: string, success?: (value: R) => void) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (payload: T) => request<R>(`${API}${path}`, undefined, { method, headers: { 'X-CSRF-Token': me.csrfToken, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) }), retry: false,
    onSuccess: value => {
      // All repository-derived views must refresh after a successful server write.
      for (const key of ['collaboration', 'workspace', 'repos', 'repo', 'tree', 'file']) void client.invalidateQueries({ queryKey: [key] });
      success?.(value);
    }
  });
}
export function RepositoryNav({ repo }: { repo: Repository }) {
  const root = `/repo/${repo.id}`, { mode } = useDisplayMode(), location = useLocation();
  const items = [
    { to: root, label: '代码', icon: Code2, end: true },
    ...(repo.permissions.write && !repo.archived ? [{ to: `${root}/upload`, label: '上传代码', icon: Upload }] : []),
    { to: `${root}/issues`, label: '问题讨论', icon: MessageSquare },
    { to: `${root}/pulls`, label: '修改审核', icon: GitPullRequest },
    { to: `${root}/commits`, label: '提交历史', icon: GitCommitHorizontal },
    { to: `${root}/refs`, label: '分支与标签', icon: GitBranch },
    { to: `${root}/forks`, label: 'Fork 协作', icon: GitFork },
    { to: `${root}/releases`, label: '版本发布', icon: Package },
    { to: `${root}/milestones`, label: '里程碑', icon: GitCommitHorizontal },
    { to: `${root}/lifecycle`, label: '模板与所有权', icon: Users },
    { to: `${root}/builds`, label: '构建诊断', icon: ShieldCheck },
    { to: `${root}/security`, label: '安全与自动化', icon: ShieldCheck },
    ...(repo.permissions.write && !repo.archived ? [{ to: `${root}/agent`, label: 'Coding Agent', icon: Code2 }] : []),
    ...(repo.permissions.admin ? [{ to: `${root}/members`, label: '成员管理', icon: Users }, { to: `${root}/settings`, label: '项目设置', icon: ShieldCheck }] : [])
  ];
  const terms: Record<string, string> = { '代码': 'Code', '上传代码': 'Upload files', '问题讨论': 'Issues', '修改审核': 'Pull Requests', '提交历史': 'Commits' };
  const render = ({ to, label, icon: Icon, end }: typeof items[number]) => <NavLink key={to} to={to} end={end} title={mode === 'professional' && terms[label] ? `${label} · ${terms[label]}` : undefined} className={({ isActive }) => isActive ? 'selected' : 'repo-nav-button'} onClick={event => { const details = event.currentTarget.closest('details'); if (details) details.open = false; }}><Icon size={16} />{label}</NavLink>;
  const main = items.filter(item => [root, `${root}/upload`, `${root}/issues`, `${root}/pulls`].includes(item.to));
  const more = items.filter(item => !main.includes(item)), current = more.find(item => location.pathname.startsWith(item.to));
  return <nav className={`repository-nav ${mode === 'light' ? 'repository-nav-light' : ''}`} aria-label="项目导航">{mode === 'professional' ? items.map(render) : <>{main.map(render)}<details className="repo-nav-more" onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}><summary>{current ? `更多 · ${current.label}` : '更多'}</summary><div className="repo-more-links">{more.map(render)}</div></details></>}</nav>;
}
function RepoFields({ value, change, visibilityLocked = false }: { value: RepoInput; change: (input: RepoInput) => void; visibilityLocked?: boolean }) {
  return <><label>项目名称<input aria-label="项目名称" required pattern={'[a-zA-Z0-9][a-zA-Z0-9._\\-]*'} maxLength={100} value={value.name} onChange={e => change({ ...value, name: e.target.value })} /><small>使用英文字母、数字、点、短横线或下划线。</small></label><label>项目说明<textarea maxLength={2000} rows={3} value={value.description} onChange={e => change({ ...value, description: e.target.value })} /></label><label>可见范围<select disabled={visibilityLocked || value.scenario === 'coursework'} value={value.visibility} onChange={e => change({ ...value, visibility: e.target.value as RepoInput['visibility'] })}><option value="private">成员可见（默认）</option><option value="campus">全校可见</option></select></label>{value.visibility === 'campus' && <p className="collab-notice">全校可见要求 Gitea 开启强制登录；分享前请检查代码、讨论及提交历史中的敏感信息。</p>}</>;
}
export function CreateRepository({ me }: { me: MeResponse }) {
  const navigate = useNavigate(), [input, setInput] = useState<RepoInput>({ name: '', description: '', visibility: 'private', scenario: 'personal' });
  const nextStep = useNextStep();
  const action = useWrite<RepoInput, Repository>(me, '/repos', 'POST', repo => { navigate(`/repo/${repo.id}`); nextStep.offer({ title: '项目已创建', summary: me.mode === 'demo' ? '这是示例项目，可练习上传和核对差异；不会创建真实 Git 提交。' : `项目 ${repo.name} 已保存。`, next: '上传第一份文件，核对内容后提交给同伴审核。平台会为你管理审核分支。', primary: { label: '上传第一份文件', to: `/repo/${repo.id}/upload` } }); });
  return <section className="collaboration"><div className="page-heading"><div><div className="eyebrow">从一个想法开始</div><h1>创建项目</h1><p>创建在你的个人账号下，并初始化 README 与 main 分支。</p></div></div><DemoNote me={me} /><p className="admin-footnote">已有 Git 项目？<Link to="/project-tools">导入公开项目</Link>。从模板创建可在模板项目的「更多 → 模板与所有权」中操作。</p><form className="collab-form" onSubmit={e => { e.preventDefault(); action.mutate(input); }}><label>项目场景<select value={input.scenario} onChange={event => { const scenario = event.target.value as RepoInput['scenario']; setInput({ ...input, scenario, visibility: scenario === 'coursework' ? 'private' : input.visibility }); }}><option value="personal">个人项目</option><option value="coursework">课程作业</option><option value="research">科研项目</option><option value="open-source">开源分享</option></select></label>{input.scenario === 'coursework' && <p className="collab-notice">课程作业仅成员可见，服务端会阻止改为公开。</p>}<RepoFields value={input} change={setInput} /><Failure error={action.error} /><div className="collab-actions"><button className="button primary" disabled={action.isPending}>{action.isPending ? '正在创建…' : '创建项目'}</button><Link to="/projects" className="button secondary">取消</Link></div></form></section>;
}
function DemoNote({ me }: { me: MeResponse }) { return me.mode === 'demo' ? <p className="collab-notice">演示协作：数据仅保存在本次服务内存中，重启后清空；合并仅模拟示例分支，不执行真实 Git 操作。</p> : null; }
export function CollaborationPage({ me }: { me: MeResponse }) {
  const { id = '', section = '', '*': rest = '' } = useParams();
  const repo = useQuery({ queryKey: ['repo', me.user!.id, id], queryFn: ({ signal }) => request<Repository>(`${API}/repos/${id}`, signal) });
  if (repo.isPending) return <Wait />;
  if (repo.error) return <Failure error={repo.error} />;
  const data = repo.data;
  return <section className="collaboration"><Link to="/projects" className="back-link">← 返回项目</Link><div className="repository-heading"><div><div className="repo-owner">{data.owner}</div><h1>{data.name}</h1></div><div className="repo-heading-actions"><span className={`visibility ${data.visibility}`}>{data.visibility === 'private' ? '成员可见' : '全校可见'}</span><RepositoryWatch key={`${me.user!.id}:${data.id}`} me={me} repo={data} /></div></div><p className="repo-description">{data.description}</p><RepositoryNav repo={data} /><ArchivedNotice repo={data} /><DemoNote me={me} /><CollaborationContent key={`${id}:${section}:${rest}`} me={me} repo={data} section={section} rest={rest} /></section>;
}
function CollaborationContent({ me, repo, section, rest }: { me: MeResponse; repo: Repository; section: string; rest: string }) {
  if (section === 'lifecycle') return <RepositoryLifecycle key={`${me.user!.id}:${repo.id}`} me={me} repo={repo} />;
  if (section === 'milestones') return <RepositoryMilestones key={`${me.user!.id}:${repo.id}`} me={me} repo={repo} />;
  if (section === 'releases') return <RepositoryReleases key={`${me.user!.id}:${repo.id}:${rest}`} me={me} repo={repo} rest={rest} />;
  if (repo.archived && (section === 'pulls' || section === 'agent' || section === 'issues' && rest === 'new')) return <><p className="collab-notice">归档期间不新增协作。审核详情可能暂时不可读取，请取消归档后核对已有记录。</p></>;
  if (section === 'upload') return <WebUpload me={me} repo={repo} />;
  if (section === 'agent') return <CodingAgent me={me} repo={repo} />;
  if (section === 'settings' || section === 'members') {
    if (!repo.permissions.admin) return <p role="alert">此页面需要项目管理员权限。</p>;
    return section === 'settings' ? <><nav className="pages-settings-nav" aria-label="项目设置分类"><NavLink to={`/repo/${repo.id}/settings`} end>常规</NavLink><NavLink to={`/repo/${repo.id}/settings/pages`}>Pages</NavLink></nav>{rest === 'pages' ? <PagesSettings me={me} repo={repo} /> : <><Settings me={me} repo={repo} /><RepositoryArchive key={`${me.user!.id}:${repo.id}`} me={me} repo={repo} /></>}</> : <Members me={me} repo={repo} />;
  }
  if (section === 'security') return <SecurityPage me={me} repo={repo} />;
  if (section === 'builds') return <><h2>构建日志诊断</h2><p className="collab-notice">打开右上角 AI 助手，提供已有日志或读取 Gitea Actions 日志。此页面不触发构建，不模拟 CI 记录，也不自动修复代码。</p><CollaborationAssistant me={me} repo={repo} /></>;
  if (section === 'commits') return <History me={me} repo={repo} />;
  if (section === 'refs') return <RepositoryRefs key={`${me.user!.id}:${repo.id}`} me={me} repo={repo} />;
  if (section === 'forks') return <ForkCollaboration key={`${me.user!.id}:${repo.id}`} me={me} repo={repo} />;
  if (section !== 'issues' && section !== 'pulls') return <p role="alert">页面不存在。</p>;
  if (rest === 'new') return <NewDiscussion key={`${me.user!.id}:${repo.id}:${section}`} me={me} repo={repo} kind={section} />;
  if (rest) return /^[1-9]\d*$/.test(rest) ? <DiscussionDetail key={`${me.user!.id}:${repo.id}:${section}:${rest}`} me={me} repo={repo} kind={section} number={Number(rest)} /> : <p role="alert">编号无效。</p>;
  return <DiscussionList me={me} repo={repo} kind={section} />;
}
type Context = { me: MeResponse; repo: Repository };
type DiscussionContext = Context & { kind: 'issues' | 'pulls' };
function Settings({ me, repo }: Context) {
  return repo.archived ? <p className="collab-notice">项目已归档，常规设置暂停修改。可在下方单独取消归档。</p> : <EditableSettings me={me} repo={repo} />;
}
function EditableSettings({ me, repo }: Context) {
  const [input, setInput] = useState<RepoSettings>({ name: repo.name, description: repo.description, visibility: repo.visibility, defaultBranch: repo.defaultBranch });
  const [saved, setSaved] = useState(false), [confirmed, setConfirmed] = useState(false);
  const branches = useRead<{ items: string[] }>(me, `/repos/${repo.id}/branches`);
  const action = useWrite<RepoSettings>(me, `/repos/${repo.id}/settings`, 'PATCH', () => setSaved(true));
  return <><h2>项目设置</h2><form className="collab-form" onSubmit={e => { e.preventDefault(); setSaved(false); action.mutate(input); }}><RepoFields visibilityLocked={repo.topics.includes('luojia-scenario-coursework')} value={input} change={value => { setInput({ ...input, ...value }); setSaved(false); setConfirmed(false); }} /><label>默认分支<select value={input.defaultBranch} onChange={e => { setInput({ ...input, defaultBranch: e.target.value }); setSaved(false); }}>{(branches.data?.items.length ? branches.data.items : [repo.defaultBranch]).map(x => <option key={x}>{x}</option>)}</select></label><Failure error={branches.error} />{input.visibility !== repo.visibility && <label className="collab-checkbox"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} required />我确认变更项目的分享范围</label>}<Failure error={action.error} />{saved && <p role="status">设置已保存。</p>}<button className="button primary" disabled={action.isPending || (input.visibility !== repo.visibility && !confirmed)}>保存设置</button></form></>;
}
function Members({ me, repo }: Context) {
  const [page, setPage] = useState(1), [login, setLogin] = useState(''), [permission, setPermission] = useState<Member['permission']>('read');
  const data = useRead<PageResult<Member>>(me, `/repos/${repo.id}/members?page=${page}`);
  const action = useWrite<{ permission: Member['permission'] }>(me, `/repos/${repo.id}/members/${encodeURIComponent(login)}`, 'PUT', () => setLogin(''));
  return <><h2>成员管理</h2><p className="muted">管理直接协作者；组织团队继承的权限请在 Gitea 管理。所有者权限不可在此修改。</p>{data.isPending ? <Wait /> : data.error ? <Failure error={data.error} /> : <><div className="collab-list">{data.data.items.map(member => <MemberRow key={member.user.id} me={me} repo={repo} member={member} />)}{!data.data.items.length && <p>暂无直接协作者。</p>}</div><Pages page={page} hasMore={data.data.hasMore} change={setPage} /></>}<h3>添加或更新成员</h3><form className="collab-form" onSubmit={e => { e.preventDefault(); action.mutate({ permission }); }}><label>成员用户名<input required maxLength={100} pattern={'[a-zA-Z0-9][a-zA-Z0-9._\\-]*'} value={login} onChange={e => setLogin(e.target.value)} /></label><label>成员权限<select value={permission} onChange={e => setPermission(e.target.value as Member['permission'])}>{Object.entries(roleName).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>{permission === 'admin' && <p className="collab-notice">管理员能修改项目设置和管理其他成员，请谨慎授权。</p>}<Failure error={action.error} /><button className="button primary" disabled={action.isPending}>保存成员权限</button></form></>;
}
function MemberRow({ me, repo, member }: Context & { member: Member }) {
  const [confirm, setConfirm] = useState(false);
  const action = useWrite<undefined>(me, `/repos/${repo.id}/members/${encodeURIComponent(member.user.login)}`, 'DELETE');
  return <div className="collab-row"><span><strong>{member.user.name}</strong> <small>@{member.user.login} · {roleName[member.permission]}{member.owner ? ' · 所有者' : ''}</small><Failure error={action.error} /></span>{!member.owner && <div className="collab-actions">{confirm ? <><button className="button secondary" disabled={action.isPending} onClick={() => action.mutate(undefined)}>确认移除</button><button className="text-link" onClick={() => setConfirm(false)}>取消</button></> : <button className="text-link" onClick={() => setConfirm(true)}>移除成员</button>}</div>}</div>;
}
function DiscussionList({ me, repo, kind }: DiscussionContext) {
  const [params, setParams] = useSearchParams(); const state = ['open', 'closed', 'all'].includes(params.get('state') || '') ? params.get('state')! : 'open';
  const page = Math.max(1, Number(params.get('page')) || 1), root = `/repos/${repo.id}/${kind}`;
  const data = useRead<PageResult<Discussion | PullRequest>>(me, `${root}?state=${state}&page=${page}`), isPull = kind === 'pulls';
  return <><div className="collab-toolbar"><h2>{isPull ? '修改审核' : '问题讨论'}</h2>{(!isPull || repo.permissions.write) && <Link className="button primary" to={`/repo/${repo.id}/${kind}/new`}>{isPull ? '创建 PR' : '新建 Issue'}</Link>}</div><label className="collab-filter">状态<select value={state} onChange={e => setParams({ state: e.target.value })}><option value="open">进行中</option><option value="closed">已关闭 / 已合并</option><option value="all">全部</option></select></label>{data.isPending ? <Wait /> : data.error ? <Failure error={data.error} /> : <><div className="collab-list">{data.data.items.map(item => <Link className="collab-row" key={item.number} to={`/repo/${repo.id}/${kind}/${item.number}`}><span><strong>{item.title}</strong><small>#{item.number} · {item.author.name} · {stamp(item.createdAt)}</small></span><State item={item} /></Link>)}{!data.data.items.length && <p className="collab-empty">当前状态下暂无{isPull ? '修改审核' : '问题'}。</p>}</div><Pages page={page} hasMore={data.data.hasMore} change={next => setParams({ state, page: String(next) })} /></>}</>;
}
function Composer({ value, change, label = '正文' }: { value: string; change: (value: string) => void; label?: string }) {
  const [preview, setPreview] = useState(false);
  return <div className="collab-composer"><div className="collab-actions"><button type="button" className="text-link" onClick={() => setPreview(!preview)}>{preview ? '继续编辑' : '预览 Markdown'}</button><small>支持 Markdown，原始 HTML 和远程图片不会加载</small></div>{preview ? <Markdown>{value}</Markdown> : <label>{label}<textarea rows={7} maxLength={10000} value={value} onChange={e => change(e.target.value)} /></label>}</div>;
}
function NewDiscussion({ me, repo, kind }: DiscussionContext) {
  const [params] = useSearchParams(), { mode } = useDisplayMode();
  const navigate = useNavigate(), [title, setTitle] = useState(params.get('title')?.slice(0, 200) || ''), [body, setBody] = useState(''), [base, setBase] = useState(params.get('base') || repo.defaultBranch), [head, setHead] = useState(params.get('head') || '');
  const [metadata, setMetadata] = useState<MetadataDraft>(emptyMetadata), [metadataOpen, setMetadataOpen] = useState(mode === 'professional');
  const isPull = kind === 'pulls', branches = useRead<{ items: string[] }>(me, `/repos/${repo.id}/branches`, isPull), issue = useCreateIssue(me, repo);
  const action = useWrite<{ title: string; body: string; base?: string; head?: string }, Discussion>(me, `/repos/${repo.id}/${kind}`, 'POST', item => navigate(`/repo/${repo.id}/${kind}/${item.number}`));
  const busy = isPull ? action.isPending : issue.busy || issue.pending;
  if (isPull && !repo.permissions.write) return <p role="alert">创建 PR 需要项目写入权限。</p>;
  return <><h2>{isPull ? '创建 PR' : '新建 Issue'}</h2>{!isPull && <PendingIssueCreation me={me} repo={repo} operation={issue} />}
    <form className="collab-form wide" onSubmit={event => { event.preventDefault(); if (isPull) action.mutate({ title, body, base, head }); else void issue.submit(title, body, metadata); }}><fieldset className="issue-composer-fields" disabled={busy}>
    {isPull && <><p className="muted">选择已推送或通过网页修改创建的分支，核对后提交审核。</p><div className="collab-branches"><label>目标分支<select required value={base} onChange={event => setBase(event.target.value)}>{(branches.data?.items || [base]).map(x => <option key={x}>{x}</option>)}</select></label><span>←</span><label>来源分支<select required value={head} onChange={event => setHead(event.target.value)}><option value="">请选择分支</option>{branches.data?.items.filter(x => x !== base).map(x => <option key={x}>{x}</option>)}</select></label></div><Failure error={branches.error} /></>}
    <label>标题<input required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></label><Composer value={body} change={setBody} />
    {!isPull && <details className="new-issue-metadata" open={metadataOpen} onToggle={event => setMetadataOpen(event.currentTarget.open)}><summary>标签、负责人和里程碑（可选）</summary>{metadataOpen && (repo.permissions.write && !repo.archived ? <IssueMetadataFields me={me} repo={repo} draft={metadata} change={setMetadata} disabled={busy} /> : <p className="metadata-hint">问题创建后，可请项目负责人设置这些属性。</p>)}</details>}
    {isPull ? <Failure error={action.error} /> : issue.error && <p className="inline-error" role="alert">{issue.error}</p>}<div className="collab-actions"><button className="button primary" disabled={busy || isPull && (!head || base === head || !branches.data?.items.includes(head) || !branches.data.items.includes(base))}>{busy ? '正在创建…' : isPull ? '提交 PR' : '提交 Issue'}</button><Link className="button secondary" to={`/repo/${repo.id}/${kind}`}>取消</Link></div>
    </fieldset></form></>;
}

function State({ item }: { item: Discussion | PullRequest }) { return <span className={`collab-state ${item.state}`}>{'merged' in item && item.merged ? '已合并' : item.state === 'open' ? '进行中' : '已关闭'}</span>; }
function DiscussionDetail({ me, repo, kind, number }: DiscussionContext & { number: number }) {
  const path = `/repos/${repo.id}/${kind}/${number}`, data = useRead<Discussion | PullRequest>(me, path);
  const action = useWrite<{ state: string }>(me, path, 'PATCH');
  if (data.isPending) return <Wait />;
  if (data.error) return <Failure error={data.error} />;
  const item = data.data, pr = 'headSha' in item ? item : null, cross = !!pr && pr.headRepoId !== pr.baseRepoId;
  return <>{!cross && <CollaborationAssistant key={`${item.number}:${item.updatedAt}:${pr?.headSha}:${pr?.baseSha}`} me={me} repo={repo} item={item} />}<Link className="back-link" to={`/repo/${repo.id}/${kind}`}>← 返回列表</Link><div className="collab-toolbar"><h2>{item.title} <span className="muted">#{item.number}</span></h2><State item={item} /></div><p className="muted">{item.author.name} · {stamp(item.createdAt)}</p>{pr && <p className="collab-notice"><strong>{pr.head}</strong> → <strong>{pr.base}</strong> · <code>{pr.headSha.slice(0, 12)}</code></p>}<article className="collab-card"><Markdown>{item.body}</Markdown></article>{!pr && <><IssueSubscriptionControl key={`${me.user!.id}:${repo.id}:${number}`} me={me} repo={repo} number={number} /><IssueMetadataPanel me={me} repo={repo} number={number} /></>}{(!cross && !pr?.merged && (repo.permissions.write || item.author.id === me.user!.id)) && <div className="collab-actions"><button className="button secondary" disabled={action.isPending} onClick={() => action.mutate({ state: item.state === 'open' ? 'closed' : 'open' })}>{item.state === 'open' ? '关闭' : '重新打开'}{pr ? ' PR' : ' Issue'}</button><Failure error={action.error} /></div>}<Comments me={me} path={path} />{pr && (cross ? <CrossForkPullTools key={`${pr.headRepoId}:${pr.headSha}:${pr.baseSha}:${pr.state}:${pr.merged}`} me={me} repo={repo} pr={pr} /> : <PullTools key={`${pr.headSha}:${pr.baseSha}:${pr.state}:${pr.merged}`} me={me} repo={repo} pr={pr} />)}</>;
}
function Comments({ me, path }: { me: MeResponse; path: string }) {
  const [page, setPage] = useState(1), [body, setBody] = useState('');
  const data = useRead<PageResult<Comment>>(me, `${path}/comments?page=${page}`);
  const action = useWrite<{ body: string }>(me, `${path}/comments`, 'POST', () => setBody(''));
  return <section className="collab-section"><h3>讨论</h3>{data.isPending ? <Wait /> : data.error ? <Failure error={data.error} /> : <><div className="collab-comments">{data.data.items.map(item => <article className="collab-card" key={item.id}><header>{item.author.name} <small>{stamp(item.createdAt)}</small></header><Markdown>{item.body}</Markdown></article>)}{!data.data.items.length && <p className="muted">暂无评论，来分享你的想法。</p>}</div><Pages page={page} hasMore={data.data.hasMore} change={setPage} /></>}<form className="collab-form wide" onSubmit={e => { e.preventDefault(); action.mutate({ body }); }}><Composer label="评论内容" value={body} change={setBody} /><Failure error={action.error} /><button className="button primary" disabled={action.isPending || !body.trim()}>发表评论</button></form></section>;
}
function PullTools({ me, repo, pr }: Context & { pr: PullRequest }) {
  const path = `/repos/${repo.id}/pulls/${pr.number}`, [event, setEvent] = useState('COMMENT'), [body, setBody] = useState(''), [reviewPage, setReviewPage] = useState(1), [method, setMethod] = useState('merge'), [confirm, setConfirm] = useState(false);
  const diff = useRead<DiffResponse>(me, `${path}/diff?head=${encodeURIComponent(pr.headSha)}&base=${encodeURIComponent(pr.baseSha)}`), reviews = useRead<PageResult<Review>>(me, `${path}/reviews?page=${reviewPage}`);
  const review = useWrite<{ event: string; body: string; commit: string }>(me, `${path}/reviews`, 'POST', () => setBody(''));
  const merge = useWrite<{ method: string; head: string }>(me, `${path}/merge`, 'POST');
  const gate = useQuery({ queryKey: ['collaboration', me.user!.id, 'gate', repo.id, pr.headSha, pr.base], refetchInterval: 10000, queryFn: ({ signal }) => request<MergeGate>(`${API}/repos/${repo.id}/security/gate?${new URLSearchParams({ commit: pr.headSha, branch: pr.base })}`, signal) });
  return <>{gate.error ? <Failure error={gate.error} /> : gate.data ? <PullChecks gate={gate.data} repoId={repo.id} /> : <p role="status">正在核对提交检查…</p>}<section className="collab-section"><h3>文件差异</h3><p className="muted">统一 Diff · 删除行以 − 表示，新增行以 + 表示。过大差异会明确报错而非静默截断。</p>{diff.isPending ? <Wait /> : diff.error ? <Failure error={diff.error} /> : diff.data.text ? <pre id="pr-diff" className="collab-diff" tabIndex={0} aria-label="PR 文件差异">{diff.data.text.split('\n').map((line, i) => <span key={i} className={line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : line.startsWith('@@') ? 'hunk' : ''}>{line}{'\n'}</span>)}</pre> : <p>无可显示的文本差异。</p>}</section><section className="collab-section"><h3>审核记录</h3>{reviews.isPending ? <Wait /> : reviews.error ? <Failure error={reviews.error} /> : <>{reviews.data.items.map(item => <article className="collab-card" key={item.id}><header>{item.author.name} · {({ APPROVED: '批准', REQUEST_CHANGES: '请求修改', COMMENT: '评论' } as Record<string, string>)[item.state] || item.state}<small> · {item.commitSha.slice(0, 12)} · {stamp(item.createdAt)}</small></header><Markdown>{item.body}</Markdown></article>)}{!reviews.data.items.length && <p className="muted">暂无审核记录。</p>}<Pages page={reviewPage} hasMore={reviews.data.hasMore} change={setReviewPage} /></>}{me.mode === 'gitea' && <p role="status">门户暂不支持提交审核：原生服务可能同时发布未展示的行草稿。可继续下方普通讨论，或在原生代码服务核对全部草稿后审核；普通评论不等同批准。</p>}{me.mode === 'demo' && pr.state === 'open' && !pr.merged && <form className="collab-form wide" onSubmit={e => { e.preventDefault(); review.mutate({ event, body, commit: pr.headSha }); }}><label>审核结论<select value={event} onChange={e => setEvent(e.target.value)}><option value="COMMENT">仅评论</option>{pr.author.id !== me.user!.id && <><option value="APPROVED">批准</option><option value="REQUEST_CHANGES">请求修改</option></>}</select></label><Composer label="审核说明" value={body} change={setBody} /><Failure error={review.error} /><button className="button primary" disabled={review.isPending || (event !== 'APPROVED' && !body.trim())}>提交审核</button></form>}</section>{repo.permissions.write && pr.state === 'open' && !pr.merged && <section className="collab-section collab-card"><h3>合并修改</h3><p className="muted">{pr.mergeable === false ? '存在冲突或无法合并，请先解决冲突。' : pr.mergeable === null ? '可合并状态尚未确定，提交时由 Gitea 检查。' : '当前未发现合并冲突；最终仍须通过 Gitea 分支保护和检查。'}</p><form className="collab-form" onSubmit={e => { e.preventDefault(); merge.mutate({ method, head: pr.headSha }); }}><label>合并方式<select value={method} onChange={e => setMethod(e.target.value)}><option value="merge">Merge commit</option><option value="squash">Squash</option><option value="rebase">Rebase</option></select></label><label className="collab-checkbox"><input type="checkbox" required checked={confirm} onChange={e => setConfirm(e.target.checked)} />我已检查差异与审核结果，确认合并到 {pr.base}</label><Failure error={merge.error} /><button className="button primary" disabled={merge.isPending || !confirm || pr.mergeable === false || !!diff.error || diff.isPending || gate.isPending || !!gate.error || !!gate.data?.blocked}>确认合并 PR</button></form></section>}</>;
}
function History({ me, repo }: Context) {
  const [params, setParams] = useSearchParams(), ref = params.get('ref') || repo.defaultBranch, page = Math.max(1, Number(params.get('page')) || 1);
  const branches = useRead<{ items: string[] }>(me, `/repos/${repo.id}/branches`), data = useRead<PageResult<Commit>>(me, `/repos/${repo.id}/commits?${new URLSearchParams({ ref, page: String(page) })}`);
  return <><h2>提交历史</h2><label className="collab-filter">历史分支<select value={ref} onChange={e => setParams({ ref: e.target.value })}>{[...new Set([ref, ...(branches.data?.items || [])])].map(x => <option key={x}>{x}</option>)}</select></label><Failure error={branches.error} />{data.isPending ? <Wait /> : data.error ? <Failure error={data.error} /> : <><div className="collab-list">{data.data.items.map(item => <Link className="collab-row" key={item.sha} to={`/repo/${repo.id}?ref=${encodeURIComponent(item.sha)}`}><span><strong>{item.message.split('\n')[0]}</strong><small>{item.author} · {stamp(item.createdAt)}</small></span><code>{item.sha.slice(0, 12)}</code></Link>)}{!data.data.items.length && <p className="collab-empty">还没有提交记录。</p>}</div><Pages page={page} hasMore={data.data.hasMore} change={next => setParams({ ref, page: String(next) })} /></>}</>;
}
