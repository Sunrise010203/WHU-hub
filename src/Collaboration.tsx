import { useEffect, useId, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Code2, GitBranch, GitCommitHorizontal, GitFork, GitPullRequest, Globe2, LockKeyhole, MessageSquare, Package, ShieldCheck, Upload, Users } from 'lucide-react';
import type { Comment, Commit, DiffResponse, Discussion, MeResponse, Member, PageResult, PullRequest, RepoInput, Repository, RepoSettings, Review, MergeGate } from '../shared/contracts';
import { REPOSITORY_COLLEGES, REPOSITORY_LICENSES, collegeLabel, licenseLabel, parseUserTopicsInput, repositoryCollege, visibleTopics } from '../shared/repository-catalog';
import SecurityPage, { PullChecks } from './Security';
import CodingAgent from './CodingAgent';
import VsixHandoff from './VsixHandoff';
import { CloudIssueLink } from './CloudAgentPanel';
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
import RepositoryProjects from './RepositoryProjects';
import ProjectWorkspace from './ProjectWorkspace';
import { useDisplayMode } from './DisplayMode';
import { IssueSubscriptionControl, RepositoryWatch } from './Subscriptions';
import RepositoryStar from './RepositoryStar';
import { RepoMetadataBadges } from './RepositoryCard';
import { useNextStep } from './NextStep';
import { API, ApiFailure, request } from './api';
import { FieldError, FormErrorSummary, focusField, projectDescriptionError, projectNameError } from './FormFeedback';
import { useDiscussionWrite, type DiscussionWrite } from './discussion-write';
import './collaboration.css';
import { TRIAL_SITE, TRIAL_DATA_RULE, ENVIRONMENT_HELP } from './environment';

