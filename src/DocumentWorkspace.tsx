import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, ChevronRight, CircleCheck, FileText, Folder, Plus } from 'lucide-react';
import type { MeResponse, WorkspaceRepository } from '../shared/contracts';
import { PagePending } from './PagePending';
import RepositorySearch, { useRepositoryQuery } from './RepositorySearch';
import { Visibility } from './RepositoryCard';
import { useWorkspaceRepositories } from './Workbench';
import { useDisplayMode } from './DisplayMode';
import { canUseDocumentDemo, DOCUMENT_DEMO_PATH, DOCUMENT_DEMO_TITLE } from './document-demo-project';
import './document-workspace.css';

export type RecentDocument = { repoId: number; path: string };
type View = 'home' | 'projects' | 'reviews';

function DemoProjectRow({ reviews = false }: { reviews?: boolean }) {
  const Icon = reviews ? BookOpen : Folder;
  return <li><Link to={DOCUMENT_DEMO_PATH + (reviews ? '?tab=reviews' : '')}>
    <span className="doc-desk-row-icon"><Icon size={18} aria-hidden="true" /></span>
    <span className="doc-desk-row-main"><strong>{reviews ? '课程项目审核' : DOCUMENT_DEMO_TITLE}</strong>
      <span>{reviews ? DOCUMENT_DEMO_TITLE : '课程项目 · Word、PDF、PPT'}</span></span>
    <span className="doc-desk-demo-tag">本地示例</span>
    <ChevronRight className="doc-desk-chevron" size={16} aria-hidden="true" />
  </Link></li>;
}

function ProjectRows({ items, demo = false }: { items: WorkspaceRepository[]; demo?: boolean }) {
  return <ul className="doc-desk-list">{demo && <DemoProjectRow />}{items.map(({ repository: repo, scenario }) => <li key={repo.id}>
    <Link to={`/repo/${repo.id}`}>
      <span className="doc-desk-row-icon"><Folder size={18} aria-hidden="true" /></span>
      <span className="doc-desk-row-main"><strong>{repo.name}</strong>
        <span>{scenario === 'coursework' ? '课程作业' : repo.description || repo.owner}</span>
      </span>
      <Visibility value={repo.visibility} />
      <ChevronRight className="doc-desk-chevron" size={16} aria-hidden="true" />
    </Link>
  </li>)}</ul>;
}

