import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, CircleHelp, Clipboard, Code2, ExternalLink, File, FileCode2, Files, Folder, GitBranch, GitCommitHorizontal, GitPullRequest, Globe2, Home, LibraryBig, Link2, LoaderCircle, LockKeyhole, LogOut, Menu, Palette, Plus, Search, ShieldCheck, Sparkles, Users, X } from 'lucide-react';
import type { FileResponse, MeResponse, RepoPage, Repository, TreeEntry, TreeResponse } from '../shared/contracts';
import FileViewer from './FileViewer';
import FileAssistant from './FileAssistant';
import { ResizeHandle, SlidingSelection, SIDEBAR_SIZE_KEY, TREE_SIZE_KEY, resetWorkspaceLayout, useElementWidth, usePanelWidth, useViewportWidth } from './Workspace';
import './reader.css';
import { API, ApiFailure, request } from './api';
import { CollaborationPage, CreateRepository, RepositoryNav } from './Collaboration';

const localGitea = (me: MeResponse) => me.mode === 'gitea' && /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(me.giteaUrl);
function useMe() { return useQuery({ queryKey: ['me'], queryFn: ({ signal }) => request<MeResponse>(`${API}/me`, signal) }); }
const dateLabel = (value: string) => new Date(value).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
const languageClass = (value: string) => ({ Python: 'python', TypeScript: 'typescript', JavaScript: 'javascript', Go: 'go', Markdown: 'markdown', Jupyter: 'python' }[value] || 'other');
const sizeLabel = (size: number) => size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;

function Brand({ small = false }: { small?: boolean }) { return <Link to="/" className={`brand ${small ? 'small' : ''}`} aria-label="珞珈代码首页"><span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 42 42" fill="none"><path d="m8 17 13-9 13 9M6 20h30M10 23v10m7-10v10m8-10v10m7-10v10M6 35h30M15 15v-3m12 3v-3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="M16 26 13 29l3 3m10-6 3 3-3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg></span><span><strong>珞珈代码<span className="brand-dot">.</span></strong><small>LUOJIA CODE</small></span></Link>; }
function Tag({ visibility }: { visibility: Repository['visibility'] }) { return <span className={`visibility ${visibility}`} title={visibility === 'private' ? '仅项目成员能够读取' : '登录的校内用户能够读取'}>{visibility === 'private' ? <LockKeyhole size={11} /> : <Globe2 size={11} />}{visibility === 'private' ? '成员可见' : '全校可见'}</span>; }
function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) { const message = error instanceof Error ? error.message : '暂时无法读取内容。'; return <div className="state-card" role="alert"><ShieldCheck size={30} /><h3>{error instanceof ApiFailure && error.status === 404 ? '项目或内容不可访问' : '暂时无法加载'}</h3><p>{message}</p>{retry && <button className="button secondary" onClick={retry}>重新尝试</button>}<Link className="text-link" to="/projects">返回项目列表 <ArrowRight size={14} /></Link></div>; }
function Loading({ text = '正在读取内容…' }: { text?: string }) { return <div className="loading" role="status"><LoaderCircle className="spin" size={20} />{text}</div>; }
function Empty({ title = '这里还没有项目', description = '创建一个项目，开始记录你的想法。', action }: { title?: string; description?: string; action?: ReactNode }) { return <div className="state-card"><Folder size={30} /><h3>{title}</h3><p>{description}</p>{action}</div>; }
function NativeAction({ href, mode, children, className = 'button secondary' }: { href: string; mode?: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false); const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    close.current?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
      if (event.key !== 'Tab') return;
      const dialog = close.current?.closest('[role="dialog"]');
      const controls = dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]');
      if (!controls?.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handler);
    return () => { document.removeEventListener('keydown', handler); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, [open]);
  return <>{mode === 'gitea' ? <a className={className} href={href}>{children}</a> : <button className={className} onClick={() => setOpen(true)}>{children}</button>}{open && <div className="modal-backdrop" onClick={() => setOpen(false)}><section className="modal" role="dialog" aria-modal="true" aria-label="示例环境说明" onClick={e => e.stopPropagation()}><button ref={close} className="icon-button modal-close" onClick={() => setOpen(false)} aria-label="关闭说明"><X size={20} /></button><span className="section-kicker">示例环境</span><h2>协作，从连接开始。</h2><p>项目导航已提供创建项目、成员管理、问题讨论和修改审核。此处是高级 Git 协作空间入口，真实模式下连接 Gitea。</p><p className="muted">示例协作数据仅在内存中保存，重启后清空。不会创建真实 Gitea 项目或提交代码。</p><Link className="button primary" to="/help" onClick={() => setOpen(false)}>了解协作流程 <ArrowRight size={16} /></Link></section></div>}</>;
}

