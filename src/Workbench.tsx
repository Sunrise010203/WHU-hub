import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, GitPullRequest, LoaderCircle, Plus, X } from 'lucide-react';
import type { MeResponse, WorkspaceRepositories } from '../shared/contracts';
import { API, request } from './api';
import RepositoryCard, { Language, Visibility } from './RepositoryCard';
import { SlidingSelection } from './Workspace';
import './workbench.css';

function useRepositories(userId: number, scope: 'mine' | 'campus', limit: number) {
  return useQuery({ queryKey: ['workspace', userId, scope, '', 1, limit], queryFn: ({ signal }) => request<WorkspaceRepositories>(`${API}/workspace/repos?${new URLSearchParams({ scope, query: '', page: '1', limit: String(limit) })}`, signal) });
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

export default function Workbench({ me }: { me: MeResponse }) {
  const userId = me.user!.id;
  const mine = useRepositories(userId, 'mine', 6), campus = useRepositories(userId, 'campus', 4);
  const guideKey = `luojia:guide-hidden:${userId}`;
  const [guideHidden, setGuideHidden] = useState(() => { try { return localStorage.getItem(guideKey) === 'true'; } catch { return false; } });
  const showGuide = (show: boolean) => { setGuideHidden(!show); try { localStorage.setItem(guideKey, String(!show)); } catch {} };
  const recent = mine.data?.items || [];
  const openPulls = recent.flatMap(item => item.reviews.items.filter(pr => pr.state === 'open' && !pr.merged).map(pr => ({ pr, repo: item.repository }))).sort((a, b) => Date.parse(b.pr.updatedAt) - Date.parse(a.pr.updatedAt));
  return <div className="workbench">
    <div className="workbench-heading"><div><h1>工作台</h1><span className="workbench-user">{me.user!.name || me.user!.login}</span></div><div className="workbench-actions">{guideHidden && <button className="text-link restore-guide" onClick={() => showGuide(true)}>显示协作指引</button>}<Link className="button primary" to="/projects/new"><Plus size={16} />创建项目</Link></div></div>
    <div className="workbench-layout"><div className="workbench-main">
      <section className="workbench-projects" aria-labelledby="workbench-projects-title"><div className="section-heading"><h2 id="workbench-projects-title">我的项目 <span className="count-pill">{mine.data?.total ?? '—'}</span></h2><Link className="text-link" to="/projects">查看全部<ArrowRight size={14} /></Link></div>
        {mine.isPending ? <Pending /> : mine.error ? <Failed retry={() => mine.refetch()} /> : recent.length ? <div className="repo-grid home-grid">{recent.map(item => <RepositoryCard key={item.repository.id} repo={item.repository} workspace={item} userId={userId} />)}</div> : <div className="workbench-empty"><h3>还没有项目</h3><p>点击右上方“创建项目”，或请负责人邀请你加入。</p></div>}
      </section>
      <section className="workbench-campus" aria-labelledby="workbench-campus-title"><div className="section-heading"><h2 id="workbench-campus-title">校内分享</h2><Link className="text-link" to="/explore">查看全部<ArrowRight size={14} /></Link></div>
        {campus.isPending ? <Pending /> : campus.error ? <Failed retry={() => campus.refetch()} /> : campus.data.items.length ? <div className="workbench-campus-list">{campus.data.items.map(({ repository: repo }) => <article key={repo.id} className="workbench-campus-row"><div><h3><Link to={`/repo/${repo.id}`}><span>{repo.owner} / </span>{repo.name}</Link></h3><p>{repo.description || '暂无项目说明'}</p></div><div className="campus-facts"><Language name={repo.language} /><Visibility value={repo.visibility} /></div></article>)}</div> : <div className="workbench-empty"><h3>暂无校内分享</h3><p>项目负责人开启校内分享后，项目会出现在这里。</p></div>}
      </section>
    </div><aside className="workbench-aside" aria-label="协作概览">
      <section className="workbench-widget workbench-pulls" aria-labelledby="workbench-pulls-title"><div className="widget-heading"><h2 id="workbench-pulls-title"><GitPullRequest size={16} />待合并审核</h2></div><p className="widget-scope">{mine.data ? `仅最近 ${recent.length} 个项目 · 未合并的修改` : mine.error ? '项目范围暂不可用' : '正在读取项目范围…'}</p>
        {mine.isPending ? <Pending /> : mine.error ? <Failed retry={() => mine.refetch()} /> : <>{openPulls.length > 0 && <ul className="workbench-pull-list">{openPulls.slice(0, 5).map(({ pr, repo }) => <li key={`${repo.id}:${pr.number}`}><Link to={`/repo/${repo.id}/pulls/${pr.number}`}><GitPullRequest size={15} /><span><strong>{pr.title}</strong><small>{repo.name} <code>#{pr.number}</code></small></span></Link></li>)}</ul>}{!openPulls.length && <p className="widget-empty">这些项目暂无待合并审核。</p>}{(openPulls.length > 5 || recent.some(item => item.reviews.hasMore)) && <p className="widget-scope">此处最多显示 5 条，完整列表请进入项目的修改审核。</p>}</>}
      </section>
      {!guideHidden && <CollaborationGuide dismiss={() => showGuide(false)} />}
    </aside></div>
  </div>;
}
