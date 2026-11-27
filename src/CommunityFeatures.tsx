import { useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import type { MeResponse } from '../shared/contracts';
import type { ProjectModerationReport, ProjectReport, ProjectReportEvent, ProjectReportReason, ProjectReportStatus } from '../shared/project-reports';
import type { PublicContributions } from '../shared/public-contributions';
import { API, ApiFailure, post, request } from './api';

const labels: Record<ProjectReportStatus, string> = { pending: '待受理', reviewing: '处理中', resolved: '已处理', dismissed: '未采纳' };
const reasons: Record<ProjectReportReason, string> = { spam: '垃圾内容', abuse: '侵害或不当内容', other: '其他' };
const formatter = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
const detailTime = (value: string) => Number.isFinite(Date.parse(value)) ? formatter.format(new Date(value)) : '时间未知';
const utf8 = (value: string) => new TextEncoder().encode(value).length;
type Page<T> = { items: T[]; page: number; pageSize: number; total: number };
type Detail = { report: ProjectModerationReport; events: ProjectReportEvent[] };
type MeProps = { me: MeResponse };
type ReportProps = MeProps & { repoId: number };

function Failure({ error }: { error: unknown }) {
  return <p role="alert" className="inline-error">{error instanceof Error ? error.message : '暂时无法获取记录。'}</p>;
}
function PageControls({ page, total, pageSize, change }: { page: number; total: number; pageSize: number; change: (page: number) => void }) {
  const last = Math.min(50, Math.max(1, Math.ceil(total / pageSize)));
  if (last <= 1 && page === 1) return null;
  return <div className="pagination">
    <button className="button secondary" disabled={page <= 1} onClick={() => change(page - 1)}>上一页</button>
    <span>第 {page} / {last} 页</span>
    <button className="button secondary" disabled={page >= last} onClick={() => change(page + 1)}>下一页</button>
  </div>;
}

export function ReportProject({ me, repoId }: ReportProps) {
  const [reason, setReason] = useState<ProjectReportReason>('spam');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const key = `luojia:report-pending:${me.user!.id}:${repoId}`;
  const [unknown, setUnknown] = useState(() => {
    try { return !!sessionStorage.getItem(key); } catch { return false; }
  });
  const [verified, setVerified] = useState(false);
  const lock = useRef(false);
  const own = `/repo/${repoId}/reports`;
  if (!me.collaborationFeatures?.projectReports) return <p>当前环境未开放项目举报。</p>;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current || unknown || saved || !detail.trim() || utf8(detail) > 2048) return;
    setError(''); lock.current = true; setBusy(true);
    try {
      sessionStorage.setItem(key, 'pending');
      try {
        await post<{ report: ProjectReport }>(`${API}/repos/${repoId}/reports`, me.csrfToken, { reason, detail: detail.trim() });
        setSaved(true); setDetail('');
        sessionStorage.removeItem(key);
      } catch (failure) {
        if (failure instanceof ApiFailure && (failure.status < 500 || failure.code === 'PROJECT_REPORTS_DISABLED')) {
          sessionStorage.removeItem(key);
          setError(failure.code === 'PROJECT_REPORT_EXISTS' ? '你已有一条正在处理的举报。请查看我的举报。' : failure.message);
          return;
        }
        setUnknown(true);
      }
    } catch { setError('浏览器无法保存核对标记，请在允许会话存储的窗口重试。'); }
    finally { lock.current = false; setBusy(false); }
  };
  return <section className="ac-community">
    <h2>举报此项目</h2>
    <p className="ac-muted">举报整个项目。平台受理人可以看到你的账号和说明。</p>
    <Link className="button secondary" to={own}>我的举报</Link>
    {unknown ? <>
      <p role="alert">提交结果待核对。请先在「我的举报」查看原记录。</p>
      <label className="ac-check"><input type="checkbox" checked={verified} onChange={event => setVerified(event.target.checked)} />我已查看并确认该举报记录存在</label>
      <button className="button secondary" disabled={!verified} onClick={() => {
        sessionStorage.removeItem(key);
        setUnknown(false); setSaved(true);
      }}>结束核对</button>
    </> : saved ?
      <p role="status">举报已提交，等待受理。</p> :
      <form className="ac-community-form" onSubmit={submit}>
        <label>举报原因<select value={reason} disabled={busy} onChange={event => setReason(event.target.value as ProjectReportReason)}>
          {Object.entries(reasons).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>情况说明<textarea required rows={4} disabled={busy} value={detail} onChange={event => setDetail(event.target.value)} /></label>
        <span className="ac-muted">{utf8(detail)} / 2048 字节</span>
        <button className="button primary ac-primary" disabled={busy || !detail.trim() || utf8(detail) > 2048}>提交举报</button>
      </form>}
    {error && <p className="inline-error" role="alert">{error}</p>}
  </section>;
}

