import { SchoolIdentity } from './SchoolIdentity';
import { codeHistoryHref } from './workspace-tool-catalog';
import './login-identity.css';
import './ac-workspaces.css';
import { usePageMotion } from './usePageMotion';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, CircleHelp, Clipboard, Code2, ExternalLink, File, FileCode2, Files, Folder, GitBranch, GitCommitHorizontal, GitPullRequest, Home, LayoutGrid, Link2, LoaderCircle, LockKeyhole, LogOut, Menu, Palette, Plus, Search, Settings2, ShieldCheck, Sparkles, Users, X } from 'lucide-react';
import type { FileResponse, MeResponse, RepoPage, Repository, RepositoryBrowseResponse, RepositoryRef, TreeEntry, TreeResponse, WebChangeResult } from '../shared/contracts';
const FileViewer = lazy(() => import('./FileViewer'));
const DocumentFileHistory = lazy(() => import('./DocumentFileHistory'));
const DocumentVersionUpload = lazy(() => import('./DocumentVersionUpload'));
const DocumentVersionComparison = lazy(() => import('./DocumentVersionComparison'));
const FileAssistant = lazy(() => import('./FileAssistant'));
const ProjectModeration = lazy(() => import('./CommunityFeatures').then(module => ({ default: module.ProjectModeration })));
const PublicActivityProfile = lazy(() => import('./CommunityFeatures').then(module => ({ default: module.PublicActivityProfile })));
import RepositoryDownload from './RepositoryDownload';
import LightProjectFiles from './LightProjectFiles';

import { documentKind } from './document-types';
import { RepositoryVersionPicker } from './RepositoryRefs';
import Workbench from './Workbench';
import DocumentWorkspace, { type RecentDocument } from './DocumentWorkspace';
import { WorkspaceShortcuts, WorkspaceToolDirectory, useWorkspacePins } from './WorkspaceTools';
import RepositorySearch, { useRepositoryQuery } from './RepositorySearch';
const StarLeaderboard = lazy(() => import('./StarLeaderboard'));
import { Bell, Trophy } from 'lucide-react';
const Notifications = lazy(() => import('./Notifications'));
const OrganizationMemberships = lazy(() => import('./OrganizationMemberships'));
const ProjectTools = lazy(() => import('./ProjectTools'));
import { ArchivedNotice } from './RepositoryArchive';
import { RepositoryWatch } from './Subscriptions';
import RepositoryStar from './RepositoryStar';
import HomeHighlights from './HomeHighlights';
const HomeAssistant = lazy(() => import('./HomeAssistant'));
const CampusPage = lazy(() => import('./Campus'));
const StaticSites = lazy(() => import('./StaticSites'));
const PagesAgentDeploy = lazy(() => import('./PagesAgentDeploy'));
const PagesAgentConnect = lazy(() => import('./PagesAgentConnect'));
import { pagesAgentConnect } from '../shared/pages-agent';
import { vsixSignalsConnect } from '../shared/vsix-signals';
const HelpPage = lazy(() => import('./HelpPage'));
const AccountSettings = lazy(() => import('./AccountSettings'));
const WorkspaceSearch = lazy(() => import('./WorkspaceSearch'));
import { AppearancePicker, MotionPreference } from './Appearance';
import './presentation-refinement.css';
import { NextStepProvider, NextStepPreference } from './NextStep';
import './simplified.css';
import { DisplayModeProvider, ModeSwitcher, rememberDisplayMode, useDisplayMode } from './DisplayMode';
import RepoCard, { RepoMetadataBadges, Visibility } from './RepositoryCard';

import { COLLAPSE_TREE_EVENT, ResizeHandle, SlidingSelection, SIDEBAR_SIZE_KEY, TREE_SIZE_KEY, resetWorkspaceLayout, useElementWidth, usePanelWidth, useSidebarCollapsed, useViewportWidth } from './Workspace';
import './shell-navigation.css';
import './reader.css';
import { API, ApiFailure, request } from './api';
import { RepositoryNav } from './RepositoryNav';
const CollaborationPage = lazy(() => import('./Collaboration').then(module => ({ default: module.CollaborationPage })));
const CodingAgentHub = lazy(() => import('./CodingAgent').then(module => ({ default: module.CodingAgentHub })));
import { canUseDocumentDemo, DOCUMENT_DEMO_PATH } from './document-demo-project';
const DocumentDemoWorkspace = lazy(() => import('./DocumentDemoWorkspace'));
const CreateRepository = lazy(() => import('./Collaboration').then(module => ({ default: module.CreateRepository })));
const PublicationQueue = lazy(() => import('./PublicationReview').then(module => ({ default: module.PublicationQueue })));
const PlatformAdministration = lazy(() => import('./PublicationReview').then(module => ({ default: module.PlatformAdministration })));
import { TRIAL_SITE } from './environment';
import { useOverlayMotion } from './useOverlayMotion';
import TrialCapabilities, { trialCapabilities } from './TrialCapabilities';
import { PagePending } from './PagePending';
import { clearUploadDrafts } from './upload-draft';

const localGitea = (me: MeResponse) => me.mode === 'gitea' && /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(me.giteaUrl);
function useMe() { return useQuery({ queryKey: ['me'], queryFn: ({ signal }) => request<MeResponse>(`${API}/me`, signal) }); }
const sizeLabel = (size: number) => size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;

function Brand({ small = false }: { small?: boolean }) { return <Link to="/" className={`brand ${small ? 'small' : ''}`} aria-label="珞珈代码 LUOJIA CODE 首页"><span className="brand-mark" aria-hidden="true"><SchoolIdentity variant="crest" className="luojia-mark" decorative /></span><span><strong>珞珈代码<span className="brand-dot">.</span></strong><small>LUOJIA CODE</small></span></Link>; }
function Tag({ visibility }: { visibility: Repository['visibility'] }) { return <Visibility value={visibility} />; }
function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) { const message = error instanceof Error ? error.message : '暂时无法读取内容。'; return <div className="state-card" role="alert"><ShieldCheck size={30} /><h3>{error instanceof ApiFailure && error.status === 404 ? '项目或内容不可访问' : '暂时无法加载'}</h3><p>{message}</p>{retry && <button className="button secondary" onClick={retry}>重新尝试</button>}<Link className="text-link" to="/projects">返回项目列表 <ArrowRight size={14} /></Link></div>; }
function Loading({ text = '正在读取内容…' }: { text?: string }) { return <div className="loading" role="status"><LoaderCircle className="spin" size={20} />{text}</div>; }