export default function DocumentWorkspace({ me, view, recent = [], shortcuts }: { me: MeResponse; view: View; recent?: RecentDocument[]; shortcuts?: ReactNode }) {
  const { mode } = useDisplayMode();
  const search = useRepositoryQuery();
  const directSearch = view === 'projects';
  const demoAvailable = mode === 'light' && canUseDocumentDemo(me);
  const page = view === 'home' ? 1 : search.page;
  const demoProject = demoAvailable && (!directSearch || page === 1 && search.filter !== 'starred' && !search.language &&
    (DOCUMENT_DEMO_TITLE + ' 课程项目 Word PDF PPT').toLowerCase().includes(search.query.trim().toLowerCase()));
  const limit = view === 'home' ? 8 : 12;
  const data = useWorkspaceRepositories(me.user!.id, directSearch ? search.query : '', page,
    directSearch ? search.sort : 'updated', directSearch ? search.filter : 'all', limit,
    directSearch ? { language: search.language, college: search.college, topic: search.topic } : {});
  const items = data.data?.items ?? [];
  const visible = new Map(items.map(item => [item.repository.id, item.repository]));
  const documents = recent.flatMap(item => {
    const repo = visible.get(item.repoId);
    return repo ? [{ ...item, repository: repo }] : [];
  }).slice(0, 4);
  const pending = items.flatMap(({ repository, reviews }) => repository.archived ? [] : reviews.items
    .filter(review => review.state === 'open' && !review.merged)
    .map(review => ({ repository, review }))).sort((a, b) => Date.parse(b.review.updatedAt) - Date.parse(a.review.updatedAt));
  const maxPage = Math.max(1, Math.ceil((data.data?.total ?? 0) / limit));
  const title = view === 'home' ? '文档工作台' : view === 'projects' ? '我的项目' : mode === 'light' ? '小组审核' : '审核队列';
  const reviewBlock = () => <section className="doc-desk-section doc-desk-review" aria-labelledby="doc-desk-reviews">
    {view === 'home' && <header><h2 id="doc-desk-reviews">小组待审核</h2><Link className="text-link" to="/reviews">查看审核 <ArrowRight size={15} /></Link></header>}
    {view === 'reviews' && <h2 className="visually-hidden" id="doc-desk-reviews">项目待审核列表</h2>}
    <div className="doc-desk-review-body">
    {pending.length || demoAvailable ? <ul className="doc-desk-list">{demoAvailable && <DemoProjectRow reviews />}{pending.slice(0, view === 'home' ? 4 : pending.length).map(({ repository, review }) => <li key={`${repository.id}:${review.number}`}>
      <Link to={`/repo/${repository.id}/pulls/${review.number}`}>
        <span className="doc-desk-row-icon"><BookOpen size={18} aria-hidden="true" /></span>
        <span className="doc-desk-row-main"><strong>{review.title}</strong><span>{repository.name} · {review.author.id === me.user!.id ? '你提交的' : review.author.name}</span></span>
        <ChevronRight className="doc-desk-chevron" size={16} aria-hidden="true" />
      </Link>
    </li>)}</ul> : <p className="doc-desk-review-empty"><CircleCheck size={18} aria-hidden="true" />这些项目暂无待审核事项。</p>}
    <p className="doc-desk-scope">{view === 'home' ? '仅统计最近更新的项目。' : '显示本页项目的待审核事项，包含你发出的审核。'}</p>
    {view === 'reviews' && items.some(item => item.reviews.hasMore) && <p className="doc-desk-scope">部分项目还有更多记录，请打开项目内的审核列表查看。</p>}
    </div>
  </section>;

  return <div className="document-desk">
    <header className="doc-desk-heading">
      <h1>{title}</h1>
      {view !== 'reviews' && <Link className="button primary" to="/projects/new"><Plus size={16} aria-hidden="true" />创建项目</Link>}
    </header>
    {view === 'home' && shortcuts}
    {directSearch && <RepositorySearch state={search} scope="mine" />}
    {data.isPending ? <PagePending /> : data.error ? <div className="doc-desk-empty" role="alert">
      暂时无法读取项目。 <button className="text-link" onClick={() => void data.refetch()}>重试</button>
    </div> : <>
      {view === 'home' && documents.length > 0 && <section className="doc-desk-section doc-desk-recent">
        <header><h2>继续查看</h2></header>
        <ul className="doc-desk-list">{documents.map(item => <li key={JSON.stringify([item.repoId, item.path])}>
          <Link to={`/repo/${item.repoId}?${new URLSearchParams({ path: item.path })}`}>
            <span className="doc-desk-row-icon"><FileText size={18} aria-hidden="true" /></span>
            <span className="doc-desk-row-main"><strong>{item.path.split('/').at(-1)}</strong><span>{item.repository.name}</span></span>
            <ChevronRight className="doc-desk-chevron" size={16} aria-hidden="true" />
          </Link>
        </li>)}</ul>
      </section>}
      {view === 'home' && <div className="doc-desk-columns">
        <section className="doc-desk-section" aria-labelledby="doc-desk-projects">
          <header><h2 id="doc-desk-projects">最近更新的项目</h2><Link className="text-link" to="/projects">全部项目 <ArrowRight size={15} /></Link></header>
          {items.length || demoProject ? <ProjectRows demo={demoProject} items={items.slice(0, 4)} /> : <p className="doc-desk-empty">还没有加入项目。可以创建一个，或请组长邀请你。</p>}
        </section>
        {reviewBlock()}
      </div>}
      {view === 'projects' && (items.length || demoProject ? <ProjectRows demo={demoProject} items={items} /> : <p className="doc-desk-empty">{search.query || search.filter !== 'all' ? '没有找到匹配的项目。' : '还没有加入项目。'}</p>)}
      {view === 'reviews' && reviewBlock()}
      {view !== 'home' && maxPage > 1 && <div className="pagination">
        <button className="button secondary" disabled={page <= 1} onClick={() => search.setPage(page - 1)}>上一页</button>
        <span>第 {page} / {maxPage} 页</span>
        <button className="button secondary" disabled={page >= maxPage} onClick={() => search.setPage(page + 1)}>下一页</button>
      </div>}
    </>}
  </div>;
}