export function OwnReports({ me, repoId }: ReportProps) {
  const [page, setPage] = useState(1);
  const result = useQuery({
    queryKey: ['own-project-reports', me.user!.id, repoId, page], gcTime: 0, refetchOnMount: 'always',
    enabled: !!me.collaborationFeatures?.projectReports,
    queryFn: ({ signal }) => request<Page<ProjectReport>>(`${API}/repos/${repoId}/reports?page=${page}`, signal),
  });
  if (!me.collaborationFeatures?.projectReports) return <p>当前环境未开放项目举报。</p>;
  return <section className="ac-community">
    <h2>我的举报</h2>
    <Link className="button secondary" to={`/repo/${repoId}/report`}>举报此项目</Link>
    {result.isPending || result.isFetching ? <p role="status">正在读取举报…</p> : result.isError ? <Failure error={result.error} /> : <>
      {result.data.items.length === 0 ? <p>本页暂无举报记录。</p> : <ul className="ac-report-list">{result.data.items.map(report => <li key={report.id}>
        <strong>{reasons[report.reason]} · {labels[report.status]}</strong>
        <p>{report.detail}</p><small>{detailTime(report.updatedAt)}</small>
      </li>)}</ul>}
      <PageControls {...result.data} change={setPage} />
    </>}
  </section>;
}