function WorkspaceOptions() {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false), motion = useOverlayMotion(open);
  useEffect(() => { const outside = (event: PointerEvent) => { if (menu.current && !menu.current.contains(event.target as Node)) setOpen(false); }; document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside); }, []);
  const close = () => setOpen(false);
  return <details ref={menu} className="workspace-options" open={motion.present} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close(); menu.current?.querySelector('summary')?.focus(); } }}><summary aria-label="界面设置" aria-expanded={open} onClick={event => { event.preventDefault(); setOpen(value => !value); }}><Settings2 size={17} /><span>界面设置</span></summary><div className="workspace-glass settings-panel elastic-popover overlay-motion" data-glass-surface="popover" data-state={motion.state} aria-hidden={!open} inert={!open}>
    <section className="settings-section" aria-labelledby="settings-appearance"><h3 id="settings-appearance">外观与动态效果</h3><div className="workspace-setting"><span>外观</span><AppearancePicker /></div><MotionPreference /></section>
    <section className="settings-section" aria-labelledby="settings-guidance"><h3 id="settings-guidance">操作引导</h3><NextStepPreference /></section>
    <section className="settings-section" aria-labelledby="settings-layout"><h3 id="settings-layout">工作区布局</h3><p>恢复导航、文件目录和 AI 面板的默认宽度。</p><button className="button secondary small" type="button" onClick={() => { resetWorkspaceLayout(); close(); }}>恢复默认布局</button><Link className="settings-help-link" to="/help?topic=modes" onClick={close}>布局调整说明</Link></section>
    <nav className="settings-links" aria-label="工具与帮助"><Link to="/project-tools" onClick={close}>项目工具</Link><Link to="/help" onClick={close}>使用指南</Link><Link to="/design" onClick={close}>设计语言</Link></nav>
  </div></details>;
}
function Empty({ title = '这里还没有项目', description = '创建一个项目，开始记录你的想法。', action }: { title?: string; description?: string; action?: ReactNode }) { return <div className="state-card"><Folder size={30} /><h3>{title}</h3><p>{description}</p>{action}</div>; }
function Login({ me }: { me: MeResponse }) {
  const client = useQueryClient(), navigate = useNavigate();
  const { search } = useLocation();
  const [leaving, setLeaving] = useState(false);
  const loginInterrupted = new URLSearchParams(search).get('auth') === 'interrupted';
  const local = localGitea(me);
  useEffect(() => {
    const restore = () => setLeaving(false);
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);
  const login = useMutation({ mutationFn: (login: string) => request<MeResponse>('/auth/demo', undefined, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ login }) }), onSuccess: async signedIn => {
    client.removeQueries({ predicate: q => q.queryKey[0] !== 'me' });
    if (signedIn?.user && canUseDocumentDemo(signedIn)) {
      rememberDisplayMode(signedIn.user.id, 'light');
      navigate(DOCUMENT_DEMO_PATH, { replace: true });
    }
    await client.invalidateQueries({ queryKey: ['me'] });
  } });
  return <main className="login-page"><header className="login-header"><Brand /><AppearancePicker /><span className="environment-badge">{me.mode === 'demo' ? '示例环境 · 非正式服务' : localGitea(me) ? '本机协作测试 · 非正式服务' : '武汉大学师生代码协作平台'}</span></header><section className="login-layout"><div className="login-copy"><div className="eyebrow"><span /> 让知识相遇，让想法生长</div><h1>在珞珈，<br />一起完成<em>你的项目。</em></h1><p>从小组报告到代码项目，把资料、版本和讨论留在一起。</p><div className="login-caption"><span className="caption-line" /> 求知 · 创造 · 共享</div></div><div className="login-card"><h2>{me.mode === 'demo' ? '体验珞珈代码' : '登录珞珈代码'}</h2><p>支持文档协作和代码协作，登录后可随时切换。</p>{me.mode === 'demo' ? <><div className="demo-note"><Sparkles size={18} /><span>本次使用虚构数据，不会创建真实 Git 提交。学校统一登录尚未接入。</span></div><button className="button primary full-width" disabled={login.isPending} onClick={() => login.mutate('lin')}>{login.isPending ? <LoaderCircle className="spin" size={17} /> : <>进入示例工作台 <ArrowRight size={17} /></>}</button><div className="demo-accounts"><span>也可以其他身份进入</span>{!TRIAL_SITE && <button aria-label="刘同学" className="document-demo-entry" disabled={login.isPending} onClick={() => login.mutate('liu')}><span className="demo-avatar" aria-hidden="true">刘</span><span><strong>刘同学</strong><small>Word、PDF 和 PPT · 文档协作示例</small></span><ArrowRight size={15} aria-hidden="true" /></button>}<button aria-label="周老师" disabled={login.isPending} onClick={() => login.mutate('zhou')}><span className="demo-avatar" aria-hidden="true">周</span><span><strong>周老师</strong><small>教师示例账号</small></span></button><button aria-label="陈同学" disabled={login.isPending} onClick={() => login.mutate('chen')}><span className="demo-avatar" aria-hidden="true">陈</span><span><strong>陈同学</strong><small>学生示例账号</small></span></button></div><p className="login-small">默认以林同学进入；不同示例身份拥有各自的项目权限。</p></> : <><a className="button primary full-width login-continue" href="/auth/login" aria-busy={leaving} onClick={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (leaving) event.preventDefault();
          else setLeaving(true);
        }}>登录协作平台 <ArrowRight size={17} aria-hidden="true" /></a>
        {leaving && <p className="login-small login-feedback" role="status">正在打开登录页面…</p>}
        {loginInterrupted && !leaving && <p className="login-feedback login-problem" role="alert">登录未完成，请重新登录。若仍无法进入，请打开登录与使用帮助。</p>}
        {local ? <p className="local-mode-note">请双击项目文件夹中的「查看本机测试账号.cmd」获取本机账号。</p> : <div className="login-campus-note">
          <p>首次使用请用本人 <strong>@whu.edu.cn</strong> 邮箱注册，按邮件提示激活后登录。</p>
          <a className="text-link" href={me.giteaUrl + '/user/sign_up'}>注册校内账号</a>
        </div>}</>}{login.error && <p role="alert" className="inline-error">{login.error.message}</p>}<Link className="text-link login-help" to="/help?topic=access">登录与使用帮助</Link><div className="login-assurance"><LockKeyhole size={14} /><span>项目默认仅对成员开放</span></div></div></section><img className="login-landscape" src="/luojia-landscape.svg" alt="自创校园建筑与山水线描" /><footer className="login-footer">珞珈代码 <span>让创造在校园里发生</span><a className="school-signature" href="https://www.whu.edu.cn/xxgk/wdbs.htm" target="_blank" rel="noreferrer" aria-label="查看武汉大学官方标识"><SchoolIdentity variant="signature" /></a></footer></main>;
}

