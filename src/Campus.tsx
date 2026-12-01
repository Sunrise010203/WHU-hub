import { useRef, useState, type ReactNode } from 'react';
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, Flag, Plus } from 'lucide-react';
import type { MeResponse, PageResult } from '../shared/contracts';
import type { CampusClaim, CampusSubmission, CampusSubmissionDetail, CampusTask, CampusTaskDetail, CampusTaskKind, CodeVersion } from '../shared/campus';
import { API, request } from './api';
import CodeVersionPicker from './CodeVersionPicker';
import VsixHandoff from './VsixHandoff';
import CourseLibrary from './CourseLibrary';
import './campus.css';

const rootFor = (kind: CampusTaskKind) => kind === 'assignment' ? '/teaching' : '/challenges';
const titleFor = (kind: CampusTaskKind) => kind === 'assignment' ? '课程作业' : '揭榜挂帅';
const date = (value: string) => new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
const closed = (task: CampusTask) => task.closed || !!task.deadline && Date.parse(task.deadline) <= Date.now();
function json(me: MeResponse, body: unknown, method = 'POST') { return { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(body) }; }
export function CampusError({ error }: { error: unknown }) { return error ? <p className="inline-error" role="alert">{error instanceof Error ? error.message : '操作失败，请重试。'}</p> : null; }
export function CampusPager({ page, hasMore, setPage }: { page: number; hasMore: boolean; setPage(value: number): void }) { return <div className="campus-actions"><button className="button secondary small" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button><span>第 {page} 页</span><button className="button secondary small" type="button" disabled={!hasMore} onClick={() => setPage(page + 1)}>下一页</button></div>; }
function Status({ pending, error, children }: { pending: boolean; error: unknown; children: ReactNode }) { if (pending) return <p role="status">正在读取…</p>; if (error) return <CampusError error={error} />; return children; }

