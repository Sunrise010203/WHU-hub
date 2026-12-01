import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, FolderGit2, GitPullRequest, LoaderCircle, Plus, X } from 'lucide-react';
import type { MeResponse, WorkspaceRepositories } from '../shared/contracts';
import { API, request } from './api';
import RepositoryCard from './RepositoryCard';
import { SlidingSelection } from './Workspace';
import RepositorySearch, { useRepositoryQuery } from './RepositorySearch';
import type { RepositorySort, RepositoryFilter } from '../shared/contracts';
import './workbench.css';
import './project-home.css';

export function useWorkspaceRepositories(
  userId: number,
  query: string,
  page: number,
  sort: RepositorySort,
  filter: RepositoryFilter,
  limit = 12,
  extra: { language?: string; college?: string; topic?: string } = {},
) {
  const { language = '', college = '', topic = '' } = extra;
  return useQuery({
    queryKey: ['workspace', userId, 'mine', query, page, limit, sort, filter, language, college, topic],
    queryFn: ({ signal }) => request<WorkspaceRepositories>(`${API}/workspace/repos?${new URLSearchParams({
      scope: 'mine',
      query,
      page: String(page),
      limit: String(limit),
      ...(sort !== 'updated' ? { sort } : {}),
      ...(filter !== 'all' ? { filter } : {}),
      ...(language ? { language } : {}),
      ...(college ? { college } : {}),
      ...(topic ? { topic } : {}),
    })}`, signal),
  });
}
function Pending() { return <div className="workbench-state" role="status"><LoaderCircle className="spin" size={16} />正在读取…</div>; }
function Failed({ retry }: { retry: () => void }) { return <div className="workbench-state" role="alert">暂时无法读取。<button className="text-link" onClick={retry}>重新尝试</button></div>; }

function CollaborationGuide({ dismiss }: { dismiss: () => void }) {
  const [expanded, setExpanded] = useState(true), [selected, setSelected] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const steps = [
    { label: '创建项目', title: '为代码准备一个项目', detail: '在创建页面填写名称，确认可见范围，再保存项目。', action: '查看创建说明', to: '/help' },
    { label: '上传代码', title: '把第一份代码放进去', detail: '进入项目点击“上传代码”，选择文件并核对差异，再提交审核。', action: '选择项目上传代码', to: '/projects' },
    { label: '邀请成员', title: '添加协作成员', detail: '在项目“更多 → 成员管理”添加成员。需要管理权限时，请联系项目负责人。', action: '选择项目管理成员', to: '/projects' },
    { label: '审核修改', title: '一起讨论，再合并修改', detail: '打开项目的修改审核，查看代码差异、留下意见，再决定是否合并。', action: '选择项目查看审核', to: '/projects' },
  ];
  const current = steps[selected];
  return <section className="workbench-widget collaboration-guide" aria-labelledby="collaboration-guide-title">
    <div className="widget-heading"><h2 id="collaboration-guide-title"><button className="widget-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="workbench-guide-body">协作指引<ChevronDown size={15} className={expanded ? '' : 'rotate-180'} /></button></h2><button className="icon-button" onClick={dismiss} aria-label="不再提示协作指引" title="不再提示"><X size={16} /></button></div>
    {expanded && <div id="workbench-guide-body"><div className="selection-track" ref={track}><SlidingSelection container={track} selectedKey={selected} selector="button[aria-pressed='true']" /><ol className="workbench-guide-steps" aria-label="协作步骤">{steps.map((step, i) => <li key={step.label}><button aria-pressed={i === selected} aria-controls="collaboration-guide-detail" onClick={() => setSelected(i)}><span>{i + 1}</span>{step.label}</button></li>)}</ol></div><div id="collaboration-guide-detail" className="workbench-guide-detail" aria-live="polite" aria-atomic="true"><h3>{current.title}</h3><p>{current.detail}</p><Link className="text-link" to={current.to}>{current.action}<ArrowRight size={13} /></Link></div></div>}
  </section>;
}