function Shell({ me }: { me: MeResponse }) {
  const { mode } = useDisplayMode();
  const pins = useWorkspacePins(me);
  const [recentDocuments, setRecentDocuments] = useState<RecentDocument[]>([]);
  const rememberDocument = useCallback((item: RecentDocument) => {
    setRecentDocuments(items => items[0]?.repoId === item.repoId && items[0].path === item.path ? items
      : [item, ...items.filter(existing => existing.repoId !== item.repoId || existing.path !== item.path)].slice(0, 8));
  }, []);
  const [menuOpen, setMenuOpen] = useState(false);
  const pageSurface = useRef<HTMLElement>(null);
  const location = useLocation();
  usePageMotion(pageSurface, `${location.pathname}:${mode}`);
  const client = useQueryClient();
  const navigate = useNavigate();
  const navigation = useRef<HTMLDivElement>(null);
  const viewport = useViewportWidth();
  const { collapsed, toggle: toggleSidebar } = useSidebarCollapsed();
  const sidebarHidden = viewport <= 740 ? !menuOpen : collapsed;
  const sidebar = usePanelWidth(SIDEBAR_SIZE_KEY, 240, 180, Math.min(560, Math.max(180, viewport - 720)));
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
  const closeMobileNavigation = () => {
    setMenuOpen(false);
    document.querySelector<HTMLButtonElement>('.mobile-header button')?.focus();
  };
  const logout = useMutation({
    mutationFn: () => request<MeResponse & { giteaLogoutUrl?: string }>('/auth/logout', undefined, {
      method: 'POST', headers: { 'X-CSRF-Token': me.csrfToken },
    }),
    onSuccess: async ({ giteaLogoutUrl, ...anonymous }) => {
      clearUploadDrafts();
      await client.cancelQueries();
      client.removeQueries({ predicate: query => query.queryKey[0] !== 'me' });
      client.setQueryData(['me'], anonymous);
      navigate('/', { replace: true });
      if (giteaLogoutUrl) {
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = giteaLogoutUrl;
        document.body.append(form);
        form.submit();
      }
    },
  });
  const links = [
    { to: '/', icon: Home, text: mode === 'light' ? '工作台' : '首页', end: true },
    { to: '/projects', icon: Folder, text: '我的项目', end: false },
    { to: '/reviews', icon: GitPullRequest, text: mode === 'light' ? '小组审核' : '审核队列', end: false },
    ...(me.collaborationFeatures?.notifications === false ? [] : [{ to: '/notifications', icon: Bell, text: '通知收件箱', end: false }]),
    { to: '/tools', icon: LayoutGrid, text: '更多', end: false },
  ];
  const sectionNames: Record<string, string> = {
    '/': mode === 'light' ? '文档工作台' : '代码工作台', '/projects': '我的项目', '/reviews': mode === 'light' ? '小组审核' : '审核队列', '/tools': '全部功能', '/coding-agent': 'Coding Agent', '/explore': '校内分享', '/leaderboard': 'Star 排行', '/notifications': '通知收件箱', '/organizations': '组织与团队', '/project-tools': '项目工具', '/design': '设计语言', '/help': '使用指南', '/teaching': '课程作业', '/challenges': '揭榜挂帅', '/sites': '静态网站', '/account': '账户设置', '/search': '搜索工作区',
  };
  const sectionName = location.pathname === DOCUMENT_DEMO_PATH ? '文档项目' : location.pathname.startsWith('/repo') ? '项目空间' :
    location.pathname.startsWith('/profile/') ? '个人资料' : location.pathname.startsWith('/moderation/') ? '项目举报受理' :
      sectionNames['/' + location.pathname.split('/')[1]] || '使用指南';

  return (
    <div className="app-layout" data-display-mode={mode} data-sidebar-collapsed={collapsed} style={{ '--sidebar-width': sidebar.width + 'px' } as CSSProperties} onKeyDown={event => {
      if (menuOpen && viewport <= 740 && event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault(); closeMobileNavigation();
      }
    }}>
      <a className="skip-link" href="#main-content">跳转到主要内容</a>
      <header className="mobile-header">
        <Brand small />
        <button className="icon-button" aria-label={menuOpen ? '关闭导航' : '打开导航'} aria-controls="global-navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X /> : <Menu />}
        </button>
      </header>
      {menuOpen && <button className="sidebar-backdrop" aria-label="关闭导航" onClick={closeMobileNavigation} />}
      <aside id="global-navigation" aria-label="珞珈代码导航" aria-hidden={sidebarHidden} inert={sidebarHidden} className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <Brand />
        <div className="sidebar-campus"><SchoolIdentity variant="name" className="sidebar-campus-name" /><span>{mode === 'light' ? '文档协作空间' : '代码协作空间'}</span></div>
        <div className="sidebar-navigation" ref={navigation}>
          <SlidingSelection glass container={navigation} selectedKey={location.pathname} selector="a[aria-current='page']" />
          <div className="nav-label">你的空间</div>
          <nav aria-label="主要导航">
            {links.filter(item => !TRIAL_SITE || !trialCapabilities.some(capability => capability.to === item.to)).map(({ to, icon: Icon, text, end }) => { const selected = end ? location.pathname === to : location.pathname.startsWith(to); return <Link key={to} to={to} onClick={() => setMenuOpen(false)} aria-current={selected ? 'page' : undefined} className={'nav-item' + (selected ? ' active' : '')}><Icon size={18} /><span>{text}</span></Link>; })}
          </nav>
          {TRIAL_SITE && <details className="trial-capability-nav" open={trialCapabilities.some(item => location.pathname.startsWith(item.to))}><summary>未开放能力 <span>3</span></summary><nav aria-label="未开放能力">{trialCapabilities.map(({ to, text, icon: Icon }) => <Link key={to} to={to} className="nav-item" aria-current={location.pathname.startsWith(to) ? 'page' : undefined}><Icon size={17} /><span>{text}<small>本测试站未开放</small></span></Link>)}</nav></details>}
          <div className="sidebar-divider" />
          <div className="nav-label">了解与支持</div>
          <nav aria-label="支持导航">
            {me.collaborationFeatures?.moderateProjectReports && <NavLink to="/moderation/project-reports" className="nav-item"><ShieldCheck size={20} /><span>项目举报受理</span></NavLink>}
            {me.collaborationFeatures?.publicationReview && me.roles?.isReviewer && <NavLink to="/reviews/publication" className="nav-item"><ShieldCheck size={20} /><span>发布审核工作台</span></NavLink>}
            {me.collaborationFeatures?.platformAdministration && me.roles?.isAdmin && <NavLink to="/admin" className="nav-item"><ShieldCheck size={20} /><span>平台管理后台</span></NavLink>}
            <NavLink to="/help" onClick={() => setMenuOpen(false)} className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}><BookOpen size={20} /><span>使用指南</span></NavLink>
          </nav>
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-motto"><SchoolIdentity variant="motto" /></div>
          <div className="user-row">
            <span className="avatar">{me.user?.name.slice(0, 1) || me.user?.login.slice(0, 1)}</span>
            <span className="user-meta"><strong>{me.collaborationFeatures?.publicContributions && me.user ? <Link to={`/profile/${encodeURIComponent(me.user.login)}`}>{me.user.name || me.user.login}</Link> : me.user?.name || me.user?.login}</strong><small>{me.mode === 'demo' ? '示例账号' : '@' + me.user?.login}</small></span>
            {me.mode === 'gitea' && me.collaborationFeatures?.account !== false && <Link to="/account" className="icon-button" title="账户设置" aria-label="账户设置"><Settings2 size={16} /></Link>}
            <button className="icon-button" title="退出登录" aria-label="退出登录" disabled={logout.isPending} onClick={() => logout.mutate()}><LogOut size={17} /></button>
          </div>
          {logout.error && <p role="alert" className="inline-error">退出失败：{logout.error instanceof Error ? logout.error.message : '请重试。'}</p>}
        </div>
      </aside>
      <ResizeHandle panel={sidebar} label="调整左侧导航宽度" className="sidebar-resize-handle" />
      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-location"><button type="button" className="icon-button sidebar-toggle" aria-label={collapsed ? '展开全局导航' : '收起全局导航'} title={collapsed ? '展开珞珈代码导航' : '收起珞珈代码导航'} aria-controls="global-navigation" aria-expanded={!collapsed} onClick={toggleSidebar}>{collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}</button><div className="breadcrumb-site">珞珈代码 <span>/</span><strong>{sectionName}</strong></div></div>
          <div className="topbar-actions"><ModeSwitcher /><NavLink to="/search" end className="icon-button workspace-search-toplink" aria-label="搜索工作区" title="搜索工作区"><Search size={18} /></NavLink><div id="file-assistant-launcher" /><WorkspaceOptions />
            {!TRIAL_SITE && (me.mode === 'demo' || localGitea(me)) && <span className="environment-badge" data-short={me.mode === 'demo' ? '示例环境' : '本机测试'}><span />{me.mode === 'demo' ? '示例环境 · 非正式服务' : '本机协作测试 · 非正式服务'}</span>}
          </div>
        </header>
        <main ref={pageSurface} id="main-content" className={location.pathname === DOCUMENT_DEMO_PATH ? 'page-content document-demo-page-content' : location.pathname.startsWith('/repo') ? 'page-content repo-page-content' : 'page-content'}>
          <Suspense key={location.pathname} fallback={<PagePending />}><Routes><Route path="/projects/new" element={<CreateRepository me={me} />} /><Route path="/repo/:id/:section/*" element={<CollaborationPage me={me} />} />
            <Route path="/" element={<div className={mode === 'professional' ? 'code-workbench-page' : undefined}>
              {mode === 'light' ? <DocumentWorkspace me={me} view="home" recent={recentDocuments} shortcuts={<WorkspaceShortcuts pins={pins} />} />
                : <Workbench me={me} overview shortcuts={<WorkspaceShortcuts pins={pins} />} />}
              {!TRIAL_SITE && me.collaborationFeatures?.publicationReview && <HomeHighlights userId={me.user!.id} />}
              {!TRIAL_SITE && <HomeAssistant key={me.user!.id} me={me} />}
            </div>} />
            <Route path={DOCUMENT_DEMO_PATH} element={mode === 'light' && canUseDocumentDemo(me) ? <DocumentDemoWorkspace me={me} /> : <Navigate to="/" replace />} />
            <Route path="/projects" element={mode === 'light' ? <DocumentWorkspace me={me} view="projects" /> : <Workbench me={me} />} />
            <Route path="/reviews" element={<>{me.collaborationFeatures?.publicationReview && me.roles?.isReviewer && <Link to="/reviews/publication" className="button secondary">发布审核工作台</Link>}<DocumentWorkspace me={me} view="reviews" /></>} />
            <Route path="/reviews/publication" element={<PublicationQueue me={me} />} />
            <Route path="/admin" element={<PlatformAdministration me={me} />} />
            <Route path="/tools" element={<WorkspaceToolDirectory me={me} pins={pins} />} />
            <Route path="/coding-agent" element={<CodingAgentHub me={me} />} />
            <Route path="/teaching/*" element={TRIAL_SITE ? <TrialCapabilities path="/teaching" /> : <CampusPage key={`teaching:${me.user!.id}`} me={me} kind="assignment" />} />
            <Route path="/challenges/*" element={TRIAL_SITE ? <TrialCapabilities path="/challenges" /> : <CampusPage key={`challenges:${me.user!.id}`} me={me} kind="challenge" />} />
            <Route path="/sites" element={TRIAL_SITE ? <TrialCapabilities path="/sites" /> : <StaticSites key={me.user!.id} me={me} />} />
            <Route path="/sites/ai-deploy" element={TRIAL_SITE ? <TrialCapabilities path="/sites" /> : <PagesAgentDeploy me={me} />} />
            <Route path="/explore" element={<ProjectsPage me={me} scope="campus" />} />
            <Route path="/leaderboard" element={<StarLeaderboard me={me} />} />
            <Route path="/notifications" element={me.collaborationFeatures?.notifications === false ? <p>当前环境尚未开放通知。</p> : <Notifications key={me.user!.id} me={me} />} />
            <Route path="/search" element={<WorkspaceSearch key={`${me.user!.id}:${me.giteaUrl}`} me={me} />} />
            <Route path="/account" element={me.collaborationFeatures?.account === false ? <p>当前环境尚未开放账户设置。</p> : <AccountSettings key={`${me.user!.id}:${me.giteaUrl}`} me={me} />} />
            <Route path="/profile/:login" element={<PublicActivityProfile me={me} />} />
            <Route path="/moderation/project-reports/*" element={<ProjectModeration me={me} />} />
            <Route path="/project-tools" element={<ProjectTools key={me.user!.id} me={me} />} /><Route path="/organizations" element={<OrganizationMemberships key={me.user!.id} me={me} />} />
            <Route path="/repo/:id" element={<RepoPageView me={me} onDocumentRead={rememberDocument} />} />
            <Route path="/help" element={<HelpPage key={me.user!.id} me={me} />} />
            <Route path="/design" element={<DesignPage />} />
            <Route path="*" element={<Empty title="这一页还不存在" description="换个入口，继续探索。" action={<Link className="button primary" to="/">返回工作台</Link>} />} />
          </Routes></Suspense>
        </main>
        <footer className="page-footer"><span>珞珈代码 <i>·</i> 知识因分享而生长</span><span>{me.mode === 'demo' ? '示例环境' : '校园代码协作空间'} <i>·</i> <Link to="/help">使用指南</Link></span></footer>
      </div>
      <div id="file-assistant-panel" />
    </div>
  );
}