function CollaborationGuide({ me }: { me: MeResponse }) {
  const [selected, setSelected] = useState(0);
  const stepTrack = useRef<HTMLDivElement>(null);
  const steps = [
    {
      label: '创建项目',
      title: '为代码准备一个项目',
      description: '填写项目名称和说明，先以成员可见的范围开始。课程作业、科研实验和个人创作都可以各自建立项目。',
      detail: '在创建页面确认可见性，再保存项目。',
      action: '前往创建项目',
      icon: Folder,
    },
    {
      label: '上传代码',
      title: '把第一份代码放进去',
      description: '打开项目的协作空间，使用网页上传文件，或按页面提示通过 Git 推送代码。每次提交都写一句修改说明。',
      detail: '先选择一个你拥有写入权限的项目。',
      action: '选择项目上传代码',
      icon: GitCommitHorizontal,
    },
    {
      label: '邀请成员',
      title: '让伙伴加入同一个项目',
      description: '项目负责人进入项目设置，添加协作成员并分配权限。加入后，成员可以按授权阅读代码或提交修改。',
      detail: '需要邀请权限时，请联系项目负责人。',
      action: '选择项目管理成员',
      icon: Users,
    },
    {
      label: '审核修改',
      title: '一起讨论，再合并修改',
      description: '在协作空间提交分支修改并发起修改审核。伙伴可以查看差异、留下意见，再由有权限的成员合并。',
      detail: '进入项目后，选择“修改审核”继续。',
      action: '选择项目查看审核',
      icon: GitPullRequest,
    },
  ];
  const current = steps[selected];

  return (
    <section className="collaboration-guide" aria-labelledby="collaboration-guide-title">
      <div className="collaboration-guide-heading">
        <div>
          <h2 id="collaboration-guide-title">完成你的第一次协作</h2>
          <p>从创建项目到审核修改，选择一步查看怎么做。</p>
        </div>
        <Link className="text-link" to="/help">完整使用指南 <ArrowUpRight size={15} /></Link>
      </div>
      <div className="selection-track" ref={stepTrack}>
        <SlidingSelection container={stepTrack} selectedKey={selected} selector="button[aria-pressed='true']" />
        <ol className="collaboration-guide-steps" aria-label="协作步骤">
        {steps.map((step, index) => (
          <li key={step.label}>
            <button
              type="button"
              aria-pressed={selected === index}
              aria-controls="collaboration-guide-detail"
              onClick={() => setSelected(index)}
            >
              <span className="collaboration-step-number">{index + 1}</span>
              <step.icon size={18} aria-hidden="true" />
              <span>{step.label}</span>
            </button>
          </li>
        ))}
        </ol>
      </div>
      <div className="collaboration-guide-detail" id="collaboration-guide-detail" aria-live="polite" aria-atomic="true">
        <div key={selected}>
          <h3>{current.title}</h3>
          <p>{current.description}</p>
          <span className="collaboration-guide-note"><ShieldCheck size={14} aria-hidden="true" />{current.detail}</span>
        </div>
        {selected === 0 ? (
          <Link to="/projects/new" className="button primary">
            {current.action} <ArrowRight size={16} />
          </Link>
        ) : (
          <Link className="button primary" to="/projects">{current.action} <ArrowRight size={16} /></Link>
        )}
      </div>
    </section>
  );
}

function Login({ me }: { me: MeResponse }) {
  const client = useQueryClient();
  const login = useMutation({ mutationFn: (login: string) => request('/auth/demo', undefined, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ login }) }), onSuccess: async () => { client.removeQueries({ predicate: q => q.queryKey[0] !== 'me' }); await client.invalidateQueries({ queryKey: ['me'] }); } });
  return <main className="login-page"><header className="login-header"><Brand /><span className="environment-badge">{me.mode === 'demo' ? '示例环境 · 非正式服务' : localGitea(me) ? '本机协作测试 · 非正式服务' : '武汉大学师生代码协作平台'}</span></header><section className="login-layout"><div className="login-copy"><div className="eyebrow"><span /> 让知识相遇，让想法生长</div><h1>每一行代码，<br />都可以成为<br /><em>新的起点。</em></h1><p>在珞珈，共同探索代码的可能。<br />记录灵感，分享知识，让教学与科研在协作中向前。</p><div className="login-caption"><span className="caption-line" /> 求知 · 创造 · 共享</div></div><div className="login-card"><span className="section-kicker">WELCOME TO LUOJIA CODE</span><h2>从这里，开启协作</h2><p>属于武汉大学师生的代码空间。</p>{me.mode === 'demo' ? <><div className="demo-note"><Sparkles size={18} /><span>当前为示例环境，使用虚构项目与示例身份。学校统一登录尚未接入。</span></div><button className="button primary full-width" disabled={login.isPending} onClick={() => login.mutate('lin')}>{login.isPending ? <LoaderCircle className="spin" size={17} /> : <>进入示例工作台 <ArrowRight size={17} /></>}</button><div className="demo-accounts"><span>其他示例身份</span><button disabled={login.isPending} onClick={() => login.mutate('zhou')}>周老师</button><button disabled={login.isPending} onClick={() => login.mutate('chen')}>陈同学</button></div><p className="login-small">不同身份拥有不同项目权限，可用于验证成员可见与全校分享。</p></> : <><a className="button primary full-width" href="/auth/login">登录代码平台 <ArrowRight size={17} /></a><p className="login-small">通过代码服务授权访问。学校账号接入情况以学校正式配置为准。</p>{localGitea(me) && <div className="local-mode-note">这里可以创建并保存真实项目。请双击项目文件夹中的“查看本机测试账号.cmd”获取测试账号，再点击上方登录。学校统一登录尚未接入。</div>}</>}{login.error && <p role="alert" className="inline-error">{login.error.message}</p>}<div className="login-assurance"><LockKeyhole size={14} /><span>项目默认仅对成员开放</span></div></div></section><img className="login-landscape" src="/luojia-landscape.svg" alt="自创校园建筑与山水线描" /><footer className="login-footer">珞珈代码 <span>让创造在校园里发生</span><a href="https://www.whu.edu.cn/xxgk/wdbs.htm" target="_blank" rel="noreferrer">学校视觉标识参考 <ArrowUpRight size={13} /></a></footer></main>;
}