export default function CampusPage({ me, kind }: { me: MeResponse; kind: CampusTaskKind }) {
  const role = useQuery({ queryKey: ['campus-role', me.user!.id], queryFn: ({ signal }) => request<{ role: 'teacher' | 'student' }>(`${API}/campus/me`, signal) });
  return <div className="campus-page"><Status pending={role.isPending} error={role.error}><Routes>
    <Route index element={<TaskList me={me} kind={kind} teacher={role.data?.role === 'teacher'} />} />
    <Route path="new" element={role.data?.role === 'teacher' ? <CreateTask me={me} kind={kind} /> : <p>仅教师可发布任务。</p>} />
    <Route path=":id" element={<TaskDetail me={me} kind={kind} teacher={role.data?.role === 'teacher'} />} />
    {kind === 'assignment' && me.collaborationFeatures?.vsixSignals && <Route path=":id/troubleshooting" element={<CourseLibrary me={me} />} />}
    <Route path=":id/submissions/:submissionId" element={<SubmissionDetail me={me} kind={kind} teacher={role.data?.role === 'teacher'} />} />
    <Route path="*" element={<p>页面不存在。<Link to={rootFor(kind)}>返回列表</Link></p>} />
  </Routes></Status></div>;
}
function TaskList({ me, kind, teacher }: { me: MeResponse; kind: CampusTaskKind; teacher: boolean }) {
  const [page, setPage] = useState(1), root = rootFor(kind);
  const tasks = useQuery({ queryKey: ['campus-tasks', me.user!.id, kind, page], queryFn: ({ signal }) => request<PageResult<CampusTask>>(`${API}/campus/tasks?kind=${kind}&page=${page}`, signal) });
  return <><header className="page-heading"><div><span className="campus-kicker">{kind === 'assignment' ? <BookOpen size={16} /> : <Flag size={16} />}{kind === 'assignment' ? '让每一次提交都有迹可循' : '把真实问题变成你的作品'}</span><h1>{titleFor(kind)}</h1><p>{kind === 'assignment' ? '指定学生、固定版本提交、教师批阅。作业内容不公开。' : '教师发布榜题，学生自主揭榜，开发后提交成果验收。'}</p></div>{teacher && <Link className="button primary" to={`${root}/new`}><Plus size={16} />{kind === 'assignment' ? '发布作业' : '发布榜题'}</Link>}</header>
    <Status pending={tasks.isPending} error={tasks.error}><div className="campus-task-list">{tasks.data?.items.map(task => <Link className="campus-panel campus-task-card" to={`${root}/${task.id}`} key={task.id}><div className="campus-actions"><span className={'campus-state' + (closed(task) ? ' muted' : '')}>{closed(task) ? '已截止 / 已关闭' : '进行中'}</span><span className="campus-muted">{task.teacher.name} 发布</span></div><h2>{task.title}</h2><p>{task.description.slice(0, 160)}</p><footer>{task.deadline ? `截止：${date(task.deadline)}（北京时间）` : '未设截止时间'}<span>查看任务 →</span></footer></Link>)}{tasks.data?.items.length === 0 && <div className="campus-panel campus-empty"><h2>{teacher ? '发布第一项任务' : kind === 'assignment' ? '暂时没有分配给你的作业' : '等待第一道榜题'}</h2><p>{teacher ? '说明目标和验收标准，让学生在同一个平台完成开发与提交。' : '任务发布后会出现在这里。'}</p></div>}</div>{tasks.data && <CampusPager page={page} hasMore={tasks.data.hasMore} setPage={setPage} />}</Status></>;
}
function CreateTask({ me, kind }: { me: MeResponse; kind: CampusTaskKind }) {
  const navigate = useNavigate(), client = useQueryClient(), [title, setTitle] = useState(''), [description, setDescription] = useState(''), [criteria, setCriteria] = useState(''), [students, setStudents] = useState(''), [deadline, setDeadline] = useState('');
  const create = useMutation({ mutationFn: () => request<CampusTask>(`${API}/campus/tasks`, undefined, json(me, { kind, title, description, criteria, students: kind === 'assignment' ? students.split(/[\s,，]+/).filter(Boolean) : [], deadline: deadline ? new Date(`${deadline}+08:00`).toISOString() : null })), onSuccess: async task => { await client.invalidateQueries({ queryKey: ['campus-tasks'] }); navigate(`${rootFor(kind)}/${task.id}`); } });
  return <><Link className="back-link" to={rootFor(kind)}><ArrowLeft size={16} />返回{titleFor(kind)}</Link><h1>{kind === 'assignment' ? '发布作业' : '发布榜题'}</h1><form className="campus-panel campus-form" onSubmit={event => { event.preventDefault(); create.mutate(); }}><fieldset disabled={create.isPending}>
    <label className="campus-field">标题<input value={title} onChange={event => setTitle(event.target.value)} required maxLength={100} /></label>
    <label className="campus-field">任务说明<textarea value={description} onChange={event => setDescription(event.target.value)} required maxLength={5000} rows={6} /></label>
    <label className="campus-field">验收标准<textarea value={criteria} onChange={event => setCriteria(event.target.value)} required maxLength={2000} rows={3} placeholder="说明需要交付什么、如何判定完成。" /></label>
    {kind === 'assignment' && <label className="campus-field">指定学生用户名<textarea value={students} onChange={event => setStudents(event.target.value)} required rows={3} placeholder="填写平台用户名，使用逗号或换行分隔，例如 lin, chen。最多 200 人。" /><small>请核对真实用户名；不会自动邀请或修改仓库权限。</small></label>}
    <label className="campus-field">截止时间（北京时间，可不填）<input type="datetime-local" value={deadline} onChange={event => setDeadline(event.target.value)} /></label>
    <p className="campus-notice">{kind === 'assignment' ? '仅你与指定学生可查看此作业；每位学生只能查看自己的提交。' : '榜题对平台登录用户可见；学生先揭榜再提交。成果代码仅提交者与发布教师可见。'}</p>
    <button className="button primary" type="submit" disabled={!title.trim() || !description.trim() || !criteria.trim()}>{create.isPending ? '正在发布…' : '确认发布'}</button>
  </fieldset><CampusError error={create.error} /></form></>;
}
function TaskDetail({ me, kind, teacher }: { me: MeResponse; kind: CampusTaskKind; teacher: boolean }) {
  const { id } = useParams(), client = useQueryClient(), [page, setPage] = useState(1);
  const task = useQuery({ queryKey: ['campus-task', me.user!.id, id], queryFn: ({ signal }) => request<CampusTaskDetail>(`${API}/campus/tasks/${id}`, signal) });
  const submissions = useQuery({ queryKey: ['campus-submissions', me.user!.id, id, page], queryFn: ({ signal }) => request<PageResult<CampusSubmission>>(`${API}/campus/tasks/${id}/submissions?page=${page}`, signal) });
  const refresh = () => client.invalidateQueries({ queryKey: ['campus-task', me.user!.id, id] });
  const claim = useMutation({ mutationFn: () => request(`${API}/campus/tasks/${id}/claim`, undefined, json(me, {})), onSuccess: refresh });
  const toggle = useMutation({ mutationFn: () => request(`${API}/campus/tasks/${id}`, undefined, json(me, { closed: !task.data!.task.closed }, 'PATCH')), onSuccess: async () => { await refresh(); await client.invalidateQueries({ queryKey: ['campus-tasks'] }); } });
  const value = task.data?.task, owns = teacher && value?.teacher.id === me.user!.id;
  return <><Link className="back-link" to={rootFor(kind)}><ArrowLeft size={16} />返回{titleFor(kind)}</Link><Status pending={task.isPending} error={task.error}>{value && <>
    <header className="page-heading"><div><span className="campus-kicker">{titleFor(value.kind)} · {closed(value) ? '已截止 / 已关闭' : '进行中'}</span><h1>{value.title}</h1><p>{value.teacher.name} 发布 · {value.deadline ? `截止 ${date(value.deadline)}（北京时间）` : '未设置截止时间'}</p></div>{owns && <button className="button secondary" disabled={toggle.isPending} onClick={() => toggle.mutate()}>{value.closed ? '重新开放任务' : '关闭任务'}</button>}</header><CampusError error={toggle.error} />
    <section className="campus-panel"><h2 id="course-instructions">任务说明</h2><p className="campus-prose">{value.description}</p><h3 id="course-criteria">验收标准</h3><p className="campus-prose">{value.criteria}</p>{owns && value.kind === 'assignment' && <p className="campus-muted">指定学生：{value.students.join('、')}</p>}{owns && value.kind === 'assignment' && me.collaborationFeatures?.vsixSignals && <Link className="button secondary" to={`/teaching/${value.id}/troubleshooting`}>管理课程踩坑库</Link>}</section>
    {owns && task.data?.workbenchVersion && <CriteriaEdit key={task.data.workbenchVersion} me={me} task={value} version={task.data.workbenchVersion} refresh={refresh} />}
    {owns && value.kind === 'challenge' && <Claims me={me} id={value.id} />}
    {!teacher && !closed(value) && <>{value.kind === 'challenge' && !task.data?.claimed ? <section className="campus-panel"><h2>准备好迎接挑战？</h2><p>揭榜后即可开发并提交成果。首版按个人揭榜，协作可通过项目成员管理开展。</p><button className="button primary" disabled={claim.isPending} onClick={() => claim.mutate()}>{claim.isPending ? '正在揭榜…' : '我要揭榜'}</button><CampusError error={claim.error} />{me.collaborationFeatures?.vsixSignals && me.collaborationFeatures.vsixWorkbench && <ChallengePreview me={me} id={value.id} />}</section> : <SubmitWork key={value.id} me={me} task={value} onSuccess={async () => { setPage(1); await client.invalidateQueries({ queryKey: ['campus-submissions'] }); }} />}</>}
    <section className="campus-panel"><h2>{owns ? '学生提交记录' : '我的提交记录'}</h2><Status pending={submissions.isPending} error={submissions.error}>{submissions.data?.items.length === 0 && <p className="campus-muted">暂无提交。每次正式提交都会保留独立版本记录。</p>}<div className="campus-submission-list">{submissions.data?.items.map(item => <Link key={item.id} to={`${rootFor(kind)}/${id}/submissions/${item.id}`}><span><strong>{item.student.name}</strong> · {date(item.createdAt)}<small>{item.repositoryName} @{item.commitSha.slice(0, 8)} · {item.paths.length} 个文件</small></span><span className="campus-state">{item.reviews.length ? item.reviews[item.reviews.length - 1].verdict === 'accepted' ? '已通过' : '需修改' : '待批阅'}</span></Link>)}</div>{submissions.data && <CampusPager page={page} hasMore={submissions.data.hasMore} setPage={setPage} />}</Status></section>
  </>}</Status></>;
}
function CriteriaEdit({ me, task, version, refresh }: { me: MeResponse; task: CampusTask; version: string; refresh(): Promise<unknown> }) {
  const [criteria, setCriteria] = useState(task.criteria);
  const edit = useMutation({ mutationFn: () => request(`${API}/campus/tasks/${task.id}`, undefined, json(me, { criteria, version, confirm: true }, 'PATCH')), onSuccess: refresh });
  return <details className="campus-panel"><summary>更新验收标准</summary><form className="campus-form" onSubmit={event => { event.preventDefault(); if (window.confirm('确认更新验收标准？已接收旧版本的同学会收到重新核对提示。')) edit.mutate(); }}>
    <label className="campus-field">新的验收标准<textarea rows={4} required maxLength={2000} value={criteria} onChange={event => setCriteria(event.target.value)} /></label>
    <button className="button secondary" disabled={edit.isPending || !criteria.trim() || criteria.trim() === task.criteria}>确认更新</button><CampusError error={edit.error} />
  </form></details>;
}
function ChallengePreview({ me, id }: { me: MeResponse; id: string }) {
  const [repoId, setRepoId] = useState(0), [version, setVersion] = useState<CodeVersion | null>(null);
  return <details><summary>先在 VS Code 核对榜题（不会领取）</summary><CodeVersionPicker me={me} value={version} onChange={setVersion} onRepositoryChange={setRepoId} />
    {repoId > 0 && <VsixHandoff key={repoId} me={me} path={`/campus/tasks/${id}/vsix-handoff`} repositoryId={repoId} />}</details>;
}
function Claims({ me, id }: { me: MeResponse; id: string }) {
  const [page, setPage] = useState(1);
  const claims = useQuery({ queryKey: ['campus-claims', me.user!.id, id, page], queryFn: ({ signal }) => request<PageResult<CampusClaim>>(`${API}/campus/tasks/${id}/claims?page=${page}`, signal) });
  return <section className="campus-panel"><h2>揭榜学生</h2><Status pending={claims.isPending} error={claims.error}>{claims.data?.items.length === 0 && <p>暂无学生揭榜。</p>}{claims.data?.items.map(item => <p key={item.student.id}>{item.student.name}（@{item.student.login}） · {date(item.createdAt)}</p>)}{claims.data && <CampusPager page={page} hasMore={claims.data.hasMore} setPage={setPage} />}</Status></section>;
}
function SubmitWork({ me, task, onSuccess }: { me: MeResponse; task: CampusTask; onSuccess(): Promise<void> }) {
  const [params] = useSearchParams();
  const id = params.get('workbenchRepo') || '', sha = params.get('workbenchSha') || '';
  const initial = me.collaborationFeatures?.vsixWorkbench && /^[1-9]\d{0,14}$/.test(id) && /^[a-f0-9]{40}$/.test(sha) ? { repositoryId: Number(id), commitSha: sha, paths: [] } : null;
  const [version, setVersion] = useState<CodeVersion | null>(initial), [repoId, setRepoId] = useState(initial?.repositoryId ?? 0), [note, setNote] = useState(''), [confirmed, setConfirmed] = useState(false), [saved, setSaved] = useState(false);
  const attempt = useRef<{ digest: string; id: string } | null>(null);
  const send = useMutation({ mutationFn: () => {
    const digest = JSON.stringify({ version, note });
    if (attempt.current?.digest !== digest) attempt.current = { digest, id: crypto.randomUUID() };
    return request<CampusSubmissionDetail>(`${API}/campus/tasks/${task.id}/submissions`, undefined, json(me, { ...version, requestId: attempt.current.id, note, confirm: true }));
  }, onSuccess: async () => { setSaved(true); setConfirmed(false); await onSuccess(); } });
  return <section className="campus-panel"><h2>正式提交{task.kind === 'challenge' ? '成果' : '作业'}</h2><p className="campus-muted">先在项目中上传代码并保存为提交，再选择版本。只复制勾选的文本文件，不运行代码，不改变仓库权限。</p><form onSubmit={event => { event.preventDefault(); if (version?.paths.length && confirmed) send.mutate(); }}>
    {task.kind === 'assignment' && <p className="campus-notice">作业仅允许从成员可见项目提交。建议创建“课程作业”场景项目，避免公开作业源码。</p>}
    <CodeVersionPicker me={me} value={version} privateOnly={task.kind === 'assignment'} disabled={send.isPending} onRepositoryChange={setRepoId} onChange={value => { setVersion(value); setConfirmed(false); setSaved(false); }} />
    {me.collaborationFeatures?.vsixWorkbench && repoId > 0 && <VsixHandoff key={repoId} me={me} path={`/campus/tasks/${task.id}/vsix-handoff`} repositoryId={repoId} />}
    <label className="campus-field">提交说明<textarea maxLength={2000} value={note} disabled={send.isPending} rows={2} onChange={event => { setNote(event.target.value); setSaved(false); }} /></label>
    <label className="campus-check"><input type="checkbox" checked={confirmed} disabled={send.isPending} onChange={event => setConfirmed(event.target.checked)} />我已核对 SHA 和所选文件，同意将这些文件的完整快照提交给{task.teacher.name}批阅。提交后不能撤回，后续修改请另交新版本。</label>
    <button className="button primary" disabled={send.isPending || !version?.paths.length || !confirmed || saved}>{send.isPending ? '正在保存快照…' : '确认正式提交'}</button><CampusError error={send.error} />{saved && <p role="status" className="campus-success">已提交并保存固定版本，请在下方记录中查看代码与反馈。</p>}
  </form></section>;
}
function SubmissionDetail({ me, kind, teacher }: { me: MeResponse; kind: CampusTaskKind; teacher: boolean }) {
  const { id, submissionId } = useParams(), client = useQueryClient(), [path, setPath] = useState(''), [feedback, setFeedback] = useState(''), [verdict, setVerdict] = useState('changes_requested');
  const submission = useQuery({ queryKey: ['campus-submission', me.user!.id, submissionId], queryFn: ({ signal }) => request<CampusSubmissionDetail>(`${API}/campus/submissions/${submissionId}`, signal) });
  const task = useQuery({ queryKey: ['campus-task', me.user!.id, id], queryFn: ({ signal }) => request<CampusTaskDetail>(`${API}/campus/tasks/${id}`, signal) });
  const review = useMutation({ mutationFn: () => request(`${API}/campus/submissions/${submissionId}/reviews`, undefined, json(me, { verdict, feedback })), onSuccess: async () => { setFeedback(''); await client.invalidateQueries({ queryKey: ['campus-submission'] }); await client.invalidateQueries({ queryKey: ['campus-submissions'] }); } });
  const value = submission.data, file = value?.files.find(file => file.path === path) || value?.files[0];
  return <><Link className="back-link" to={`${rootFor(kind)}/${id}`}><ArrowLeft size={16} />返回任务</Link><h1>提交快照与反馈</h1><Status pending={submission.isPending} error={submission.error}>{value && <>
    <section className="campus-panel"><h2>{value.student.name}的提交</h2><p>{date(value.createdAt)} · {value.repositoryName}</p><p className="campus-sha"><code>{value.commitSha}</code></p><p className="campus-prose">{value.note}</p><p className="campus-notice">这是正式提交时保存的独立快照，不是当前仓库的最新代码。教师无需获得整个私有仓库的读取权限。</p><label className="campus-field">快照文件<select aria-label="快照文件" value={file?.path || ''} onChange={event => setPath(event.target.value)}>{value.files.map(file => <option key={file.path}>{file.path}</option>)}</select></label>{file && <pre className="campus-code" aria-label={`${file.path} 提交快照`}><code>{file.content}</code></pre>}</section>
    <section className="campus-panel"><h2>教师反馈</h2>{value.reviews.length === 0 && <p className="campus-muted">教师尚未批阅。</p>}{value.reviews.map(item => <article className="campus-review" key={item.id}><strong>{item.verdict === 'accepted' ? '通过验收' : '需要修改'}</strong><small>{item.teacher.name} · {date(item.createdAt)}</small><p className="campus-prose">{item.feedback}</p></article>)}{teacher && task.data?.task.teacher.id === me.user!.id && <form className="campus-form" onSubmit={event => { event.preventDefault(); review.mutate(); }}><fieldset disabled={review.isPending}><label className="campus-field">批阅结果<select aria-label="批阅结果" value={verdict} onChange={event => setVerdict(event.target.value)}><option value="changes_requested">需要修改</option><option value="accepted">通过验收</option></select></label><label className="campus-field">反馈内容<textarea rows={4} value={feedback} onChange={event => setFeedback(event.target.value)} required maxLength={5000} /></label><button className="button primary" disabled={!feedback.trim()}>{review.isPending ? '正在保存…' : '保存反馈'}</button></fieldset><CampusError error={review.error} />{review.isSuccess && <p role="status">反馈已保存。</p>}</form>}</section>
  </>}</Status></>;
}