function ProjectsPage({ me, scope }: { me: MeResponse; scope: 'mine' | 'campus' }) {
  const search = useRepositoryQuery(), { query, page, sort, filter, language, college, topic } = search;
  const repos = useQuery({
    queryKey: ['repos', me.user!.id, scope, query, page, 12, sort, filter, language, college, topic],
    queryFn: ({ signal }) => request<RepoPage>(`${API}/repos?${new URLSearchParams({
      scope,
      query,
      page: String(page),
      limit: '12',
      ...(sort !== 'updated' ? { sort } : {}),
      ...(filter !== 'all' ? { filter } : {}),
      ...(language ? { language } : {}),
      ...(college ? { college } : {}),
      ...(topic ? { topic } : {}),
    })}`, signal),
  });
  const pages = Math.max(1, Math.ceil((repos.data?.total || 0) / 12));
  return <><div className="page-heading"><div><h1>校内分享</h1></div><Link to="/projects/new" className="button primary"><Plus size={17} />创建项目</Link></div>
    {repos.data?.limited && <p className="muted" role="status">语言筛选仅检查了前 500 个匹配项目，可输入关键词缩小范围。</p>}
    <div className="projects-toolbar"><RepositorySearch state={search} scope={scope} /><Link className="text-link" to="/leaderboard"><Trophy size={14} />Star 排行</Link></div>
    <div className="list-description"><span>{repos.data ? `共 ${repos.data.total} 个匹配项目` : '正在查找项目'}</span><span><ShieldCheck size={13} />分享范围：已登录的校内用户</span></div>
    {repos.isPending ? <Loading /> : repos.error ? <ErrorState error={repos.error} retry={() => repos.refetch()} /> : repos.data.items.length ? <div className="repo-grid">{repos.data.items.map(repo => <RepoCard key={repo.id} repo={repo} />)}</div> : <Empty title={query ? '没有找到匹配的项目' : (language || college || topic) ? '没有符合筛选条件的项目' : filter === 'starred' ? '还没有可显示的收藏项目' : filter === 'owned' ? '还没有你分享的项目' : '等待第一份校内分享'} description={search.hasFilters ? '试试其他关键词或清除筛选。' : '项目负责人开启校内分享后，有效平台账号就能在这里找到项目。'} action={search.hasFilters ? <button className="button secondary" onClick={search.reset}>{query ? '清空搜索' : '清除筛选'}</button> : <Link className="button secondary" to="/projects">查看我的项目 <ArrowRight size={16} /></Link>} />}
    {repos.data && pages > 1 && <div className="pagination"><button className="button secondary" disabled={page <= 1} onClick={() => search.setPage(page - 1)}>上一页</button><span>第 {page} / {pages} 页</span><button className="button secondary" disabled={page >= pages} onClick={() => search.setPage(page + 1)}>下一页</button></div>}
    <div className="inline-guidance"><Users size={18} /><p>全校分享由项目负责人主动开启。分享后，校内用户能够读取代码及其提交历史。 <Link to="/help">了解权限与协作</Link></p></div></>;
}