export default function Workbench({ me, overview = false, shortcuts }: { me: MeResponse; overview?: boolean; shortcuts?: ReactNode }) {
  const search = useRepositoryQuery(), { page, sort } = search, userId = me.user!.id;
  const query = overview ? '' : search.query, filter = overview ? 'all' : search.filter;
  const mine = useWorkspaceRepositories(userId, overview ? '' : query, overview ? 1 : page, overview ? 'updated' : sort, overview ? 'all' : filter, overview ? 4 : 12, overview ? {} : { language: search.language, college: search.college, topic: search.topic });
  const guideKey = `luojia:guide-hidden:${userId}`;
  const [guideHidden, setGuideHidden] = useState(() => { try { return localStorage.getItem(guideKey) !== 'false'; } catch { return true; } });
  const showGuide = (show: boolean) => { setGuideHidden(!show); try { localStorage.setItem(guideKey, String(!show)); } catch {} };
  const recent = mine.data?.items || [], pages = Math.max(1, Math.ceil((mine.data?.total || 0) / 12));
  const openPulls = recent.flatMap(item => item.reviews.items.filter(pr => pr.state === 'open' && !pr.merged).map(pr => ({ pr, repo: item.repository }))).sort((a, b) => Date.parse(b.pr.updatedAt) - Date.parse(a.pr.updatedAt));
  const moreReviews = recent.some(item => item.reviews.hasMore);
  const guideActions = <>
    <button className="text-link" aria-label={guideHidden ? '显示协作指引' : '收起协作指引'} aria-expanded={!guideHidden} onClick={() => showGuide(guideHidden)}>协作指引</button>
    <Link className="text-link" to="/help">使用指南</Link>
  </>;
  const createProject = <Link className="button primary" to="/projects/new"><Plus size={16} aria-hidden="true" />创建项目</Link>;
  const reviews = <details className="project-review-overview" data-has-reviews={openPulls.length > 0}>
    <summary><GitPullRequest size={16} aria-hidden="true" />
      {mine.isPending ? '正在读取审核概览…' : mine.error ? '审核概览暂不可用' :
        overview ? <>待合并审核 <span className="workbench-review-count">{openPulls.length}{moreReviews ? '+' : ''}</span></> :
          `本页待合并审核 · ${openPulls.length}${moreReviews ? '+' : ''}`}
    </summary>
    <section aria-label="待合并审核">
      {mine.isPending ? <Pending /> : mine.error ? <Failed retry={() => mine.refetch()} /> : <>
        <p className="widget-scope">{overview ? `统计最近更新的 ${recent.length} 个仓库。` : `仅当前页 ${recent.length} 个项目，不代表指派给你的审核。`}</p>
        {openPulls.length ? <ul className="workbench-pull-list">{openPulls.slice(0, 5).map(({ pr, repo }) => <li key={`${repo.id}:${pr.number}`}><Link to={`/repo/${repo.id}/pulls/${pr.number}`}><GitPullRequest size={15} /><span><strong>{pr.title}</strong><small>{repo.name} #{pr.number}</small></span></Link></li>)}</ul>
          : <p className="widget-empty">这些项目暂无待合并审核。</p>}
        {(openPulls.length > 5 || moreReviews) && <p className="widget-scope">此处最多显示 5 条，完整列表请进入项目的修改审核。</p>}
      </>}
    </section>
  </details>;
  const repositories = <section className="workbench-repositories" aria-labelledby="workbench-projects-title">
    {overview && <header className="workbench-recent-heading">
      <h2 id="workbench-projects-title">最近更新的仓库</h2>
      <Link className="text-link" to="/projects">全部项目<ArrowRight size={14} aria-hidden="true" /></Link>
      {reviews}
    </header>}
    {mine.isPending ? <Pending /> : mine.error ? <Failed retry={() => mine.refetch()} /> : recent.length ?
      <div className="repo-grid home-grid">{recent.map(item => <RepositoryCard key={item.repository.id} repo={item.repository} workspace={item} userId={userId} />)}</div> :
      <div className="workbench-empty">
        {overview && <span className="workbench-empty-icon"><FolderGit2 size={22} aria-hidden="true" /></span>}
        <div>
          <h3>{query ? '没有找到匹配的项目' : filter === 'starred' ? '还没有可显示的收藏项目' : filter === 'owned' ? '还没有你创建的项目' : '还没有参与的项目'}</h3>
          <p>{query ? '试试更短的名称，或清空搜索。' : '创建项目或接受邀请后，仓库会显示在这里。'}</p>
          {query || filter !== 'all' ? <button className="text-link" onClick={search.reset}>{query ? '清空搜索' : '清除筛选'}</button> :
            !overview && <Link className="button primary" to="/projects/new">创建第一个项目</Link>}
        </div>
      </div>}
  </section>;
  return <div className={`workbench project-home${overview ? ' home-overview' : ''}`}>
    <header className="project-home-header">
      {overview ? <div className="workbench-heading">
        <div className="code-workbench-title"><h1>代码工作台</h1><div className="project-home-toolbar">{guideActions}</div></div>
        {createProject}
      </div> : <>
        <div className="workbench-heading"><div><h1 id="workbench-projects-title">我的项目</h1><span className="count-pill">{mine.data?.total ?? '—'}</span></div>{createProject}</div>
        <div className="project-home-toolbar"><RepositorySearch state={search} scope="mine" />{guideActions}</div>
      </>}
    </header>
    {shortcuts}
    {!guideHidden && <CollaborationGuide dismiss={() => showGuide(false)} />}
    {!overview && reviews}
    {repositories}
    {!overview && mine.data && pages > 1 && <div className="pagination"><button className="button secondary" disabled={page <= 1} onClick={() => search.setPage(page - 1)}>上一页</button><span>第 {page} / {pages} 页</span><button className="button secondary" disabled={page >= pages} onClick={() => search.setPage(page + 1)}>下一页</button></div>}
  </div>;
}