const moderationPath = '/moderation/project-reports';
const moderationApi = API + moderationPath;
export function ProjectModeration({ me }: MeProps) {
  const { '*': reportId } = useParams();
  const [page, changePage] = useState(1);
  const [filter, setFilter] = useState<ProjectReportStatus | ''>('');
  const enabled = !!me.collaborationFeatures?.moderateProjectReports;
  const result = useQuery({
    queryKey: ['project-moderation', me.user!.id, page, filter], enabled: enabled && !reportId, gcTime: 0, refetchOnMount: 'always',
    queryFn: ({ signal }) => request<Page<ProjectModerationReport>>(`${moderationApi}?${new URLSearchParams({ page: String(page), ...(filter ? { status: filter } : {}) })}`, signal),
  });
  if (!enabled) return <p role="alert">当前账号无法进入项目举报受理。</p>;
  if (reportId) return <ModerationDetail key={reportId} me={me} reportId={reportId} />;
  return <section className="ac-community">
    <h1>项目举报受理</h1>
    <label>处理状态<select value={filter} onChange={event => { setFilter(event.target.value as ProjectReportStatus | ''); changePage(1); }}>
      <option value="">全部</option>{Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    {result.isPending || result.isFetching ? <p role="status">正在读取受理队列…</p> : result.isError ? <Failure error={result.error} /> : <>
      {result.data.items.length === 0 ? <p>本页暂无举报记录。</p> : <ul className="ac-report-list">
        {result.data.items.map(report => <li key={report.id}>
          <Link to={`${moderationPath}/${report.id}`}><strong>{report.projectAtSubmission.owner}/{report.projectAtSubmission.name}</strong></Link>
          <p>{labels[report.status]} · {reasons[report.reason]} · {detailTime(report.createdAt)}</p>
        </li>)}
      </ul>}
      <PageControls {...result.data} change={changePage} />
    </>}
  </section>;
}
function ModerationDetail({ me, reportId }: MeProps & { reportId: string }) {
  const url = `${moderationApi}/${encodeURIComponent(reportId)}`;
  const data = useQuery({
    queryKey: ['project-moderation-detail', me.user!.id, reportId], gcTime: 0, refetchOnMount: 'always',
    queryFn: ({ signal }) => request<Detail>(url, signal),
  });
  const report = data.isSuccess ? data.data.report : undefined;
  const [status, setStatus] = useState<ProjectReportStatus | ''>('');
  const [note, setNote] = useState('');
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const lock = useRef(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (lock.current || !report || !status || !note.trim() || utf8(note) > 2048 || version !== report.version) return;
    setFeedback(''); lock.current = true; setBusy(true);
    try {
      await post<unknown>(`${url}/state`, me.csrfToken, { status, note: note.trim(), version });
      setNote(''); setStatus(''); setFeedback('处理状态已更新。');
    } catch (failure) {
      setStatus('');
      setFeedback(failure instanceof ApiFailure && failure.status === 409 ? '记录已由其他人更新，请核对最新状态。' :
        !(failure instanceof ApiFailure) || failure.status >= 500 ? '结果待核对。请查看最新状态和处理记录。' : failure.message);
    } finally {
      await data.refetch();
      setBusy(false); lock.current = false;
    }
  }
  const allowed: ProjectReportStatus[] = report?.status === 'pending' ? ['reviewing', 'resolved', 'dismissed'] :
    report?.status === 'reviewing' ? ['pending', 'resolved', 'dismissed'] : ['reviewing'];
  return <section className="ac-community">
    <Link className="back-link" to={moderationPath}>返回受理队列</Link>
    <h1>举报详情</h1>
    {data.isFetching || data.isPending ? <p role="status">正在核对处理记录…</p> : data.isError ? <Failure error={data.error} /> : report && <>
      <h2>{report.projectAtSubmission.owner}/{report.projectAtSubmission.name}</h2>
      <p>{labels[report.status]} · {reasons[report.reason]} · 举报人编号 {report.reporterId}</p>
      <p className="ac-report-text">{report.detail}</p>
      <form className="ac-community-form" onSubmit={save}>
        <label>变更处理状态<select disabled={busy} value={version === report.version ? status : ''} onChange={event => {
          setVersion(report.version); setStatus(event.target.value as ProjectReportStatus | '');
        }}>
          <option value="">请选择</option>{allowed.map(id => <option key={id} value={id}>{labels[id]}</option>)}
        </select></label>
        <label>内部备注<textarea rows={3} required disabled={busy} value={note} onChange={event => setNote(event.target.value)} /></label>
        <button className="button primary ac-primary" disabled={busy || !status || version !== report.version || !note.trim() || utf8(note) > 2048}>保存处理结果</button>
      </form>
      <h2>处理记录</h2>
      <ol className="ac-report-list">{data.data.events.map(event => <li key={event.version}>
        <strong>{labels[event.status]}</strong>
        <p>{event.note}</p><small>{detailTime(event.createdAt)} · 账号编号 {event.actorId}</small>
      </li>)}</ol>
    </>}
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}

const activityLabel = (count: number | null) => count === null ? '未追踪' : `${count} 次`;
const level = (count: number | null) => count === null ? 'untracked' : count === 0 ? 'zero' : count < 3 ? 'some' : count < 6 ? 'more' : 'most';
const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const dateIndex = (value: string) => Date.parse(value + 'T00:00:00Z');
function validActivity(result: PublicContributions) {
  return result?.scope === 'confirmed-portal-issue-pr-creations' && result.timezone === 'Asia/Shanghai' &&
    result.days?.length === 30 && result.days[0].date === result.from && result.days[29].date === result.through &&
    result.days.every(({ date, count }, i) => isoDay.test(date) && dateIndex(date) === dateIndex(result.from) + i * 86400000 &&
      (count === null || Number.isSafeInteger(count) && count >= 0));
}
export function PublicActivityProfile({ me }: MeProps) {
  const { login = '' } = useParams();
  const [selection, setSelection] = useState<{ login: string; date: string }>();
  const [list, setList] = useState(false);
  const enabled = !!me.collaborationFeatures?.publicContributions && /^[\w.-]{1,100}$/.test(login);
  const data = useQuery({
    queryKey: ['public-activity', me.user!.id, login], enabled, gcTime: 0, refetchOnMount: 'always',
    queryFn: ({ signal }) => request<PublicContributions>(`${API}/social/users/${encodeURIComponent(login)}/contributions`, signal),
  });
  const graph = enabled && data.isSuccess && !data.isFetching && validActivity(data.data) ? data.data : null;
  const day = graph?.days.find(row => selection?.login === login && row.date === selection.date) ?? graph?.days.at(-1);
  const padding = graph ? (new Date(dateIndex(graph.from)).getUTCDay() + 6) % 7 : 0;
  return <section className="ac-community ac-activity">
    <h1>{login === me.user?.login ? me.user.name : login}</h1>
    <h2>近 30 天公开活动</h2>
    <p className="ac-muted">只统计门户确认公开的问题和修改申请。日期按北京时间计算，今天的统计仍在更新。</p>
    {!enabled ? <p>当前环境未开放公开活动。</p> : data.isFetching || data.isPending ? <p role="status">正在核对公开活动…</p> : !graph ?
      <div role="status"><p>{data.error instanceof ApiFailure && data.error.status === 404 ? '该账号的公开活动无法查看。' : '公开活动暂不可用。'}</p>
      <button className="button secondary" onClick={() => void data.refetch()}>重新读取</button></div> : <>
        <p className="ac-activity-period">{graph.from} 至 {graph.through}</p>
        <button className="button secondary" aria-pressed={list} onClick={() => setList(!list)}>{list ? '看日历' : '看日期列表'}</button>
        {list ? <ul className="ac-activity-list">{graph.days.map(row => <li key={row.date}><time dateTime={row.date}>{row.date}</time><span>{activityLabel(row.count)}</span></li>)}</ul> :
          <div className="ac-calendar" aria-label="按周排列的公开活动日历"><div className="ac-weekdays" aria-hidden="true">{['一', '二', '三', '四', '五', '六', '日'].map(n => <span key={n}>{n}</span>)}</div>
            <div className="ac-calendar-days">
              {Array.from({ length: padding }, (_, i) => <span key={`empty-${i}`} />)}
              {graph.days.map(row => <button key={row.date} type="button" data-level={level(row.count)}
                aria-label={`${row.date} ${activityLabel(row.count)}`} aria-pressed={row.date === day?.date}
                onClick={() => setSelection({ login, date: row.date })}>{Number(row.date.slice(-2))}</button>)}
            </div>
          </div>}
        {!list && <>
          <p className="ac-calendar-legend"><span><i className="untracked" />未追踪</span><span><i />0 次</span>
            <span><i className="some" />1–2 次</span><span><i className="more" />3–5 次</span><span><i className="most" />6 次及以上</span></p>
          {day && <p className="ac-activity-day" role="status"><time dateTime={day.date}>{day.date}</time> · {activityLabel(day.count)}</p>}
        </>}
      </>}
  </section>;
}