function Shell({ me }: { me: MeResponse }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const client = useQueryClient();
  const navigate = useNavigate();
  const navigation = useRef<HTMLDivElement>(null);
  const viewport = useViewportWidth();
  const sidebar = usePanelWidth(SIDEBAR_SIZE_KEY, 240, 180, Math.min(560, Math.max(180, viewport - 720)));
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
  const logout = useMutation({
    mutationFn: () => request<MeResponse>('/auth/logout', undefined, {
      method: 'POST', headers: { 'X-CSRF-Token': me.csrfToken },
    }),
    onSuccess: async anonymous => {
      await client.cancelQueries();
      client.removeQueries({ predicate: query => query.queryKey[0] !== 'me' });
      client.setQueryData(['me'], anonymous);
      navigate('/', { replace: true });
    },
  });
  const links = [
    { to: '/', icon: Home, text: '工作台', end: true },
    { to: '/projects', icon: Folder, text: '我的项目', end: false },
    { to: '/explore', icon: Globe2, text: '校内分享', end: false },
  ];
  const sectionNames: Record<string, string> = {
    '/': '工作台', '/projects': '我的项目', '/explore': '校内分享', '/design': '设计语言', '/help': '使用指南',
  };
  const sectionName = location.pathname.startsWith('/repo') ? '项目空间' : sectionNames[location.pathname] || '使用指南';

  return (
    <div className="app-layout" style={{ '--sidebar-width': sidebar.width + 'px' } as CSSProperties}>
      <a className="skip-link" href="#main-content">跳转到主要内容</a>
      <header className="mobile-header">
        <Brand small />
        <button className="icon-button" aria-label={menuOpen ? '关闭导航' : '打开导航'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X /> : <Menu />}
        </button>
      </header>
      {menuOpen && <button className="sidebar-backdrop" aria-label="关闭导航" onClick={() => setMenuOpen(false)} />}
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <Brand />
        <div className="sidebar-campus">武汉大学 · 代码协作空间</div>
        <div className="sidebar-navigation" ref={navigation}>
          <SlidingSelection container={navigation} selectedKey={location.pathname} selector="a[aria-current='page']" />
          <div className="nav-label">你的空间</div>
          <nav aria-label="主要导航">
            {links.map(({ to, icon: Icon, text, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}>
                <Icon size={18} /><span>{text}</span>{to === '/' && <span className="nav-dot" />}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-divider" />
          <div className="nav-label">了解与支持</div>
          <nav aria-label="支持导航">
            <NavLink to="/help" className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}><BookOpen size={18} /><span>使用指南</span></NavLink>
            <NavLink to="/design" className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}><Palette size={18} /><span>设计语言</span></NavLink>
          </nav>
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-quote"><span>自强 · 弘毅 · 求是 · 拓新</span><img src="/luojia-landscape.svg" alt="" /></div>
          <div className="user-row">
            <span className="avatar">{me.user?.name.slice(0, 1) || me.user?.login.slice(0, 1)}</span>
            <span className="user-meta"><strong>{me.user?.name || me.user?.login}</strong><small>{me.mode === 'demo' ? '示例账号' : '@' + me.user?.login}</small></span>
            <button className="icon-button" title="退出登录" aria-label="退出登录" disabled={logout.isPending} onClick={() => logout.mutate()}><LogOut size={17} /></button>
          </div>
          {logout.error && <p role="alert" className="inline-error">退出失败，请重试。</p>}
        </div>
      </aside>
      <ResizeHandle panel={sidebar} label="调整左侧导航宽度" className="sidebar-resize-handle" />
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb-site">珞珈代码 <span>/</span><strong>{sectionName}</strong></div>
          <div className="topbar-actions"><div id="file-assistant-launcher" />
            <button className="button small secondary layout-reset" type="button" title="恢复导航和代码目录的默认宽度" onClick={resetWorkspaceLayout}>重置布局</button>
            {(me.mode === 'demo' || localGitea(me)) && <span className="environment-badge"><span />{me.mode === 'demo' ? '示例环境 · 非正式服务' : '本机协作测试 · 非正式服务'}</span>}
            <Link className="icon-button help-button" aria-label="使用帮助" to="/help"><CircleHelp size={19} /></Link>
          </div>
        </header>
        <main id="main-content" className={location.pathname.startsWith('/repo') ? 'page-content repo-page-content' : 'page-content'}>
          <Routes><Route path="/projects/new" element={<CreateRepository me={me} />} /><Route path="/repo/:id/:section/*" element={<CollaborationPage me={me} />} />
            <Route path="/" element={<HomePage me={me} />} />
            <Route path="/projects" element={<ProjectsPage me={me} scope="mine" />} />
            <Route path="/explore" element={<ProjectsPage me={me} scope="campus" />} />
            <Route path="/repo/:id" element={<RepoPageView me={me} />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/design" element={<DesignPage />} />
            <Route path="*" element={<Empty title="这一页还不存在" description="换个入口，继续探索。" action={<Link className="button primary" to="/">返回工作台</Link>} />} />
          </Routes>
        </main>
        <footer className="page-footer"><span>珞珈代码 <i>·</i> 知识因分享而生长</span><span>{me.mode === 'demo' ? '示例环境' : '校园代码协作空间'} <i>·</i> <Link to="/help">使用指南</Link></span></footer>
      </div>
      <div id="file-assistant-panel" />
    </div>
  );
}

function useRepos(scope: 'mine' | 'campus', query = '', page = 1, limit = 12) { const { data: me } = useMe(); return useQuery({ queryKey: ['repos', me?.user?.id, scope, query, page, limit], queryFn: ({ signal }) => request<RepoPage>(`${API}/repos?${new URLSearchParams({ scope, query, page: String(page), limit: String(limit) })}`, signal), enabled: !!me?.user }); }
function RepoCard({ repo, compact = false }: { repo: Repository; compact?: boolean }) { return <Link to={`/repo/${repo.id}`} className={`repo-card ${compact ? 'compact' : ''}`}><div className="repo-card-top"><span className="repo-symbol"><Folder size={19} strokeWidth={1.6} /></span><Tag visibility={repo.visibility} /><ArrowUpRight className="repo-arrow" size={17} /></div><div className="repo-owner">{repo.owner}</div><h3>{repo.name}</h3><p>{repo.description || '一个尚待展开的想法。项目负责人还未填写描述。'}</p>{!compact && <div className="repo-topics">{repo.topics.slice(0, 3).map(topic => <span key={topic}>{topic}</span>)}</div>}<div className="repo-meta"><span className="language"><i className={languageClass(repo.language)} />{repo.language || '其他'}</span><span>{dateLabel(repo.updatedAt)}更新</span></div></Link>; }
function HomePage({ me }: { me: MeResponse }) {
  const mine = useRepos('mine', '', 1, 4); const campus = useRepos('campus', '', 1, 3);
  return <><div className="page-heading"><div><div className="eyebrow">你的协作空间</div><h1>{me.user?.name || me.user?.login}，欢迎回来<span className="heading-period">。</span></h1><p>继续参与的项目，或与伙伴开始一次新的协作。</p></div><Link to="/projects/new" className="button primary"><Plus size={17} />创建项目</Link></div><CollaborationGuide me={me} /><section className="home-projects"><div className="section-heading"><div><h2>我的项目 <span className="count-pill">{mine.data?.total ?? '—'}</span></h2><p>继续上一次的探索</p></div><Link className="text-link" to="/projects">查看全部 <ArrowRight size={15} /></Link></div>{mine.isPending ? <Loading /> : mine.error ? <ErrorState error={mine.error} retry={() => mine.refetch()} /> : mine.data.items.length ? <div className="repo-grid home-grid">{mine.data.items.map(repo => <RepoCard repo={repo} key={repo.id} compact />)}</div> : <Empty title="创建你的第一个项目" description="为课程、研究或个人创作建一个项目，再上传代码并邀请伙伴。" action={<Link to="/projects/new" className="button primary"><Plus size={16} />创建第一个项目</Link>} />}</section><div className="home-bottom"><section className="campus-panel"><div className="section-heading"><div><h2>校园里的好想法</h2><p>发现师生主动分享的代码与知识</p></div><Link className="text-link" to="/explore">更多 <ArrowUpRight size={15} /></Link></div>{campus.isPending ? <Loading /> : campus.error ? <ErrorState error={campus.error} retry={() => campus.refetch()} /> : campus.data.items.length ? <div className="campus-list">{campus.data.items.map(repo => <Link key={repo.id} className="campus-row" to={`/repo/${repo.id}`}><span className={`campus-icon ${languageClass(repo.language)}`}><Code2 size={20} /></span><span className="campus-row-main"><strong>{repo.name}</strong><small>{repo.description || repo.owner}</small></span><span className="campus-row-lang">{repo.language}</span><ArrowUpRight size={15} /></Link>)}</div> : <Empty title="等待第一份分享" description="校内公开的项目会出现在这里。" />}</section><aside className="guide-card"><span className="guide-icon"><BookOpen size={23} strokeWidth={1.5} /></span><span className="section-kicker">一起，让协作更简单</span><h2>从第一行代码开始</h2><p>创建项目、邀请伙伴、审核修改。<br />用一份简明指南，开启共同创造。</p><Link to="/help">阅读使用指南 <ArrowRight size={16} /></Link><div className="guide-foot"><ShieldCheck size={14} /> 项目默认仅对成员开放</div></aside></div></>;
}
function ProjectsPage({ me, scope }: { me: MeResponse; scope: 'mine' | 'campus' }) {
  const tabsTrack = useRef<HTMLDivElement>(null);
  const [params, setParams] = useSearchParams(); const query = params.get('q') || ''; const page = Math.max(1, Number(params.get('page')) || 1); const [input, setInput] = useState(query); const repos = useRepos(scope, query, page);
  useEffect(() => { setInput(query); }, [query, scope]);
  useEffect(() => { const timer = setTimeout(() => { if (input !== query) setParams(input ? { q: input } : {}, { replace: true }); }, 250); return () => clearTimeout(timer); }, [input, query, setParams]);
  const setPage = (next: number) => { setParams({ ...(query ? { q: query } : {}), page: String(next) }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const pages = Math.max(1, Math.ceil((repos.data?.total || 0) / 12));
  return <><div className="page-heading"><div><div className="eyebrow">{scope === 'mine' ? '把每一个想法，写进项目' : '来自校园，共同生长'}</div><h1>{scope === 'mine' ? '我的项目' : '校内分享'}<span className="heading-period">。</span></h1><p>{scope === 'mine' ? '你的课程、研究与创作，在这里汇聚。' : '探索师生主动公开的项目，让好想法启发下一个好想法。'}</p></div><Link to="/projects/new" className="button primary"><Plus size={17} />创建项目</Link></div><div className="projects-toolbar"><div className="tabs project-tabs" ref={tabsTrack}><SlidingSelection container={tabsTrack} selectedKey={scope} selector="a[aria-current='page']" /><Link aria-current={scope === 'mine' ? 'page' : undefined} to="/projects" className={scope === 'mine' ? 'selected' : ''}><Folder size={16} />我的项目</Link><Link aria-current={scope === 'campus' ? 'page' : undefined} to="/explore" className={scope === 'campus' ? 'selected' : ''}><Globe2 size={16} />校内分享</Link></div><label className="search-field"><Search size={17} /><input type="search" aria-label="搜索项目名称" placeholder="搜索项目名称…" value={input} onChange={e => setInput(e.target.value)} /><span>/</span></label></div><div className="list-description"><span>{repos.data ? `共 ${repos.data.total} 个${scope === 'mine' ? '参与的' : '分享的'}项目` : '正在查找项目'}</span><span><ShieldCheck size={13} />{scope === 'mine' ? '仅展示你有权访问的项目' : '分享范围：已登录的校内用户'}</span></div>{repos.isPending ? <Loading /> : repos.error ? <ErrorState error={repos.error} retry={() => repos.refetch()} /> : repos.data.items.length ? <div className="repo-grid">{repos.data.items.map(repo => <RepoCard key={repo.id} repo={repo} />)}</div> : <Empty title={query ? '没有找到匹配的项目' : scope === 'mine' ? '还没有参与的项目' : '等待第一份校内分享'} description={query ? '试试更短的项目名称，或清空搜索。' : scope === 'mine' ? '创建项目后，可以上传代码、邀请成员并一起审核修改。' : '项目负责人开启校内分享后，有效平台账号就能在这里找到项目。'} action={query ? <button className="button secondary" onClick={() => { setInput(''); setParams({}); }}>清空搜索</button> : scope === 'mine' ? <Link to="/projects/new" className="button primary"><Plus size={16} />创建第一个项目</Link> : <Link className="button secondary" to="/projects">查看我的项目 <ArrowRight size={16} /></Link>} />}{repos.data && repos.data.total > 12 && <div className="pagination"><button className="button secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronRight className="rotate-180" size={15} />上一页</button><span>第 {page} / {pages} 页</span><button className="button secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>下一页<ChevronRight size={15} /></button></div>}<div className="inline-guidance"><Users size={18} /><p>{scope === 'mine' ? '需要与同学一起完成项目？在成员管理中邀请伙伴，再通过修改审核开展协作。' : '全校分享由项目负责人主动开启。分享后，校内用户能够读取代码及其提交历史。'} <Link to="/help">了解权限与协作</Link></p></div></>;
}

function readStoredExpansion(key: string): string[] { try { const value: unknown = JSON.parse(sessionStorage.getItem(key) || '[]'); return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []; } catch { return []; } }
function TreeFolder({ entry, repoId, commit, selected, expanded, toggle, openFile, depth, userId }: { entry: TreeEntry; repoId: string; commit: string; selected: string; expanded: string[]; toggle: (path: string) => void; openFile: (path: string) => void; depth: number; userId: number }) {
  const isFolder = entry.type === 'dir'; const isOpen = expanded.includes(entry.path);
  const children = useQuery({ queryKey: ['tree', userId, repoId, commit, entry.path], queryFn: ({ signal }) => request<TreeResponse>(`${API}/repos/${repoId}/tree?${new URLSearchParams({ ref: commit, path: entry.path })}`, signal), enabled: isFolder && isOpen });
  return <li><button className={`tree-item ${selected === entry.path ? 'selected' : ''}`} style={{ paddingLeft: `${12 + depth * 15}px` }} onClick={() => isFolder ? toggle(entry.path) : openFile(entry.path)} aria-expanded={isFolder ? isOpen : undefined} title={entry.path}>{isFolder ? <><ChevronRight className={isOpen ? 'expanded-arrow' : ''} size={12} /><Folder size={15} /></> : <><span className="tree-spacer" /><FileCode2 size={15} /></>}<span>{entry.name}</span></button>{isFolder && isOpen && <ul className="tree-list">{children.isPending ? <li className="tree-loading">正在加载…</li> : children.error ? <li className="tree-loading"><button className="text-link" onClick={() => children.refetch()}>加载失败，重试</button></li> : children.data.entries.map(child => <TreeFolder key={child.path} entry={child} repoId={repoId} commit={commit} selected={selected} expanded={expanded} toggle={toggle} openFile={openFile} depth={depth + 1} userId={userId} />)}</ul>}</li>;
}
function RepoPageView({ me }: { me: MeResponse }) {
  const codePanel = useElementWidth<HTMLDivElement>();
  const treePanel = usePanelWidth(TREE_SIZE_KEY, 240, 180, Math.max(180, Math.min(560, Math.floor((codePanel.width || 900) - 380))));
  const { id = '' } = useParams(); const [params, setParams] = useSearchParams(); const ref = params.get('ref') || ''; const path = params.get('path') || ''; const branch = params.get('branch') || ''; const [treeOpen, setTreeOpen] = useState(() => window.innerWidth >= 900); const [linkCopied, setLinkCopied] = useState(false); const [linkError, setLinkError] = useState(false);
  const repo = useQuery({ queryKey: ['repo', me.user!.id, id], queryFn: ({ signal }) => request<Repository>(`${API}/repos/${id}`, signal) });
  const requestedRef = ref || repo.data?.defaultBranch || '';
  const root = useQuery({ queryKey: ['tree', me.user!.id, id, requestedRef, ''], queryFn: ({ signal }) => request<TreeResponse>(`${API}/repos/${id}/tree?${new URLSearchParams({ ref: requestedRef, path: '' })}`, signal), enabled: !!repo.data && !repo.data.empty });
  const commit = root.data?.commitSha || '';
  const storageKey = `tree-expanded:${me.user!.id}:${id}:${commit}`;
  const [expandedState, setExpandedState] = useState<{ key: string; paths: string[] }>({ key: '', paths: [] });
  const expanded = expandedState.key === storageKey ? expandedState.paths : readStoredExpansion(storageKey);
  const setExpanded = (paths: string[]) => { setExpandedState({ key: storageKey, paths }); try { sessionStorage.setItem(storageKey, JSON.stringify(paths)); } catch {} };
  useEffect(() => { if (!root.data || !commit) return; const next = new URLSearchParams(params); let changed = false; if (ref !== commit) { next.set('ref', commit); if (!branch) next.set('branch', requestedRef); changed = true; } if (!path) { const readme = root.data.entries.find(entry => entry.type === 'file' && entry.name.toLowerCase() === 'readme.md'); if (readme) { next.set('path', readme.path); changed = true; } } if (changed) setParams(next, { replace: true }); }, [root.data, commit, ref, path, branch, requestedRef, params, setParams]);
  const file = useQuery({ queryKey: ['file', me.user!.id, id, commit, path], queryFn: ({ signal }) => request<FileResponse>(`${API}/repos/${id}/file?${new URLSearchParams({ commit, path })}`, signal), enabled: !!commit && !!path });
  const openFile = (nextPath: string) => { const next = new URLSearchParams(params); next.set('ref', commit); next.set('path', nextPath); setParams(next); if (window.innerWidth < 900) setTreeOpen(false); };
  const switchBranch = (value: string) => { setParams({ ref: value, branch: value }); };
  const copyLink = async () => { try { const url = new URL(window.location.href); url.searchParams.set('ref', commit); await navigator.clipboard.writeText(url.toString()); setLinkError(false); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 1800); } catch { setLinkError(true); } };
  if (repo.isPending) return <Loading text="正在打开项目…" />;
  if (repo.error) return <ErrorState error={repo.error} retry={() => repo.refetch()} />;
  const data = repo.data;
  if (data.empty) return (
    <>
      <Link to="/projects" className="back-link"><ArrowLeft size={14} />返回项目</Link>
      <div className="page-heading">
        <div><div className="repo-owner">{data.owner}</div><h1>{data.name}</h1></div>
        <Tag visibility={data.visibility} />
      </div>
      <RepositoryNav repo={data} />
      <Empty
        title={data.permissions.write ? '上传第一份代码，开始协作' : '等待项目成员上传代码'}
        description={data.permissions.write
          ? '项目已经创建。进入协作空间，选择上传文件或按 Git 提示推送代码，保存第一次提交后即可在这里阅读。'
          : '这个项目还没有提交记录。联系项目负责人或拥有写入权限的成员，上传第一份代码。'}
        action={
          <div className="empty-project-actions">
            <NativeAction mode={me.mode} href={data.htmlUrl} className="button primary">
              <ExternalLink size={16} />{data.permissions.write ? '上传第一份代码' : '进入协作空间'}
            </NativeAction>
            <Link className="text-link" to="/help">查看上传与协作步骤 <ArrowRight size={15} /></Link>
          </div>
        }
      />
    </>
  );
  return <><Link to="/projects" className="back-link"><ArrowLeft size={14} />返回项目</Link><div className="repository-heading"><div className="repository-title"><span className="large-repo-icon"><Folder size={25} strokeWidth={1.4} /></span><div><div className="repo-owner">{data.owner}</div><h1>{data.name}</h1></div><Tag visibility={data.visibility} /></div><NativeAction mode={me.mode} href={data.htmlUrl} className="button secondary"><ExternalLink size={15} />协作空间</NativeAction></div><p className="repo-description">{data.description || '这个项目还没有填写描述。'}</p><RepositoryNav repo={data} /><div className="code-actionbar"><div><button className="icon-button" aria-label={treeOpen ? '折叠文件目录' : '展开文件目录'} aria-expanded={treeOpen} onClick={() => setTreeOpen(!treeOpen)}><Files size={18} /></button><label className="branch-selector"><GitBranch size={15} /><select aria-label="选择分支" value={branch || (root.data?.branches.includes(requestedRef) ? requestedRef : data.defaultBranch)} onChange={e => switchBranch(e.target.value)}>{(root.data?.branches.length ? root.data.branches : [data.defaultBranch]).map(item => <option key={item} value={item}>{item}</option>)}</select><ChevronDown size={13} /></label>{commit && <span className="commit-badge" title={commit}><GitCommitHorizontal size={15} />{commit.slice(0, 8)}</span>}</div><button className="button small secondary" disabled={!commit} onClick={copyLink}>{linkCopied ? <Check size={14} /> : <Link2 size={14} />}{linkCopied ? '已复制链接' : '固定版本链接'}</button></div>{linkError && <p className="inline-error">复制失败。地址栏已经包含固定版本，可以直接复制。</p>}{root.isPending ? <Loading text="正在读取项目目录…" /> : root.error ? <ErrorState error={root.error} retry={() => root.refetch()} /> : <div ref={codePanel.ref} style={{ '--tree-width': treePanel.width + 'px' } as CSSProperties} className={`code-workspace ${treeOpen ? '' : 'tree-collapsed'}`}>{treeOpen && <aside className="file-tree"><header><span>项目文件</span><button className="icon-button" onClick={() => setExpanded([])} title="折叠所有文件夹" aria-label="折叠所有文件夹"><ChevronsLeft size={15} /></button></header><div className="tree-root"><Folder size={15} /><span>{data.name}</span></div><ul className="tree-list">{root.data.entries.map(entry => <TreeFolder key={entry.path} entry={entry} repoId={id} commit={commit} selected={path} expanded={expanded} toggle={folder => setExpanded(expanded.includes(folder) ? expanded.filter(item => item !== folder) : [...expanded, folder])} openFile={openFile} depth={0} userId={me.user!.id} />)}</ul>{root.data.entries.length === 0 && <p className="tree-loading">项目还没有文件。</p>}<div className="tree-bottom"><LockKeyhole size={12} />依照当前账号权限读取</div></aside>}{treeOpen && <ResizeHandle panel={treePanel} label="调整代码目录宽度" className="tree-resize-handle" />}<div className="code-main"><div className="file-breadcrumb"><Code2 size={14} /><span>{data.name}</span>{path.split('/').filter(Boolean).map((part, index) => <span className="path-part" key={index}><ChevronRight size={12} />{part}</span>)}</div>{!path ? <Empty title="选择一个文件，开始阅读" description={root.data.entries.length ? '从左侧目录打开文件。当前目录与文件将使用同一个提交版本。' : '项目目前为空。连接 Gitea 后可以上传第一份代码。'} /> : file.isPending ? <Loading text="正在读取文件…" /> : file.error ? <ErrorState error={file.error} retry={() => file.refetch()} /> : <FileViewer key={`${id}:${file.data.commitSha}:${file.data.path}`} file={file.data} />}</div></div>}<FileAssistant key={`ai:${id}:${commit}`} repoId={id} repoName={data.name} commit={commit} currentPath={path} me={me} /><div className="code-footnote"><ShieldCheck size={14} /><span>当前为只读浏览。提交代码、讨论与审核请进入协作空间。</span></div></>;
}

function HelpPage() { return <div className="reading-page"><div className="page-heading"><div><div className="eyebrow">一步一步，开始共同创造</div><h1>协作，从这里开始<span className="heading-period">。</span></h1><p>让工具退到身后，让想法走到一起。</p></div></div><div className="help-intro"><BookOpen size={28} strokeWidth={1.4} /><div><h2>先有一个想法，再有一个项目。</h2><p>代码项目像一份可以共同编辑、能够回看每次修改的笔记。这里汇聚你的课程作业、科研实验与个人创作。</p></div></div><div className="help-steps">{[{ title: '创建你的项目', body: '在工作台点击“创建项目”，填写名称和说明，平台会初始化 README 与 main 分支。项目默认仅成员可见，适合先安静地开展创作。', icon: Folder }, { title: '把代码放进去', body: '在项目协作空间查看 Git 上传方式，也可以使用网页上传文件。每次提交填写简短说明，帮助未来的自己和伙伴理解这次改变。', icon: GitCommitHorizontal }, { title: '邀请同伴，一起探索', body: '项目负责人在“成员管理”中添加成员，并分配适当权限。课程项目需要逐一授权，小组之间不会因为同属一门课而自动互相可见。', icon: Users }, { title: '讨论、审核，再合并', body: '通过“问题讨论”记录想法和需要解决的事情。修改代码后提交 Pull Request（修改审核），由伙伴阅读、讨论并合并。', icon: GitPullRequest }, { title: '让好想法被更多人看见', body: '项目负责人可以主动将可见性改为全校分享。已登录的校内用户将能读取、下载代码及其历史。分享前请检查历史内容中是否有不适合公开的信息。', icon: Globe2 }].map((step, index) => <section className="help-step" key={step.title}><span className="step-number">0{index + 1}</span><div><h2><step.icon size={19} />{step.title}</h2><p>{step.body}</p></div></section>)}</div><section className="permission-note"><ShieldCheck size={24} /><div><h2>你的项目，由你决定分享范围</h2><p><strong>成员可见：</strong>只有获准的成员能够读取。<strong>全校可见：</strong>所有有效的校内平台账号可以读取与下载。</p><p>撤回分享或移除成员后，平台会阻止其后续访问。已经合法下载到个人电脑上的文件，无法远程收回。</p><p>自动测试仅在具备独立隔离环境时启用。学校登录与正式部署仍需完成接入验收；示例环境不代表正式服务。</p></div></section><Link className="button primary" to="/projects">回到我的项目 <ArrowRight size={16} /></Link></div>; }
function DesignPage() { return <div className="reading-page design-page"><div className="page-heading"><div><div className="eyebrow">校园气质，融入日常协作</div><h1>清晰，也有温度<span className="heading-period">。</span></h1><p>珞珈代码 · 第一版设计语言与组件参考</p></div></div><div className="design-hero"><div className="section-kicker">LUOJIA · DESIGN NOTES</div><h2>留白，让思想呼吸。<br />秩序，让创造发生。</h2><img src="/luojia-landscape.svg" alt="原创校园意象线稿" /></div><section className="design-section"><h2>01 / 从学校品牌出发</h2><p>品牌色采用武汉大学官方公布的珞珈蓝与珞珈绿。暖白背景、编辑式标题、原创建筑线描和留白属于本项目的设计提案。</p><div className="color-swatches"><div style={{ background: '#002554', color: 'white' }}><strong>珞珈蓝</strong><code>#002554</code></div><div style={{ background: '#115740', color: 'white' }}><strong>珞珈绿</strong><code>#115740</code></div><div style={{ background: '#f8f9f5' }}><strong>暖白 · 项目背景</strong><code>#F8F9F5</code></div></div><p className="source-note">官方品牌参考：<a href="https://www.whu.edu.cn/xxgk/wdbs.htm" target="_blank" rel="noreferrer">武汉大学官方标识 <ArrowUpRight size={12} /></a>。智慧珞珈登录后内页尚未核验，本设计不声称复刻其产品规范。平台图标及线稿为原创意象，不是官方校徽或官方校名组合。</p></section><section className="design-section"><h2>02 / 以阅读为中心</h2><div className="type-sample"><h3>每一行代码，都可以成为新的起点。</h3><p>正文使用易读的系统中文字体；标题采用系统宋体；代码使用等宽字体。正文保持清晰对比，代码区域不加入装饰背景。</p><code>const idea = await createTogether();</code></div></section><section className="design-section"><h2>03 / 有明确含义的组件</h2><div className="component-demo"><Link className="button primary" to="/projects"><Folder size={16} />主要操作</Link><Link className="button secondary" to="/help">次要操作 <ArrowRight size={16} /></Link><button className="button secondary" disabled>不可用状态</button><Tag visibility="private" /><Tag visibility="campus" /></div><p>可见性同时使用文字和图标表达。所有交互提供键盘焦点，错误与空状态提供清楚的下一步。</p><div className="demo-empty"><Empty title="想法，正在这里萌芽" description="项目为空时，说明当前状态，并给出可以采取的行动。" action={<Link className="text-link" to="/help">了解如何开始 <ArrowRight size={14} /></Link>} /></div></section></div>; }

export default function App() { const me = useMe(); if (me.isPending) return <div className="startup"><Brand /><Loading text="正在准备你的代码空间…" /></div>; if (me.error) return <div className="startup"><Brand /><ErrorState error={me.error} retry={() => me.refetch()} /></div>; return me.data.user ? <Shell me={me.data} /> : <Login me={me.data} />; }