function readStoredExpansion(key: string): string[] { try { const value: unknown = JSON.parse(sessionStorage.getItem(key) || '[]'); return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []; } catch { return []; } }
function TreeFolder({ entry, repoId, commit, selected, expanded, toggle, openFile, depth, userId }: { entry: TreeEntry; repoId: string; commit: string; selected: string; expanded: string[]; toggle: (path: string) => void; openFile: (path: string) => void; depth: number; userId: number }) {
  const isFolder = entry.type === 'dir'; const isOpen = expanded.includes(entry.path);
  const children = useQuery({ queryKey: ['tree', userId, repoId, commit, entry.path], queryFn: ({ signal }) => request<TreeResponse>(`${API}/repos/${repoId}/tree?${new URLSearchParams({ ref: commit, path: entry.path })}`, signal), enabled: isFolder && isOpen });
  return <li><button className={`tree-item ${selected === entry.path ? 'selected' : ''}`} style={{ paddingLeft: `${12 + depth * 15}px` }} onClick={() => isFolder ? toggle(entry.path) : openFile(entry.path)} aria-expanded={isFolder ? isOpen : undefined} title={entry.path}>{isFolder ? <><ChevronRight className={isOpen ? 'expanded-arrow' : ''} size={12} /><Folder size={15} /></> : <><span className="tree-spacer" /><FileCode2 size={15} /></>}<span>{entry.name}</span></button>{isFolder && isOpen && <ul className="tree-list">{children.isPending ? <li className="tree-loading">正在加载…</li> : children.error ? <li className="tree-loading"><button className="text-link" onClick={() => children.refetch()}>加载失败，重试</button></li> : children.data.entries.map(child => <TreeFolder key={child.path} entry={child} repoId={repoId} commit={commit} selected={selected} expanded={expanded} toggle={toggle} openFile={openFile} depth={depth + 1} userId={userId} />)}</ul>}</li>;
}
function RepoPageView({ me, onDocumentRead }: { me: MeResponse; onDocumentRead: (item: RecentDocument) => void }) {
  const { mode } = useDisplayMode();
  const codePanel = useElementWidth<HTMLDivElement>();
  const treePanel = usePanelWidth(TREE_SIZE_KEY, 240, 180, Math.max(180, Math.min(560, Math.floor((codePanel.width || 900) - 380))));
  const { id = '' } = useParams(); const [params, setParams] = useSearchParams(); const ref = params.get('ref') || ''; const explicitPath = params.get('path') || ''; const branch = params.get('branch') || ''; const [treeOpen, setTreeOpen] = useState(() => window.innerWidth >= 960); const [linkCopied, setLinkCopied] = useState(false); const [linkError, setLinkError] = useState(false);
  const view = params.get('view');
  const light = view === 'documents' || (view !== 'code' && mode === 'light');
  useEffect(() => { const collapse = () => setTreeOpen(false); window.addEventListener(COLLAPSE_TREE_EVENT, collapse); return () => window.removeEventListener(COLLAPSE_TREE_EVENT, collapse); }, []);
  const queryClient = useQueryClient();
  const repo = useQuery({ queryKey: ['repo', me.user!.id, id], queryFn: ({ signal }) => request<Repository>(`${API}/repos/${id}`, signal) });
  const live = me.mode === 'gitea';
  const rootRef = live ? ref : ref || repo.data?.defaultBranch || '';
  const root = useQuery({
    queryKey: ['tree', me.user!.id, id, rootRef, ''],
    queryFn: ({ signal }) => {
      if (!live) return request<RepositoryBrowseResponse>(`${API}/repos/${id}/tree?${new URLSearchParams({ ref: rootRef, path: '' })}`, signal);
      const query = new URLSearchParams();
      if (ref) query.set('ref', ref);
      if (explicitPath) query.set('path', explicitPath);
      else if (!light) query.set('readme', '1');
      return request<RepositoryBrowseResponse>(`${API}/repos/${id}/browse?${query}`, signal);
    },
    enabled: live ? !repo.error && !repo.data?.empty : !!repo.data && !repo.data.empty,
    staleTime: 3000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
  const requestedRef = ref || root.data?.ref || repo.data?.defaultBranch || '';
  const commit = root.data?.commitSha || '';
  const candidateBranch = branch || (!ref || !/^[a-f0-9]{40}$/i.test(ref) ? requestedRef : '');
  const editBranch = params.get('kind') !== 'tag' && root.data?.branches.includes(candidateBranch) ? candidateBranch : '';
  const folder = light ? (explicitPath ? explicitPath.split('/').slice(0, -1).join('/') : params.get('folder') || '') : '';
  const readme = root.data?.entries.find(entry => entry.type === 'file' && entry.name.toLowerCase() === 'readme.md')?.path;
  const firstDocument = root.data?.entries.find(entry => entry.type === 'file' && /\.(docx?|pdf|odt|xlsx?|pptx?)$/i.test(entry.name))?.path
    || root.data?.entries.find(entry => entry.type === 'file' && /\.(txt|csv|tsv)$/i.test(entry.name))?.path
    || root.data?.entries.find(entry => entry.type === 'file' && !!documentKind(entry.path))?.path;
  const browseOnly = params.get('browse') === '1';
  const path = explicitPath || (me.mode === 'demo' && light && !folder && !browseOnly ? firstDocument || '' : '');
  const storageKey = `tree-expanded:${me.user!.id}:${id}:${commit}`;
  const [expandedState, setExpandedState] = useState<{ key: string; paths: string[] }>({ key: '', paths: [] });
  const expanded = expandedState.key === storageKey ? expandedState.paths : readStoredExpansion(storageKey);
  const setExpanded = (paths: string[]) => { setExpandedState({ key: storageKey, paths }); try { sessionStorage.setItem(storageKey, JSON.stringify(paths)); } catch {} };
  useEffect(() => {
    if (light || !root.data || !commit) return;
    const next = new URLSearchParams(params);
    if (ref !== commit) {
      // Address canonicalization does not change the snapshot already read for this page.
      queryClient.setQueryData(['tree', me.user!.id, id, commit, ''], { ...root.data, ref: commit });
      next.set('ref', commit);
      if (!branch) next.set('branch', requestedRef);
    }
    if (!path && readme) next.set('path', readme);
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [light, root.data, commit, ref, path, readme, branch, requestedRef, params, setParams, queryClient, me.user, id]);
  const file = useQuery({
    queryKey: ['file', me.user!.id, id, commit, path],
    queryFn: async ({ signal }) => {
      const preview = root.data?.initialFile;
      if (preview?.commitSha === commit && preview.path === path) return preview;
      return request<FileResponse>(`${API}/repos/${id}/file?${new URLSearchParams({ commit, path })}`, signal);
    },
    enabled: !!commit && !!path && !repo.error && !root.error,
    staleTime: 3000,
  });
  const comparing = !!params.get('compare');
  useEffect(() => {
    if (light && !ref && !comparing && !repo.error && !file.error && file.data && file.data.commitSha === commit && file.data.path === path && documentKind(path)) {
      onDocumentRead({ repoId: Number(id), path });
    }
  }, [light, ref, comparing, repo.error, file.data, file.error, id, commit, path, onDocumentRead]);
  const openFile = (nextPath: string) => { const next = new URLSearchParams(params); next.set('ref', commit); next.set('path', nextPath); setParams(next); if (window.innerWidth < 960) setTreeOpen(false); };
  const switchVersion = (value: RepositoryRef) => { setParams({ ref: value.commitSha, branch: value.name, kind: value.kind, ...(view ? { view } : {}), ...(light ? { browse: '1' } : {}) }); };
  const onEdited = (result: WebChangeResult) => {
    const next = new URLSearchParams(params);
    next.set('ref', result.commitSha);
    next.set('branch', result.branch);
    next.set('kind', 'branch');
    setParams(next, { replace: true });
  };
  const copyLink = async () => { try { const url = new URL(window.location.href); url.searchParams.set('ref', commit); url.searchParams.delete('branch'); url.searchParams.delete('kind'); await navigator.clipboard.writeText(url.toString()); setLinkError(false); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 1800); } catch { setLinkError(true); } };
  if (repo.isPending) return <Loading text="正在打开项目…" />;
  if (repo.error) return <ErrorState error={repo.error} retry={() => repo.refetch()} />;
  const data = repo.data;
  const editTarget = editBranch && data.permissions.write && !data.archived && me.collaborationFeatures?.webWrite
    ? { repoId: data.id, branch: editBranch, csrfToken: me.csrfToken, onSaved: onEdited }
    : undefined;
  if (data.empty) {
    const canStart = data.permissions.write && !data.archived;
    const webStart = canStart && me.collaborationFeatures?.webWrite;
    const nativeStart = canStart && !webStart && me.mode === 'gitea' && data.htmlUrl;
    return (
    <>
      <Link to="/projects" className="back-link"><ArrowLeft size={14} />返回项目</Link>
      <div className="page-heading">
        <div><div className="repo-owner">{data.owner}</div><h1>{data.name}</h1></div>
        <div className="repo-heading-actions"><Tag visibility={data.visibility} /><RepositoryStar key={`star:${me.user!.id}:${data.id}`} me={me} repo={data} /><RepositoryWatch key={`${me.user!.id}:${data.id}`} me={me} repo={data} /></div>
      </div>
      {data.description && <p className="repo-description">{data.description}</p>}
      <RepoMetadataBadges repo={data} maxTopics={10} />
      <RepositoryNav repo={data} reports={me.collaborationFeatures?.projectReports} publication={me.collaborationFeatures?.publicationReview && data.ownerId === me.user?.id} /><ArchivedNotice repo={data} />
      <Empty
        title={light ? '这个项目还没有文件' : canStart ? '上传第一份代码，开始协作' : '等待项目成员上传代码'}
        description={webStart ? (light ? '添加首批文件后，成员就能在这里查看。' : '完成首次提交后，即可在这里浏览代码。')
          : nativeStart ? '当前环境的首次上传需在 Gitea 完成。上传后可回到这里继续协作。'
          : canStart ? '当前环境暂未开放网页首次上传。' : '项目成员上传后，内容会显示在这里。'}
        action={
          <div className="empty-project-actions">
            {webStart && <Link className="button primary" to={`/repo/${data.id}/upload?view=code`}>{light ? '网页上传首批文件' : '网页上传第一份代码'}</Link>}
            {nativeStart && <a className="button secondary" href={data.htmlUrl} target="_blank" rel="noreferrer"><ExternalLink size={16} aria-hidden="true" />在 Gitea 中完成首次上传</a>}
            <Link className="text-link" to="/help">查看上传与协作步骤 <ArrowRight size={15} /></Link>
          </div>
        }
      />
    </>
    );
  }
  if (light) {
    const compare = params.get('compare') || '';
    const href = (target?: string, source = commit) => {
      const query = new URLSearchParams(params);
      if (target) { query.set('ref', source); query.set('path', path); query.set('compare', target); }
      else query.delete('compare');
      return `/repo/${id}${query.size ? '?' + query : ''}`;
    };
    return <>
    <Link to="/projects" className="back-link"><ArrowLeft size={14} />返回项目</Link>
      <div className="repository-heading">
        <div className="repository-title"><div><div className="repo-owner">{data.owner}</div><h1>{data.name}</h1></div><Tag visibility={data.visibility} /></div>
        <div className="repo-heading-actions"><RepositoryStar key={`star:${me.user!.id}:${data.id}`} me={me} repo={data} /><RepositoryWatch key={`${me.user!.id}:${data.id}`} me={me} repo={data} /></div>
      </div>
      {data.description && <p className="repo-description">{data.description}</p>}
      <RepoMetadataBadges repo={data} maxTopics={10} />
    <RepositoryNav repo={data} currentFile={path} reports={me.collaborationFeatures?.projectReports} publication={me.collaborationFeatures?.publicationReview && data.ownerId === me.user?.id} /><ArchivedNotice repo={data} />
    {root.isPending ? <Loading text="正在读取项目文件…" /> : root.error ? <ErrorState error={root.error} retry={() => root.refetch()} /> :
      <LightProjectFiles repo={data} userId={me.user!.id} root={root.data} refName={branch || (/^[a-f\d]{40}$/i.test(requestedRef) ? data.defaultBranch : requestedRef)} refKind={params.get('kind') || undefined} fixed={!!ref} folder={folder} path={path} focused={!!compare && !!path} alternate={view === 'documents'}
        versionControls={<RepositoryVersionPicker key={`${me.user!.id}:${data.id}`} me={me} repo={data} name={branch || requestedRef} kind={params.get('kind') === 'tag' ? 'tag' : 'branch'} select={switchVersion} />}>
        {path && (file.isPending ? <Loading text="正在读取文件…" /> : file.error ?
          file.error instanceof ApiFailure && file.error.status === 404 ? <p className="light-files-notice" role="alert">这个版本中找不到该文件。 <Link to={`/repo/${id}?${new URLSearchParams({ ...(ref ? { ref: commit } : {}), ...(view === 'documents' ? { view } : {}), browse: '1' })}`}>查看该版本的全部文件</Link></p>
          : <ErrorState error={file.error} retry={() => file.refetch()} />
          : compare ? <DocumentVersionComparison repo={data} userId={me.user!.id} first={file.data} target={compare} back={href()} />
          : <FileViewer key={`${id}:${file.data.commitSha}:${file.data.path}`} file={file.data} compact
              compareUrl={ref ? href('current') : undefined} officeReader={live}
              documentTools={live && <div className="ac-file-tools" key={`${me.user!.id}:${id}:${path}:${ref || 'current'}`}>
                {!ref && !data.archived && data.permissions.write && me.collaborationFeatures?.documentUpload &&
                  <DocumentVersionUpload me={me} repo={data} path={path} commit={commit} size={file.data.size} />}
                <DocumentFileHistory repoId={data.id} userId={me.user!.id} path={path} commit={commit} compareUrl={selected => href(commit, selected)} />
              </div>} />)}
      </LightProjectFiles>}
    <FileAssistant key={`ai:${me.user!.id}:${id}`} repoId={id} repoName={data.name} commit={commit} currentPath={path} me={me} />
    </>;
  }
  const codeContext = new URLSearchParams();
  if (commit) codeContext.set('ref', commit);
  if (path) codeContext.set('path', path);
  if (params.get('kind') === 'tag') {
    codeContext.set('kind', 'tag');
    if (branch) codeContext.set('branch', branch);
  } else if (editBranch) codeContext.set('branch', editBranch);
  return <><Link to="/projects" className="back-link"><ArrowLeft size={14} />返回项目</Link><div className="repository-heading"><div className="repository-title"><span className="large-repo-icon"><Folder size={25} strokeWidth={1.4} /></span><div><div className="repo-owner">{data.owner}</div><h1>{data.name}</h1></div><Tag visibility={data.visibility} /></div><div className="repo-heading-actions"><RepositoryStar key={`star:${me.user!.id}:${data.id}`} me={me} repo={data} /><RepositoryWatch key={`${me.user!.id}:${data.id}`} me={me} repo={data} /></div></div><p className="repo-description">{data.description || '这个项目还没有填写描述。'}</p><RepoMetadataBadges repo={data} maxTopics={10} /><RepositoryNav repo={data} codeContext={codeContext} reports={me.collaborationFeatures?.projectReports} publication={me.collaborationFeatures?.publicationReview && data.ownerId === me.user?.id} /><ArchivedNotice repo={data} /><div className="code-actionbar"><div className="code-branch-actions"><button className="button secondary directory-toggle" aria-label={treeOpen ? '折叠文件目录' : '展开文件目录'} aria-expanded={treeOpen} onClick={() => setTreeOpen(!treeOpen)}><Files size={18} /><span>文件目录</span></button><RepositoryVersionPicker key={`${me.user!.id}:${data.id}`} me={me} repo={data} name={branch || requestedRef} kind={params.get('kind') === 'tag' ? 'tag' : 'branch'} select={switchVersion} />{commit && <span className="commit-badge" title={commit}><GitCommitHorizontal size={15} />{commit.slice(0, 8)}</span>}</div><div className="repository-download-actions"><Link className="button small secondary" to={codeHistoryHref(data.id, codeContext)}>对比提交</Link><RepositoryDownload repoId={id} commit={commit} showClone fixedLink={commit ? copyLink : undefined} linkCopied={linkCopied} /><button className="button small secondary wide-fixed-link" disabled={!commit} onClick={copyLink}>{linkCopied ? <Check size={14} /> : <Link2 size={14} />}{linkCopied ? '已复制链接' : '固定版本链接'}</button></div></div>{linkError && <p className="inline-error">复制失败。地址栏已经包含固定版本，可以直接复制。</p>}{root.isPending ? <Loading text="正在读取项目目录…" /> : root.error ? <ErrorState error={root.error} retry={() => root.refetch()} /> : <div ref={codePanel.ref} style={{ '--tree-width': treePanel.width + 'px' } as CSSProperties} className={`code-workspace ${treeOpen ? '' : 'tree-collapsed'}`}>{treeOpen && <aside className="file-tree"><header><span>项目文件</span><button className="icon-button" onClick={() => setExpanded([])} title="折叠所有文件夹" aria-label="折叠所有文件夹"><ChevronsLeft size={15} /></button></header><div className="tree-scroll"><div className="tree-root"><Folder size={15} /><span>{data.name}</span></div><ul className="tree-list">{root.data.entries.map(entry => <TreeFolder key={entry.path} entry={entry} repoId={id} commit={commit} selected={path} expanded={expanded} toggle={folder => setExpanded(expanded.includes(folder) ? expanded.filter(item => item !== folder) : [...expanded, folder])} openFile={openFile} depth={0} userId={me.user!.id} />)}</ul>{root.data.entries.length === 0 && <p className="tree-loading">项目还没有文件。</p>}</div><div className="tree-bottom"><LockKeyhole size={12} />依照当前账号权限读取</div></aside>}{treeOpen && <ResizeHandle panel={treePanel} label="调整代码目录宽度" className="tree-resize-handle" />}<div className="code-main"><div className="file-breadcrumb"><Code2 size={14} /><span>{data.name}</span>{path.split('/').filter(Boolean).map((part, index) => <span className="path-part" key={index}><ChevronRight size={12} />{part}</span>)}</div>{!path ? <Empty title="选择一个文件，开始阅读" description={root.data.entries.length ? '从左侧目录打开文件。当前目录与文件将使用同一个提交版本。' : '项目目前为空。连接 Gitea 后可以上传第一份代码。'} /> : file.isPending ? <Loading text="正在读取文件…" /> : file.error ? <ErrorState error={file.error} retry={() => file.refetch()} /> : <FileViewer key={`${id}:${file.data.commitSha}:${file.data.path}`} file={file.data} editTarget={editTarget} blameAccount={me.collaborationFeatures?.codeBlame ? me.user!.id + ":" + me.csrfToken : undefined} />}</div></div>}<FileAssistant key={`ai:${me.user!.id}:${id}`} repoId={id} repoName={data.name} commit={commit} currentPath={path} me={me} /><div className="code-footnote"><ShieldCheck size={14} /><span>当前为代码浏览。使用上方上传代码、问题讨论与修改审核进行协作。</span></div></>;
}

function DesignPage() { return <div className="reading-page design-page"><div className="page-heading"><div><div className="eyebrow">校园气质，融入日常协作</div><h1>清晰，也有温度<span className="heading-period">。</span></h1><p>珞珈代码 · 第一版设计语言与组件参考</p></div></div><div className="design-hero"><div className="section-kicker">LUOJIA · DESIGN NOTES</div><h2>留白，让思想呼吸。<br />秩序，让创造发生。</h2><img src="/luojia-landscape.svg" alt="原创校园意象线稿" /></div><section className="design-section"><h2>01 / 从学校品牌出发</h2><p>品牌色采用武汉大学官方公布的珞珈蓝与珞珈绿。工作台采用冷灰白背景与紧凑布局；校园建筑线描保留在导航与登录页。</p><div className="color-swatches"><div style={{ background: '#002554', color: 'white' }}><strong>珞珈蓝</strong><code>#002554</code></div><div style={{ background: '#115740', color: 'white' }}><strong>珞珈绿</strong><code>#115740</code></div><div style={{ background: '#f8fafc' }}><strong>冷灰白 · 工作区</strong><code>#F8FAFC</code></div></div><p className="source-note">官方品牌参考：<a href="https://www.whu.edu.cn/xxgk/wdbs.htm" target="_blank" rel="noreferrer">武汉大学官方标识 <ArrowUpRight size={12} /></a>。页头校徽、侧栏校名和校训、登录页组合标识均取自武汉大学标识素材，深色界面使用官方反白版。校园线描用于页面装饰。</p></section><section className="design-section"><h2>02 / 以阅读为中心</h2><div className="type-sample"><h3>每一行代码，都可以成为新的起点。</h3><p>正文和工作台控件采用系统中文无衬线体；登录介绍和空状态保留少量宋体；仓库路径、分支和提交编号使用等宽字体。正文保持清晰对比，代码区域不加入装饰背景。</p><code>const idea = await createTogether();</code></div></section><section className="design-section"><h2>03 / 有明确含义的组件</h2><div className="component-demo"><Link className="button primary" to="/projects"><Folder size={16} />主要操作</Link><Link className="button secondary" to="/help">次要操作 <ArrowRight size={16} /></Link><button className="button secondary" disabled>不可用状态</button><Tag visibility="private" /><Tag visibility="campus" /></div><p>可见性同时使用文字和图标表达。所有交互提供键盘焦点，错误与空状态提供清楚的下一步。</p><div className="demo-empty"><Empty title="想法，正在这里萌芽" description="项目为空时，说明当前状态，并给出可以采取的行动。" action={<Link className="text-link" to="/help">了解如何开始 <ArrowRight size={14} /></Link>} /></div></section></div>; }

export default function App() { const location = useLocation(), me = useMe(); if (me.isPending) return <div className="startup"><Brand /><PagePending /></div>; if (me.error) return <div className="startup"><Brand /><ErrorState error={me.error} retry={() => me.refetch()} /></div>; if (!TRIAL_SITE && [pagesAgentConnect, vsixSignalsConnect].includes(location.pathname)) return <Suspense fallback={<PagePending />}><PagesAgentConnect key={location.pathname} me={me.data} workbench={location.pathname === vsixSignalsConnect} /></Suspense>; return me.data.user ? <DisplayModeProvider key={me.data.user.id} userId={me.data.user.id} serviceMode={me.data.mode}><NextStepProvider key={me.data.user.id} userId={me.data.user.id}><Shell me={me.data} /></NextStepProvider></DisplayModeProvider> : location.pathname === "/help" ? <div className="public-help"><header><Brand /><AppearancePicker /><Link className="button secondary" to="/">返回登录</Link></header><main><Suspense fallback={<PagePending />}><HelpPage me={me.data} /></Suspense></main></div> : <Login me={me.data} />; }