const stamp = (value: string) => value ? new Date(value).toLocaleString('zh-CN') : '—';
const roleName = { read: '只读', write: '写入', admin: '管理员' };
function Failure({ error }: { error: unknown }) { return error ? <p className="inline-error" role="alert">{error instanceof Error ? error.message : '操作失败，请重试。'}</p> : null; }
function Wait() { return <p className="loading" role="status">正在读取协作数据…</p>; }
function Pages({ page, hasMore, change, busy = false }: { page: number; hasMore: boolean; change: (page: number) => void; busy?: boolean }) {
  return <div className="pagination"><button className="button secondary" disabled={busy || page <= 1} onClick={() => change(page - 1)}>上一页</button><span>第 {page} 页</span><button className="button secondary" disabled={busy || !hasMore} onClick={() => change(page + 1)}>下一页</button></div>;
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
export { RepositoryNav } from './RepositoryNav';
import { RepositoryNav } from './RepositoryNav';
import { PublicationReviewPage } from './PublicationReview';
function RepoFields({
  value,
  change,
  visibilityLocked = false,
  cards = false,
  nameId,
  nameError = '',
  descriptionId,
  descriptionError = '',
  descriptionRequired = false,
  showLicense = false,
  topicsText = '',
  onTopicsTextChange,
  topicsId,
  topicsError = '',
}: {
  value: RepoInput;
  change: (input: RepoInput) => void;
  visibilityLocked?: boolean;
  cards?: boolean;
  nameId?: string;
  nameError?: string;
  descriptionId?: string;
  descriptionError?: string;
  descriptionRequired?: boolean;
  showLicense?: boolean;
  topicsText?: string;
  onTopicsTextChange?: (next: string) => void;
  topicsId?: string;
  topicsError?: string;
}) {
  const scopeId = useId(), locked = visibilityLocked || value.scenario === 'coursework';
  return <>
    <label>项目名称<input id={nameId} aria-label="项目名称" required pattern={'[a-zA-Z0-9][a-zA-Z0-9._\\-]*'} maxLength={100} value={value.name} aria-invalid={!!nameError || undefined} aria-describedby={nameId ? nameError ? nameId + '-error' : nameId + '-hint' : undefined} onChange={e => change({ ...value, name: e.target.value })} /><FieldError id={nameId + '-error'} message={nameError} />{!nameError && <small id={nameId ? nameId + '-hint' : undefined}>以英文字母或数字开头，可包含点、短横线或下划线。</small>}</label>
    <label>项目说明{descriptionRequired && <small>（必填）</small>}<textarea id={descriptionId} aria-label="项目说明" required={descriptionRequired} maxLength={2000} rows={3} value={value.description} aria-invalid={!!descriptionError || undefined} aria-describedby={descriptionId ? descriptionError ? descriptionId + '-error' : descriptionRequired ? descriptionId + '-hint' : undefined : undefined} onChange={e => change({ ...value, description: e.target.value })} /><FieldError id={descriptionId ? descriptionId + '-error' : ''} message={descriptionError} />{!descriptionError && descriptionRequired && <small id={descriptionId ? descriptionId + '-hint' : undefined}>简要说明项目用途、研究内容或使用方式。</small>}</label>
    {showLicense && (
      <label>开源许可证
        <select aria-label="开源许可证" value={value.license || ''} onChange={e => change({ ...value, license: e.target.value })}>
          {REPOSITORY_LICENSES.map(item => <option key={item.value || 'none'} value={item.value}>{item.label}</option>)}
        </select>
        <small>选择许可证后将在仓库根目录自动生成 LICENSE 文件；也可以暂不选择。</small>
      </label>
    )}
    <label>所属学院
      <select aria-label="所属学院" value={value.college || ''} onChange={e => change({ ...value, college: e.target.value })}>
        {REPOSITORY_COLLEGES.map(item => <option key={item.value || 'none'} value={item.value}>{item.label}</option>)}
      </select>
    </label>
    {onTopicsTextChange && (
      <label>主题标签（可选）
        <input id={topicsId} aria-label="主题标签" maxLength={240} placeholder="如 python, ai-lab, graphics（小写字母/数字/短横线，逗号分隔）" value={topicsText} aria-invalid={!!topicsError || undefined} aria-describedby={topicsId ? topicsError ? topicsId + '-error' : topicsId + '-hint' : undefined} onChange={e => onTopicsTextChange(e.target.value)} />
        <FieldError id={topicsId ? topicsId + '-error' : ''} message={topicsError} />
        {!topicsError && <small id={topicsId ? topicsId + '-hint' : undefined}>用于校内分享筛选；多个标签用逗号或空格分隔。</small>}
      </label>
    )}
    {cards ? <fieldset className="repository-scope" disabled={locked}><legend>可见范围</legend><div className="repository-scope-options">
      <label className={value.visibility === 'private' ? 'scope-option selected' : 'scope-option'}><input type="radio" aria-label="成员可见" aria-describedby={`${scopeId}-private`} name={scopeId} value="private" checked={value.visibility === 'private'} onChange={() => change({ ...value, visibility: 'private' })} /><span><strong><LockKeyhole size={15} />成员可见 <small>默认</small></strong><span id={`${scopeId}-private`}>只有你和项目成员能读取代码、讨论与提交历史。</span></span></label>
      <label className={value.visibility === 'campus' ? 'scope-option selected' : 'scope-option'}><input type="radio" aria-label="全校可见" aria-describedby={`${scopeId}-campus`} name={scopeId} value="campus" checked={value.visibility === 'campus'} onChange={() => change({ ...value, visibility: 'campus' })} /><span><strong><Globe2 size={15} />全校可见</strong><span id={`${scopeId}-campus`}>登录的校内用户可读；写入仍需要项目权限。</span></span></label>
    </div></fieldset> : <label>可见范围<select disabled={locked} value={value.visibility} onChange={e => change({ ...value, visibility: e.target.value as RepoInput['visibility'] })}><option value="private">成员可见（默认）</option><option value="campus">全校可见</option></select></label>}
    {value.visibility === 'campus' && <p className="collab-notice">全校可见要求 Gitea 开启强制登录；分享前请检查代码、讨论及提交历史中的敏感信息。</p>}
  </>;
}
export function CreateRepository({ me }: { me: MeResponse }) {
  const navigate = useNavigate();
  const [input, setInput] = useState<RepoInput>({ name: '', description: '', visibility: 'private', scenario: 'personal', license: '', college: '' });
  const [topicsText, setTopicsText] = useState('');
  const nextStep = useNextStep();
  const nameId = useId(), descriptionId = useId(), topicsId = useId();
  const [nameError, setNameError] = useState(''), [descriptionError, setDescriptionError] = useState(''), [topicsError, setTopicsError] = useState('');
  const action = useWrite<RepoInput, Repository>(me, '/repos', 'POST', repo => {
    navigate(`/repo/${repo.id}`);
    nextStep.offer({
      title: '项目已创建',
      summary: me.mode === 'demo' ? '这是示例项目，可练习上传和核对差异；不会创建真实 Git 提交。' : `项目 ${repo.name} 已保存。`,
      next: '上传第一份文件，核对内容后提交给同伴审核。平台会为你管理审核分支。',
      primary: { label: '上传第一份文件', to: `/repo/${repo.id}/upload` },
      secondary: { label: '查看项目', to: `/repo/${repo.id}` },
      facts: [
        { label: '项目名称', value: `${repo.owner}/${repo.name}` },
        { label: '可见范围', value: repo.visibility === 'private' ? '成员可见' : repo.visibility === 'campus' ? '全校可见' : '暂未返回' },
        { label: '默认分支', value: repo.defaultBranch || '暂未返回' },
        ...(repo.license ? [{ label: '开源许可证', value: licenseLabel(repo.license) }] : []),
        ...(repo.college ? [{ label: '所属学院', value: collegeLabel(repo.college) }] : []),
      ],
    });
  });
  useEffect(() => { if (nameError && !action.isPending) focusField(nameId); }, [nameError, action.isPending, nameId]);
  const issues = [
    ...(nameError ? [{ id: nameId, message: nameError }] : []),
    ...(descriptionError ? [{ id: descriptionId, message: descriptionError }] : []),
    ...(topicsError ? [{ id: topicsId, message: topicsError }] : []),
  ];
  return <section className="collaboration project-create"><div className="page-heading"><div><h1>创建项目</h1><p>创建在你的个人账号下，并初始化 README 与 main 分支。</p></div></div>
    <form className="collab-form project-create-panel" noValidate onSubmit={e => {
      e.preventDefault();
      if (action.isPending) return;
      const nextNameError = projectNameError(input.name);
      const nextDescError = projectDescriptionError(input.description);
      const parsedTopics = parseUserTopicsInput(topicsText);
      setNameError(nextNameError);
      setDescriptionError(nextDescError);
      setTopicsError(parsedTopics.error);
      const firstInvalid = nextNameError ? nameId : nextDescError ? descriptionId : parsedTopics.error ? topicsId : '';
      if (firstInvalid) { focusField(firstInvalid); return; }
      const payload: RepoInput = {
        name: input.name.trim(),
        description: input.description.trim(),
        visibility: input.visibility,
        scenario: input.scenario,
        ...(input.license ? { license: input.license } : {}),
        ...(input.college ? { college: input.college } : {}),
        ...(parsedTopics.topics.length ? { topics: parsedTopics.topics } : {}),
      };
      action.mutate(payload, {
        onError: failure => {
          if (failure instanceof ApiFailure && (failure.code === 'DUPLICATE_REPO' || failure.status === 409 && /同名|already exists/i.test(failure.message))) {
            setNameError(failure.message);
          }
        },
      });
    }}><DemoNote me={me} /><FormErrorSummary issues={issues} />
      {me.collaborationFeatures?.publicationReview && <p className="collab-notice">新建项目先以成员可见保存。需要校内分享时，在项目的「发布审核」提交申请。</p>}
      <fieldset className="project-create-fields" disabled={action.isPending}><label>项目场景<select value={input.scenario} onChange={event => { const scenario = event.target.value as RepoInput['scenario']; setInput({ ...input, scenario, visibility: scenario === 'coursework' ? 'private' : input.visibility }); }}><option value="personal">个人项目</option><option value="coursework">课程作业</option><option value="research">科研项目</option><option value="open-source">开源分享</option></select></label>{input.scenario === 'coursework' && <p className="collab-notice">课程作业仅成员可见，服务端会阻止改为公开。</p>}<RepoFields value={input} nameId={nameId} nameError={nameError} descriptionId={descriptionId} descriptionError={descriptionError} descriptionRequired showLicense topicsText={topicsText} onTopicsTextChange={next => { setTopicsText(next); setTopicsError(''); if (action.error) action.reset(); }} topicsId={topicsId} topicsError={topicsError} change={value => { if (value.name !== input.name) { setNameError(''); if (nameError) action.reset(); } if (value.description !== input.description) { setDescriptionError(''); if (descriptionError) action.reset(); } setInput(value); }} cards /></fieldset>
      {!issues.length && <Failure error={action.error} />}<div className="collab-actions project-create-actions"><Link to="/projects" className="button secondary">取消</Link><button className="button primary" disabled={action.isPending}>{action.isPending ? '正在创建…' : '创建项目'}</button></div>
    </form><p className="admin-footnote">已有 Git 项目？<Link to="/project-tools">导入公开项目</Link>。从模板创建可在模板项目的「更多 → 模板与所有权」中操作。</p></section>;
}

function DemoNote({ me }: { me: MeResponse }) { return me.mode === 'demo' ? <p className="collab-notice">示例操作不会写入真实 Git。{TRIAL_SITE ? TRIAL_DATA_RULE : '本机示例数据用于操作练习，重启后的保留方式由本机服务决定。'} <Link to={ENVIRONMENT_HELP}>查看测试环境说明</Link></p> : null; }
export function CollaborationPage({ me }: { me: MeResponse }) {
  const { id = '', section = '', '*': rest = '' } = useParams();
  const repo = useQuery({ queryKey: ['repo', me.user!.id, id], queryFn: ({ signal }) => request<Repository>(`${API}/repos/${id}`, signal) });
  if (repo.isPending) return <Wait />;
  if (repo.error) return <Failure error={repo.error} />;
  const data = repo.data;
  return <section className="collaboration"><Link to="/projects" className="back-link">← 返回项目</Link><div className="repository-heading"><div><div className="repo-owner">{data.owner}</div><h1>{data.name}</h1></div><div className="repo-heading-actions"><span className={`visibility ${data.visibility}`}>{data.visibility === 'private' ? '成员可见' : '全校可见'}</span><RepositoryStar key={`star:${me.user!.id}:${data.id}`} me={me} repo={data} /><RepositoryWatch key={`${me.user!.id}:${data.id}`} me={me} repo={data} /></div></div><p className="repo-description">{data.description}</p><RepoMetadataBadges repo={data} maxTopics={10} /><RepositoryNav repo={data} reports={me.collaborationFeatures?.projectReports} /><ArchivedNotice repo={data} /><DemoNote me={me} /><CollaborationContent key={`${id}:${section}:${rest}`} me={me} repo={data} section={section} rest={rest} /></section>;
}
function CollaborationContent({ me, repo, section, rest }: { me: MeResponse; repo: Repository; section: string; rest: string }) {
  if (section === 'publish-review' && me.collaborationFeatures?.publicationReview && repo.ownerId === me.user?.id) return <PublicationReviewPage me={me} repo={repo} />;
  if (section === 'report') return <ReportProject me={me} repoId={repo.id} />;
  if (section === 'reports') return <OwnReports me={me} repoId={repo.id} />;
  const projectWorkspace = section === 'projects' && /^([1-9]\d*)\/workspace$/.exec(rest);
  if (projectWorkspace && Number.isSafeInteger(Number(projectWorkspace[1]))) return <ProjectWorkspace key={`${me.user!.id}:${me.user!.login}:${me.csrfToken}:${me.mode}:${repo.id}:${projectWorkspace[1]}`} me={me} repo={repo} projectId={Number(projectWorkspace[1])} />;
  if (section === 'projects') return <RepositoryProjects key={`${me.user!.id}:${repo.id}:${rest}`} me={me} repo={repo} rest={rest} />;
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
  const [input, setInput] = useState<RepoSettings>({
    name: repo.name,
    description: repo.description,
    visibility: repo.visibility,
    defaultBranch: repo.defaultBranch,
    college: repo.college ?? repositoryCollege(repo.topics) ?? '',
  });
  const [topicsText, setTopicsText] = useState(() => visibleTopics(repo.topics).join(', '));
  const [topicsDirty, setTopicsDirty] = useState(false);
  const [topicsError, setTopicsError] = useState('');
  const topicsId = useId();
  const [saved, setSaved] = useState(false), [confirmed, setConfirmed] = useState(false);
  const branches = useRead<{ items: string[] }>(me, `/repos/${repo.id}/branches`);
  const action = useWrite<RepoSettings>(me, `/repos/${repo.id}/settings`, 'PATCH', () => { setSaved(true); setTopicsDirty(false); });
  return <><h2>项目设置</h2><form className="collab-form" onSubmit={e => {
    e.preventDefault();
    setSaved(false);
    let parsedTopics: string[] | undefined;
    if (topicsDirty) {
      const parsed = parseUserTopicsInput(topicsText);
      setTopicsError(parsed.error);
      if (parsed.error) { focusField(topicsId); return; }
      parsedTopics = parsed.topics;
    }
    action.mutate({
      ...input,
      college: input.college ?? '',
      ...(topicsDirty ? { topics: parsedTopics } : {}),
    });
  }}><RepoFields visibilityLocked={repo.topics.includes('luojia-scenario-coursework')} value={input} topicsText={topicsText} topicsId={topicsId} topicsError={topicsError} onTopicsTextChange={next => { setTopicsText(next); setTopicsDirty(true); setTopicsError(''); setSaved(false); }} change={value => { setInput({ ...input, ...value }); setSaved(false); setConfirmed(false); }} /><label>默认分支<select value={input.defaultBranch} onChange={e => { setInput({ ...input, defaultBranch: e.target.value }); setSaved(false); }}>{(branches.data?.items.length ? branches.data.items : [repo.defaultBranch]).map(x => <option key={x}>{x}</option>)}</select></label><Failure error={branches.error} />{input.visibility !== repo.visibility && <label className="collab-checkbox"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} required />我确认变更项目的分享范围</label>}<Failure error={action.error} />{saved && <p role="status">设置已保存。</p>}<button className="button primary" disabled={action.isPending || (input.visibility !== repo.visibility && !confirmed)}>保存设置</button></form></>;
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
  const documentMode = useDisplayMode().mode === 'light';
  const [params, setParams] = useSearchParams(); const state = ['open', 'closed', 'all'].includes(params.get('state') || '') ? params.get('state')! : 'open';
  const page = Math.max(1, Number(params.get('page')) || 1), root = `/repos/${repo.id}/${kind}`;
  const data = useRead<PageResult<Discussion | PullRequest>>(me, `${root}?state=${state}&page=${page}`), isPull = kind === 'pulls';
  const emptyLabel = state === 'open' ? `暂无进行中的${isPull ? '修改审核' : '问题'}。` : state === 'closed' ? `暂无已关闭${isPull ? '或已合并的修改审核' : '的问题'}。` : `暂无${isPull ? '修改审核' : '问题'}。`;
  return <><div className="collab-toolbar"><h2>{isPull ? documentMode ? '文件审核' : '修改审核' : '问题讨论'}</h2>{(!isPull || repo.permissions.write && !documentMode) && <Link className="button primary" to={`/repo/${repo.id}/${kind}/new`}>{isPull ? '创建 PR' : documentMode ? '新建讨论' : '新建 Issue'}</Link>}</div>
    <label className="collab-filter">状态<select value={state} onChange={e => setParams({ state: e.target.value })}><option value="open">进行中</option><option value="closed">{isPull ? '已关闭 / 已合并' : '已关闭'}</option><option value="all">全部</option></select></label>
    {data.isPending ? <Wait /> : data.error ? <Failure error={data.error} /> : <><div className="collab-list">{data.data.items.map(item => <Link className="collab-row" key={item.number} to={`/repo/${repo.id}/${kind}/${item.number}`} state={{ discussionList: { root: `/repo/${repo.id}/${kind}`, state, page } }}><span><strong>{item.title}</strong><small>#{item.number} · {item.author.name} · {stamp(item.createdAt)}</small></span><State item={item} /></Link>)}{!data.data.items.length && <div className="collab-empty"><p>{emptyLabel}</p>{state !== 'all' && <div className="collab-actions"><button className="text-link" onClick={() => setParams({ state: 'all' })}>查看全部{isPull ? '修改审核' : '问题'}</button>{state === 'open' && <button className="text-link" onClick={() => setParams({ state: 'closed' })}>{isPull ? '查看已关闭或已合并的审核' : '查看已关闭的问题'}</button>}</div>}</div>}</div><Pages page={page} hasMore={data.data.hasMore} change={next => setParams({ state, page: String(next) })} /></>}
  </>;
}
function Composer({ value, change, label = '正文' }: { value: string; change: (value: string) => void; label?: string }) {
  const [preview, setPreview] = useState(false);
  return <div className="collab-composer"><div className="collab-actions"><button type="button" className="text-link" onClick={() => setPreview(!preview)}>{preview ? '继续编辑' : '预览 Markdown'}</button><small>支持 Markdown，原始 HTML 和远程图片不会加载</small></div>{preview ? <Markdown>{value}</Markdown> : <label>{label}<textarea rows={7} maxLength={10000} value={value} onChange={e => change(e.target.value)} /></label>}</div>;
}
function NewDiscussion({ me, repo, kind }: DiscussionContext) {
  const [params] = useSearchParams(), { mode } = useDisplayMode();
  const workbench = kind === 'pulls' && params.get('workbench') === '1';
  const issueNumber = params.get('issue') || '', baseSha = params.get('baseSha') || '', headSha = params.get('headSha') || '';
  const validWorkbench = !!me.collaborationFeatures?.vsixWorkbench && /^[1-9]\d{0,14}$/.test(issueNumber) && /^[a-f0-9]{40}$/.test(baseSha) && /^[a-f0-9]{40}$/.test(headSha) && baseSha !== headSha && !!params.get('base') && !!params.get('head');
  const navigate = useNavigate(), [title, setTitle] = useState(params.get('title')?.slice(0, 200) || ''), [body, setBody] = useState(''), [base, setBase] = useState(params.get('base') || repo.defaultBranch), [head, setHead] = useState(params.get('head') || '');
  const [metadata, setMetadata] = useState<MetadataDraft>(emptyMetadata), [metadataOpen, setMetadataOpen] = useState(mode === 'professional');
  const isPull = kind === 'pulls', branches = useRead<{ items: string[] }>(me, `/repos/${repo.id}/branches`, isPull), issue = useCreateIssue(me, repo);
  const action = useWrite<{ title: string; body: string; base?: string; head?: string; baseSha?: string; headSha?: string }, Discussion>(me, `/repos/${repo.id}/${kind}`, 'POST', item => navigate(`/repo/${repo.id}/${kind}/${item.number}`));
  const busy = isPull ? action.isPending : issue.busy || issue.pending;
  const titleId = useId(), [titleError, setTitleError] = useState('');
  if (isPull && !repo.permissions.write) return <p role="alert">创建 PR 需要项目写入权限。</p>;
  if (workbench && !validWorkbench) return <p role="alert">珞珈代码工作台交接不完整，请从 VS Code 重新打开。</p>;
  return <><h2>{isPull ? '创建 PR' : '新建 Issue'}</h2>{!isPull && <PendingIssueCreation me={me} repo={repo} operation={issue} />}
    <form className="collab-form wide" noValidate onSubmit={event => { event.preventDefault(); if (busy) return; if (!title.trim()) { setTitleError('请填写标题，简要说明问题或修改内容。'); focusField(titleId); return; } setTitleError(''); if (isPull) { if (!head || base === head || !branches.data?.items.includes(head) || !branches.data.items.includes(base) || workbench && (base !== params.get('base') || head !== params.get('head'))) return; action.mutate(workbench ? { title, body: `关联 #${issueNumber}\n\n${body}`.slice(0, 10_000), base, head, baseSha, headSha } : { title, body, base, head }); } else void issue.submit(title, body, metadata); }}><FormErrorSummary issues={titleError ? [{ id: titleId, message: titleError }] : []} /><fieldset className="issue-composer-fields" disabled={busy}>
    {workbench && <p className="collab-notice">来自 VS Code · <Link to={`/repo/${repo.id}/issues/${issueNumber}`}>Issue #{issueNumber}</Link> · 固定送审版本 <code>{headSha.slice(0, 12)}</code>。分支变化时需要重新确认。</p>}
    {isPull && <><p className="muted">选择已推送或通过网页修改创建的分支，核对后提交审核。</p><div className="collab-branches"><label>目标分支<select required disabled={workbench} value={base} onChange={event => setBase(event.target.value)}>{(branches.data?.items || [base]).map(x => <option key={x}>{x}</option>)}</select></label><span>←</span><label>来源分支<select required disabled={workbench} value={head} onChange={event => setHead(event.target.value)}><option value="">请选择分支</option>{branches.data?.items.filter(x => x !== base).map(x => <option key={x}>{x}</option>)}</select></label></div><Failure error={branches.error} /></>}
    <label>标题<input id={titleId} aria-label="标题" aria-invalid={!!titleError || undefined} aria-describedby={titleError ? titleId + '-error' : undefined} required maxLength={200} value={title} onChange={event => { setTitle(event.target.value); setTitleError(''); }} /><FieldError id={titleId + '-error'} message={titleError} /></label><Composer value={body} change={setBody} />
    {!isPull && <details className="new-issue-metadata" open={metadataOpen} onToggle={event => setMetadataOpen(event.currentTarget.open)}><summary>标签、负责人和里程碑（可选）</summary>{metadataOpen && (repo.permissions.write && !repo.archived ? <IssueMetadataFields me={me} repo={repo} draft={metadata} change={setMetadata} disabled={busy} /> : <p className="metadata-hint">问题创建后，可请项目负责人设置这些属性。</p>)}</details>}
    {isPull ? <Failure error={action.error} /> : issue.error && <p className="inline-error" role="alert">{issue.error}</p>}<div className="collab-actions"><button className="button primary" disabled={busy || isPull && (!head || base === head || !branches.data?.items.includes(head) || !branches.data.items.includes(base))}>{busy ? '正在创建…' : isPull ? '提交 PR' : '提交 Issue'}</button><Link className="button secondary" to={`/repo/${repo.id}/${kind}`}>取消</Link></div>
    </fieldset></form></>;
}

function State({ item }: { item: Discussion | PullRequest }) { return <span className={`collab-state ${item.state}`}>{'merged' in item && item.merged ? '已合并' : item.state === 'open' ? '进行中' : '已关闭'}</span>; }
function DiscussionDetail({ me, repo, kind, number }: DiscussionContext & { number: number }) {
  const light = useDisplayMode().mode === 'light';
  const path = `/repos/${repo.id}/${kind}/${number}`, data = useRead<Discussion | PullRequest>(me, path);
  const location = useLocation(), [confirmedState, setConfirmedState] = useState<'open' | 'closed' | null>(null);
  const [commentPage, setCommentPage] = useState(1), [draft, setDraft] = useState('');
  const operation = useDiscussionWrite(me, path, commentPage);
  if (data.isPending) return <Wait />;
  if (data.error) return <><Failure error={data.error} /><DiscussionRecovery operation={operation} /></>;
  const item = data.data, pr = 'headSha' in item ? item : null, cross = !!pr && pr.headRepoId !== pr.baseRepoId;
  const root = '/repo/' + repo.id + '/' + kind;
  const origin = (location.state as { discussionList?: { root?: string; state?: string; page?: number } } | null)?.discussionList;
  const originState = origin?.root === root && ['open', 'closed', 'all'].includes(origin.state || '') ? origin.state : null;
  const verifiedChange = confirmedState === item.state ? confirmedState : null;
  const backState = verifiedChange || originState || item.state;
  const backPage = verifiedChange ? 1 : origin?.root === root && Number.isSafeInteger(origin.page) && origin.page! > 0 && origin.page! <= 10000 ? origin.page! : 1;
  const back = root + '?' + new URLSearchParams({ state: backState!, ...(backPage > 1 ? { page: String(backPage) } : {}) });
  const comments = <Comments me={me} path={path} page={commentPage} setPage={setCommentPage} body={draft} setBody={setDraft} operation={operation} />;
  return <div className="discussion-detail">{!cross && <CollaborationAssistant key={`${item.number}:${item.updatedAt}:${pr?.headSha}:${pr?.baseSha}`} me={me} repo={repo} item={item} />}<Link className="back-link" to={back}>← 返回列表</Link><div className="collab-toolbar"><h2>{item.title} <span className="muted">#{item.number}</span></h2><State item={item} /></div>{pr && (light ? <div className="collab-notice"><p>{pr.merged ? '这次修改已采用，仍可从项目版本查看旧文件。' : pr.state === 'open' ? '这次修改仍在审核中，尚未替换当前版本。' : '这条审核已关闭。'}</p>{!cross && <Link className="text-link" to={`/repo/${repo.id}?${new URLSearchParams({ ref: pr.headSha })}`}>查看送审版本的文件</Link>}</div> : <p className="collab-notice"><strong>{pr.head}</strong> → <strong>{pr.base}</strong> · <code>{pr.headSha.slice(0, 12)}</code></p>)}<article className="collab-card"><header className="discussion-post-header"><span className="discussion-avatar" aria-hidden="true">{item.author.name.slice(0, 1)}</span><strong>{item.author.name}</strong><time dateTime={item.createdAt}>{stamp(item.createdAt)}</time></header><Markdown>{item.body}</Markdown></article>{!pr && <div className="discussion-context"><IssueSubscriptionControl key={`${me.user!.id}:${repo.id}:${number}`} me={me} repo={repo} number={number} /><IssueMetadataPanel me={me} repo={repo} number={number} />{me.collaborationFeatures?.cloudAgent && item.state === 'open' && repo.permissions.write && !repo.archived && <CloudIssueLink me={me} repo={repo} number={number} />}{me.collaborationFeatures?.vsixWorkbench && repo.permissions.write && !repo.archived && item.state === 'open' && repo.pullsEnabled !== false && <VsixHandoff key={number} me={me} path={`/repos/${repo.id}/issues/${number}/vsix-handoff`} />}</div>}{(!cross && !pr?.merged && (repo.permissions.write || item.author.id === me.user!.id)) && <div className="collab-actions"><button className="button secondary" disabled={operation.locked} onClick={() => { setConfirmedState(null); void operation.run('state', { state: item.state === 'open' ? 'closed' : 'open' }, updated => setConfirmedState((updated as Discussion).state)); }}>{item.state === 'open' ? '关闭' : '重新打开'}{pr ? light ? '审核' : ' PR' : light ? '讨论' : ' Issue'}</button></div>}{verifiedChange && <p className="collab-notice" role="status">{me.mode === 'demo' ? '示例' : ''}{pr ? '修改审核' : '问题'} #{item.number} 已{verifiedChange === 'closed' ? '关闭' : '重新打开'}。 <Link className="text-link" to={root + '?state=' + verifiedChange}>查看{verifiedChange === 'closed' ? '已关闭' : '进行中'}的{pr ? '审核' : '问题'}</Link></p>}<DiscussionRecovery operation={operation} />{(!light || !pr) && comments}{pr && (cross ? <CrossForkPullTools key={`${pr.headRepoId}:${pr.headSha}:${pr.baseSha}:${pr.state}:${pr.merged}`} me={me} repo={repo} pr={pr} /> : <PullTools key={`${pr.headSha}:${pr.baseSha}:${pr.state}:${pr.merged}`} me={me} repo={repo} pr={pr} />)}{light && pr && <details className="document-optional-details"><summary>补充讨论与留言</summary>{comments}</details>}</div>;
}
function DiscussionRecovery({ operation }: { operation: DiscussionWrite }) {
  return <>{operation.status && <p role="status" className="collab-notice">{operation.status}</p>}{operation.notice && !operation.busy && <p role="status" className="discussion-notice">{operation.notice}</p>}{operation.error && <p className="inline-error" role="alert">{operation.error}</p>}{(['refresh-needed', 'unknown'].includes(operation.phase) || operation.readFailed && !operation.busy) && <section className="discussion-recovery"><p>{operation.phase === 'unknown' ? '操作结果尚不确定。请先核对原讨论与评论，保留输入，不要重复发送。' : '请先重新读取最新记录；这不会再次发表评论或关闭讨论。'}</p>{operation.phase === 'unknown' && <label><input type="checkbox" checked={operation.checked} onChange={e => operation.setChecked(e.target.checked)} />我已核对讨论记录，确认继续核对下一步</label>}<button className="button secondary" disabled={operation.phase === 'unknown' && !operation.checked} onClick={() => void operation.recheck()}>重新读取并核对状态</button></section>}</>;
}
function Comments({ me, path, page, setPage, body, setBody, operation }: { me: MeResponse; path: string; page: number; setPage: (value: number) => void; body: string; setBody: (value: string) => void; operation: DiscussionWrite }) {
  const data = useRead<PageResult<Comment>>(me, `${path}/comments?page=${page}`);
  return <section className="collab-section"><h3>讨论</h3>{data.isPending ? <Wait /> : data.error ? <Failure error={data.error} /> : <><div className="collab-comments">{data.data.items.map(item => <article className="collab-card" key={item.id}><header className="discussion-post-header"><span className="discussion-avatar" aria-hidden="true">{item.author.name.slice(0, 1)}</span><strong>{item.author.name}</strong><time dateTime={item.createdAt}>{stamp(item.createdAt)}</time></header><Markdown>{item.body}</Markdown></article>)}{!data.data.items.length && !operation.locked && <p className="muted">{page > 1 ? '当前页暂无评论。' : '暂无评论，来分享你的想法。'}</p>}</div><Pages page={page} hasMore={data.data.hasMore} change={setPage} busy={operation.busy} /></>}<form className="collab-form wide" onSubmit={e => { e.preventDefault(); if (body.trim()) void operation.run('comment', { body }, () => setBody('')); }}><fieldset className="discussion-composer" disabled={operation.locked}><Composer label="评论内容" value={body} change={setBody} /><button className="button primary" disabled={operation.locked || !body.trim()}>{operation.phase === 'comment' ? '正在发布…' : operation.phase === 'refresh' ? '正在同步…' : '发表评论'}</button></fieldset></form></section>;
}
function PullTools({ me, repo, pr }: Context & { pr: PullRequest }) {
  const documentMode = useDisplayMode().mode === 'light';
  const path = `/repos/${repo.id}/pulls/${pr.number}`, [event, setEvent] = useState('COMMENT'), [body, setBody] = useState(''), [reviewPage, setReviewPage] = useState(1), [method, setMethod] = useState('merge'), [confirm, setConfirm] = useState(false);
  const diff = useRead<DiffResponse>(me, `${path}/diff?head=${encodeURIComponent(pr.headSha)}&base=${encodeURIComponent(pr.baseSha)}`), reviews = useRead<PageResult<Review>>(me, `${path}/reviews?page=${reviewPage}`);
  const review = useWrite<{ event: string; body: string; commit: string }>(me, `${path}/reviews`, 'POST', () => setBody(''));
  const merge = useWrite<{ method: string; head: string }>(me, `${path}/merge`, 'POST');
  const gate = useQuery({ queryKey: ['collaboration', me.user!.id, 'gate', repo.id, pr.headSha, pr.base], refetchInterval: 10000, queryFn: ({ signal }) => request<MergeGate>(`${API}/repos/${repo.id}/security/gate?${new URLSearchParams({ commit: pr.headSha, branch: pr.base })}`, signal) });
  const methodField = <label>合并方式<select value={method} onChange={e => setMethod(e.target.value)}><option value="merge">Merge commit</option><option value="squash">Squash</option><option value="rebase">Rebase</option></select></label>;
  const diffContent = diff.isPending ? <Wait /> : diff.error ? <Failure error={diff.error} /> : diff.data.text ? <pre id="pr-diff" className="collab-diff" tabIndex={0} aria-label="PR 文件差异">{diff.data.text.split('\n').map((line, i) => <span key={i} className={line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : line.startsWith('@@') ? 'hunk' : ''}>{line}{'\n'}</span>)}</pre> : <p>无可显示的文本差异。</p>;
  return <>{gate.error ? <Failure error={gate.error} /> : gate.data ? (documentMode ? <details className="document-optional-details" open={gate.data.blocked || undefined}><summary>{gate.data.blocked ? '暂不能采用：查看原因' : '查看采用条件'}</summary><PullChecks gate={gate.data} repoId={repo.id} /></details> : <PullChecks gate={gate.data} repoId={repo.id} />) : <p role="status">正在核对提交检查…</p>}{documentMode ? <details className="document-optional-details"><summary>查看技术差异</summary><p className="muted">以 − 标记删除，以 + 标记新增。</p>{diffContent}</details> : <section className="collab-section"><h3>文件差异</h3><p className="muted">统一 Diff · 删除行以 − 表示，新增行以 + 表示。过大差异会明确报错而非静默截断。</p>{diffContent}</section>}<section className="collab-section"><h3>审核记录</h3>{reviews.isPending ? <Wait /> : reviews.error ? <Failure error={reviews.error} /> : <>{reviews.data.items.map(item => <article className="collab-card" key={item.id}><header>{item.author.name} · {({ APPROVED: '批准', REQUEST_CHANGES: '请求修改', COMMENT: '评论' } as Record<string, string>)[item.state] || item.state}<small> · {item.commitSha.slice(0, 12)} · {stamp(item.createdAt)}</small></header><Markdown>{item.body}</Markdown></article>)}{!reviews.data.items.length && <p className="muted">暂无审核记录。</p>}<Pages page={reviewPage} hasMore={reviews.data.hasMore} change={setReviewPage} /></>}{me.mode === 'gitea' && <p role="status">门户暂不支持提交审核：原生服务可能同时发布未展示的行草稿。可继续普通讨论，或在原生代码服务核对全部草稿后审核；普通评论不等同批准。</p>}{me.mode === 'demo' && pr.state === 'open' && !pr.merged && <form className="collab-form wide" onSubmit={e => { e.preventDefault(); review.mutate({ event, body, commit: pr.headSha }); }}><label>审核结论<select value={event} onChange={e => setEvent(e.target.value)}><option value="COMMENT">仅评论</option>{pr.author.id !== me.user!.id && <><option value="APPROVED">批准</option><option value="REQUEST_CHANGES">请求修改</option></>}</select></label><Composer label="审核说明" value={body} change={setBody} /><Failure error={review.error} /><button className="button primary" disabled={review.isPending || (event !== 'APPROVED' && !body.trim())}>提交审核</button></form>}</section>{repo.permissions.write && pr.state === 'open' && !pr.merged && <section className="collab-section collab-card"><h3>{documentMode ? '采用新版' : '合并修改'}</h3>{documentMode && <p>确认采用后，项目才会使用新版；旧版仍可在项目版本中找到。</p>}<p className="muted">{pr.mergeable === false ? '存在冲突或无法合并，请先解决冲突。' : pr.mergeable === null ? '可合并状态尚未确定，提交时由 Gitea 检查。' : '当前未发现合并冲突；最终仍须通过 Gitea 分支保护和检查。'}</p><form className="collab-form" onSubmit={e => { e.preventDefault(); merge.mutate({ method, head: pr.headSha }); }}>{documentMode ? <details><summary>高级选项</summary>{methodField}</details> : methodField}<label className="collab-checkbox"><input type="checkbox" required checked={confirm} onChange={e => setConfirm(e.target.checked)} />{documentMode ? '我已核对修改和审核意见，确认采用新版' : `我已检查差异与审核结果，确认合并到 ${pr.base}`}</label><Failure error={merge.error} /><button className="button primary" disabled={merge.isPending || !confirm || pr.mergeable === false || !!diff.error || diff.isPending || gate.isPending || !!gate.error || !!gate.data?.blocked}>{documentMode ? '确认采用新版' : '确认合并 PR'}</button></form></section>}</>;
}
function History({ me, repo }: Context) {
  const [params, setParams] = useSearchParams(), ref = params.get('ref') || repo.defaultBranch, page = Math.max(1, Number(params.get('page')) || 1);
  const { mode } = useDisplayMode();
  const view = params.get('view');
  const explicitView: Record<string, string> = view === 'documents' || view === 'code' ? { view } : {};
  const light = view === 'documents' || (view !== 'code' && mode === 'light');
  const path = params.get('path') || '';
  const selectionKey = JSON.stringify([ref, path]);
  const [selection, setSelection] = useState<{ key: string; entries: Commit[] }>({ key: '', entries: [] });
  const picked = selection.key === selectionKey ? selection.entries : [];
  const titleOf = (item: Commit) => item.message.split('\n')[0] || '项目版本';
  const snapshot = (sha: string) => `/repo/${repo.id}?${new URLSearchParams({ ref: sha, ...explicitView, ...(!/^[a-f\d]{40}$/i.test(ref) ? { branch: ref } : {}), ...(path ? { path } : {}) })}`;
  const compareHref = picked.length === 2 ? `/repo/${repo.id}?${new URLSearchParams({ ref: picked[0].sha, compare: picked[1].sha, branch: ref, path, ...explicitView })}` : '';
  const branches = useRead<{ items: string[] }>(me, `/repos/${repo.id}/branches`, !light), data = useRead<PageResult<Commit>>(me, `/repos/${repo.id}/commits?${new URLSearchParams({ ref, page: String(page) })}`);
  const canPick = !!path && !!data.data && (data.data.items.length > 1 || page > 1 || data.data.hasMore || picked.length > 0);
  if (light) return <section className="light-version-list" aria-labelledby="light-version-title">
    <h2 id="light-version-title">项目版本</h2>
    {!path && <p className="muted">要对比同一份文件的两版，先 <Link className="text-link" to={`/repo/${repo.id}?${new URLSearchParams({ browse: '1', ...explicitView, ...(params.has('ref') ? { ref } : {}) })}`}>选择要对比的文件</Link>。</p>}
    {canPick && <div className="light-version-selection">
      <div><strong>{path}</strong><p>{picked.length ? picked.map(titleOf).join(' / ') : '选两版，比较同一份文件。'}</p></div>
      {compareHref ? <Link className="button primary" to={compareHref}>对比所选版本</Link>
        : <span className="muted" role="status">{picked.length ? '已选 1 版' : ''}</span>}
      {!!picked.length && <button className="text-link" type="button" onClick={() => setSelection({ key: selectionKey, entries: [] })}>清除选择</button>}
    </div>}
    {data.isPending ? <Wait /> : data.error ? <Failure error={data.error} /> : <>
      <div className="collab-list">{data.data.items.map(item => {
        const checked = picked.some(entry => entry.sha === item.sha);
        return <div className="collab-row light-version-row" key={item.sha}>
          {canPick && <input type="checkbox" aria-label={`选择版本：${titleOf(item)}（${item.sha.slice(0, 8)}）`} checked={checked}
            disabled={!checked && picked.length >= 2}
            onChange={event => setSelection({ key: selectionKey, entries: event.target.checked ? [...picked, item].slice(0, 2) : picked.filter(entry => entry.sha !== item.sha) })} />}
          <Link className="light-version-link" to={snapshot(item.sha)}><span><strong>{titleOf(item)}</strong><small>{item.author} · {stamp(item.createdAt)}</small></span><small>查看版本</small></Link>
        </div>;
      })}
        {!data.data.items.length && <p className="collab-empty">还没有版本记录。</p>}
      </div>
      {(page > 1 || data.data.hasMore) && <Pages page={page} hasMore={data.data.hasMore} change={next => setParams({ ref, page: String(next), ...explicitView, ...(path ? { path } : {}) })} />}
    </>}
  </section>;
  return <><h2>提交历史</h2><label className="collab-filter">历史分支<select value={ref} onChange={e => setParams({ ref: e.target.value, ...explicitView })}>{[...new Set([ref, ...(branches.data?.items || [])])].map(x => <option key={x}>{x}</option>)}</select></label><Failure error={branches.error} />{data.isPending ? <Wait /> : data.error ? <Failure error={data.error} /> : <><div className="collab-list">{data.data.items.map(item => <Link className="collab-row" key={item.sha} to={snapshot(item.sha)}><span><strong>{item.message.split('\n')[0]}</strong><small>{item.author} · {stamp(item.createdAt)}</small></span><code>{item.sha.slice(0, 12)}</code></Link>)}{!data.data.items.length && <p className="collab-empty">还没有提交记录。</p>}</div><Pages page={page} hasMore={data.data.hasMore} change={next => setParams({ ref, page: String(next), ...explicitView, ...(path ? { path } : {}) })} /></>}</>;
}

import { OwnReports, ReportProject } from './CommunityFeatures';
