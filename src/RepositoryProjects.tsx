import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, GitPullRequest, Kanban, MessageSquare, RefreshCw, Search } from 'lucide-react';
import type { MeResponse, Repository } from '../shared/contracts';
import type { ProjectBoard, ProjectCardPlacementManagement, ProjectCatalog, RepositoryProject } from '../shared/projects';
import { API, ApiFailure, request } from './api';
import { CompactSelect } from './CompactSelect';
import { useDisplayMode } from './DisplayMode';
import { checkedProjectBoard, checkedProjectCatalog } from './project-board-read';
import { checkCardContext, invalidManagement, type BoardAction } from './project-board-manage';
import { ProjectBoardEditor, ProjectDefinitionEditor } from './ProjectBoardEditors';
import ProjectMembershipPanel from './ProjectMembershipPanel';
import { recoverMembership } from './project-membership-client';
import { positiveId } from './admin-reads';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery, type WorkflowTarget } from './workflow-write';
import './repository-projects.css';

// Mounted, account/session/repository-scoped data only. No query cache,
// persistence, focus refetch, retry, background refresh or product writes.
export function useBoardRead<T>(me: MeResponse, path: string, validate: (value: unknown) => T, enabled: boolean) {
  const [revision, setRevision] = useState(0);
  const key = `${me.user!.id}:${me.user!.login}:${me.csrfToken}:${me.mode}:${path}:${revision}:${enabled}`;
  const [snapshot, setSnapshot] = useState<{ key: string; loading: boolean; data?: T; error?: unknown }>({ key, loading: enabled });
  useEffect(() => {
    const controller = new AbortController();
    setSnapshot({ key, loading: enabled });
    if (enabled) void request<unknown>(API + path, controller.signal, { cache: 'no-store' }).then(validate).then(data => {
      if (!controller.signal.aborted) setSnapshot({ key, loading: false, data });
    }).catch(error => { if (!controller.signal.aborted) setSnapshot({ key, loading: false, error }); });
    return () => controller.abort();
  }, [key]);
  return { ...(snapshot.key === key ? snapshot : { key, loading: enabled, data: undefined, error: undefined }), refresh: () => setRevision(v => v + 1) };
}

function ReadFailure({ error, retry }: { error: unknown; retry(): void }) {
  const e = error instanceof ApiFailure ? error : undefined;
  const disabled = e?.code === 'PROJECTS_READ_DISABLED', reauth = e?.status === 401;
  const title = disabled ? '当前环境尚未开放任务看板'
    : reauth ? '需要重新登录'
    : e?.status === 413 ? '看板超出读取范围'
    : e?.status === 409 ? '看板内容或访问权限已变化'
    : e?.status === 403 || e?.status === 404 ? '看板或内容不可访问'
    : e?.status === 422 ? '当前看板或讨论单元不可读取' : '暂时无法读取任务看板';
  return <div className="board-state" role={disabled ? 'status' : 'alert'}><Kanban size={25} /><h3>{title}</h3><p>{error instanceof Error ? error.message : '请重新读取后核对。'}</p>{e?.status === 413 && <p>不会截取部分卡片冒充完整看板。</p>}{reauth ? <a href="/auth/login" className="button secondary">重新登录</a> : <button className="button secondary" type="button" onClick={retry}>重新读取看板</button>}</div>;
}

export default function RepositoryProjects({ me, repo, rest }: { me: MeResponse; repo: Repository; rest: string }) {
  const { mode } = useDisplayMode();
  const validId = !rest || /^[1-9]\d*$/.test(rest) && Number.isSafeInteger(Number(rest));
  const wanted = rest ? Number(rest) : null, canRead = validId && me.mode === 'gitea' && repo.projectsEnabled !== false;
  const path = `/repos/${repo.id}/projects${rest ? '/' + rest : ''}`;
  const read = useBoardRead<ProjectCatalog | ProjectBoard>(me, path, value => wanted === null ? checkedProjectCatalog(value) : checkedProjectBoard(value, wanted), canRead);
  const catalog = read.data && 'projects' in read.data ? read.data : undefined;
  const board = read.data && 'columns' in read.data ? read.data : undefined;
  const [query, setQuery] = useState(''), [status, setStatus] = useState('all');
  const [action, setAction] = useState<BoardAction>(), [result, setResult] = useState('');
  const [membershipOpen, setMembershipOpen] = useState(false), [deleted, setDeleted] = useState(false);
  const write = useWorkflowWrite(me, repo.id, 'project-board-' + (wanted ?? 'catalog'), '看板操作');
  const writable = canRead && repo.permissions.write && !repo.archived;
  const disabled = write.busy || !!write.pending || !!action || read.loading || membershipOpen;
  const panel = useRef<HTMLDivElement>(null);
  useWorkflowLeaveGuard(!!action && !write.pending, write.busy);
  useEffect(() => { if (action || membershipOpen) panel.current?.scrollIntoView({ block: 'nearest' }); }, [action, membershipOpen]);
  const projects = catalog?.projects.filter(p => (status === 'all' || p.state === status) && (p.title + '\n' + p.description).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  function start(next: BoardAction) { if (disabled || !writable) return; write.clearError(); setResult(''); setAction(next); }
  function finish(text: string, wasDeleted = false) {
    setAction(undefined); setMembershipOpen(false); setResult(text);
    if (wasDeleted) setDeleted(true); else read.refresh();
  }
  function close() { setAction(undefined); write.clearError(); }
  async function recover(target: WorkflowTarget) {
    if (wanted === null && target.operation === 'project-create' && target.name) {
      const catalog = checkedProjectCatalog(await request(API + path, undefined, { cache: 'no-store' }));
      const matches = catalog.projects.filter(item => item.title === target.name);
      return matches.length ? `当前目录显示「${target.name}」 ${matches.map(item => '#' + item.id).join('、')}。请结合说明核对原操作。`
        : `最新目录未显示「${target.name}」。`;
    }
    if (!positiveId(wanted) || target.projectId !== wanted) throw invalidManagement();
    if (target.operation === 'membership-change') return recoverMembership(repo, wanted, target);
    if (['card-attach', 'card-move', 'card-detach'].includes(target.operation)) {
      if (!positiveId(target.number) || !positiveId(target.cardId) || !['issue', 'pull'].includes(target.cardKind ?? '')) throw invalidManagement();
      const reply = await request<ProjectCardPlacementManagement>(API + path + '/cards/' + target.number +
        (target.operation === 'card-detach' ? '/detach/manage' : '/manage'), undefined, { cache: 'no-store' });
      const current = checkCardContext(reply, wanted, target.number);
      if (current.card.id !== target.cardId || current.card.kind !== target.cardKind) throw invalidManagement();
      const column = current.columns.find(item => item.id === current.columnId);
      return `原任务 #${target.number}「${current.card.title}」${column ? '当前位于「' + column.title + '」' : '当前未绑定此看板'}。`;
    }
    const current = checkedProjectBoard(await request(API + path, undefined, { cache: 'no-store' }), wanted);
    if (target.operation === 'project-update') return `看板 #${wanted} 当前为「${current.project.title}」 · ${current.project.state === 'open' ? '进行中' : '已关闭'}。说明为「${current.project.description || '无'}」。`;
    if (!['column-create', 'column-update', 'column-default', 'column-order'].includes(target.operation)) throw invalidManagement();
    return '当前完整列清单　' + (current.columns.map(column => `#${column.id} ${column.title}（顺序 ${column.sorting}${column.default ? '，默认' : ''}）`).join('、') || '无任务列') + '。';
  }
  const editors = { me, repo, write, close, done: finish };
  return <section className="repository-projects" aria-label="任务看板">
    <div className="board-heading"><div><h2><Kanban size={21} />{mode === 'professional' ? '任务看板 · Projects' : '任务看板'}</h2><p>按任务列查看问题与修改审核。</p></div>{canRead && !deleted && <button className="button secondary small" type="button" disabled={disabled} onClick={read.refresh}><RefreshCw size={14} className={read.loading ? 'spin' : ''} />刷新看板</button>}</div>
    {!validId ? <p className="board-state" role="alert">看板编号无效。<Link to={`/repo/${repo.id}/projects`}>返回看板目录</Link></p>
      : me.mode === 'demo' ? <div className="board-state"><Kanban size={28} /><h3>示例环境暂不模拟任务看板</h3><p>连接真实代码服务并开放看板读取后，可查看仓库中已有的看板和任务。</p><Link className="text-link" to={`/repo/${repo.id}/issues`}>查看问题讨论</Link></div>
      : repo.projectsEnabled === false ? <div className="board-state"><Kanban size={28} /><h3>此项目尚未开启任务看板</h3><p>请联系项目管理员在代码服务中开启 Projects 单元，再重新进入。</p></div>
      : <>
        {wanted !== null && <Link className="board-back" to={`/repo/${repo.id}/projects`}><ArrowLeft size={14} />所有任务看板</Link>}
        <WorkflowRecovery write={write} noun="看板操作" read={recover} after={() => finish('已结束看板操作核对。')} />
        {result && <p role="status" className="collab-notice">{result}</p>}
        {write.error && <p role="alert" className="inline-error">{write.error}</p>}
        {deleted ? null : read.loading ? <p className="board-state" role="status">正在完整读取看板，请稍候…</p> : read.error ? <ReadFailure error={read.error} retry={read.refresh} /> : catalog ? <>
          {writable && <div className="board-management-actions"><button type="button" className="button primary small" disabled={disabled} onClick={() => start({ kind: 'project' })}>创建任务看板</button></div>}
          {writable && action && <div ref={panel} className="board-management-scroll"><ProjectDefinitionEditor {...editors} /></div>}
          <div className="board-catalog-toolbar"><label className="board-search"><Search size={16} /><input type="search" aria-label="查找任务看板" placeholder="查找看板名称或说明…" value={query} onChange={e => setQuery(e.target.value)} /></label><CompactSelect label="看板状态" value={status} onChange={setStatus} options={[{ value: 'all', label: '全部状态' }, { value: 'open', label: '进行中' }, { value: 'closed', label: '已关闭' }]} /><span>{projects!.length} / {catalog.projects.length} 个看板</span></div>
          {projects!.length ? <ul className="board-catalog">{projects!.map(p => <CatalogItem key={p.id} project={p} repoId={repo.id} />)}</ul> : <div className="board-state"><Kanban size={25} /><h3>{catalog.projects.length ? '没有匹配的看板' : '此项目暂无任务看板'}</h3><p>{catalog.projects.length ? '试试其他关键词或状态。' : writable ? '创建任务看板后即可添加任务列。' : '项目成员建立看板后，可在这里查看。'}</p>{catalog.projects.length > 0 && <button className="button secondary" type="button" onClick={() => { setQuery(''); setStatus('all'); }}>清除看板筛选</button>}</div>}
        </> : board ? <>
          <div className="board-title"><h3>{board.project.title || '未命名看板'}</h3><span className="board-project-state">{board.project.state === 'open' ? '进行中' : '已关闭'}</span></div>
          {board.project.description && <p className="board-description">{board.project.description}</p>}
          <div className="board-management-actions">
            <Link className="button secondary small" to={`/repo/${repo.id}/projects/${board.project.id}/workspace`}>字段与视图</Link>
            {writable && <button type="button" className="button secondary small" disabled={disabled} onClick={() => start({ kind: 'project' })}>编辑看板</button>}
            {writable && !membershipOpen && <button type="button" className="text-link" disabled={disabled}
              onClick={() => { write.clearError(); setResult(''); setMembershipOpen(true); }}>完整成员与排序</button>}
            {writable && board.project.state === 'open' && <>
              <button type="button" className="button secondary small" disabled={disabled} onClick={() => start({ kind: 'column' })}>新增看板列</button>
              <button type="button" className="text-link" disabled={disabled || !board.columns.length} onClick={() => start({ kind: 'order' })}>调整列顺序</button>
              <button type="button" className="text-link" disabled={disabled || !board.columns.length} onClick={() => start({ kind: 'default' })}>设置默认列</button>
              <button type="button" className="button primary small" disabled={disabled || !board.columns.length} onClick={() => start({ kind: 'card' })}>添加现有任务</button>
            </>}
          </div>
          {writable && action && <div ref={panel} className="board-management-scroll"><ProjectBoardEditor {...editors} project={board.project} action={action} /></div>}
          {writable && membershipOpen && <div ref={panel} className="board-management-scroll"><ProjectMembershipPanel me={me} repo={repo} projectId={board.project.id}
            write={write} close={() => { setMembershipOpen(false); write.clearError(); }} done={finish} /></div>}
          <p className="board-coverage">已读取 {board.columns.length} 列、{board.columns.reduce((n, c) => n + c.cards.length, 0)} 张列内卡片。不包含未分配到列的任务。</p>
          {board.columns.length ? <div className="board-scroll" tabIndex={0} role="region" aria-label="看板任务列，可左右滚动"><div className="board-columns">{board.columns.map(col => <section key={col.id} className="board-column" aria-label={col.title || '未命名任务列'}>
            <header>{col.color && <span className="board-column-dot" style={{ backgroundColor: col.color }} aria-hidden="true" />}<h4>{col.title || '未命名任务列'}</h4>{col.default && <small>默认</small>}<span className="board-column-count">{col.cards.length}</span>
              {writable && board.project.state === 'open' && <button type="button" className="text-link" disabled={disabled} aria-label={`编辑「${col.title || '#' + col.id}」列`} onClick={() => start({ kind: 'column', columnId: col.id })}>编辑</button>}
            </header>
            <ul>{col.cards.map(card => <li key={card.id}>
              <Link className="board-task" to={`/repo/${repo.id}/${card.kind === 'issue' ? 'issues' : 'pulls'}/${card.number}`}><span className="board-task-kind">{card.kind === 'issue' ? <MessageSquare size={14} /> : <GitPullRequest size={14} />}{card.kind === 'issue' ? mode === 'professional' ? 'Issue' : '问题' : mode === 'professional' ? 'PR' : '修改审核'} #{card.number}</span><strong>{card.title || '未命名任务'}</strong><span className="board-task-meta"><span>{card.state === 'closed' && <CheckCircle2 size={12} />}{card.state === 'open' ? '进行中' : '已关闭'}</span><time dateTime={card.updatedAt}>{new Date(card.updatedAt).toLocaleDateString('zh-CN')}</time></span></Link>
              {writable && board.project.state === 'open' && <div className="board-card-actions">
                <button type="button" className="text-link" disabled={disabled || board.columns.length < 2} aria-label={`移动任务 #${card.number}`} onClick={() => start({ kind: 'card', number: card.number, card })}>移动</button>
                <button type="button" className="text-link" disabled={disabled} aria-label={`移出任务 #${card.number}`} onClick={() => start({ kind: 'card', detach: true, number: card.number, card })}>移出</button>
              </div>}
            </li>)}</ul>{!col.cards.length && <p className="board-empty-column">此列暂无任务</p>}</section>)}</div></div> : <div className="board-state"><h3>这个看板还没有任务列</h3><p>{writable && board.project.state === 'open' ? '新增任务列后可添加现有任务。' : '此处不推断或补造未分配任务。'}</p></div>}
        </> : null}
        {read.data && !deleted && <p className="board-footnote">{writable ? '非实时更新，可刷新核对看板内容。' : '只读浏览 · 非实时更新，可按需刷新核对。'}</p>}
      </>}
  </section>;
}

function CatalogItem({ project, repoId }: { project: RepositoryProject; repoId: number }) {
  return <li><Link to={`/repo/${repoId}/projects/${project.id}`}><span className="board-catalog-icon" aria-hidden="true"><Kanban size={20} /></span><div><strong>{project.title || '未命名看板'}</strong>{project.description && <p>{project.description}</p>}</div><span className="board-project-state">{project.state === 'open' ? '进行中' : '已关闭'}</span><ArrowRight size={16} aria-hidden="true" /></Link></li>;
}
