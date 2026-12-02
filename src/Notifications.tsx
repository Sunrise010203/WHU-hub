import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bell, GitPullRequest, Inbox, MessageSquare, RefreshCw } from 'lucide-react';
import type { MeResponse, NotificationWindow, PageResult, PortalNotification } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { useDisplayMode } from './DisplayMode';
import './notifications.css';
import { ConfirmedAction, useWriteCapabilities } from './ManagementWrites';
import NotificationCount from './NotificationCount';

type NotificationPage = PageResult<PortalNotification> & { coverage?: NotificationWindow['coverage'] };
type Snapshot = { key: string; loading: boolean; data?: NotificationPage; error?: unknown };
function validate(value: NotificationPage, page: number, view: string, window = true) {
  if (!value || value.page !== page || typeof value.hasMore !== 'boolean' || !Array.isArray(value.items) || value.items.length > 20 || new Set(value.items.map(item => item.id)).size !== value.items.length || value.items.some(item => !Number.isSafeInteger(item.id) || item.id <= 0 || !Number.isSafeInteger(item.repoId) || item.repoId <= 0 || !Number.isSafeInteger(item.number) || item.number <= 0 || !['issue', 'pull'].includes(item.kind) || !['open', 'closed', 'merged'].includes(item.state) || typeof item.title !== 'string' || !item.title || typeof item.unread !== 'boolean' || view === 'unread' && !item.unread || !Number.isFinite(Date.parse(item.updatedAt)))) throw Error('通知返回不完整，未显示无法核验的内容。');
  if (window && (!value.coverage || value.coverage.scope !== 'native-page' || typeof value.coverage.complete !== 'boolean' || Object.keys(value.coverage).some(k => !['scope', 'complete'].includes(k)) || value.coverage.complete && value.hasMore !== (value.items.length === 20) || !value.coverage.complete && value.items.length === 20)) throw Error('通知返回不完整，未显示无法核验的内容。');
  return value;
}
export default function Notifications({ me }: { me: MeResponse }) {
  const capabilities = useWriteCapabilities(me);
  const { mode } = useDisplayMode(), [params, setParams] = useSearchParams(), view = params.get('view') === 'all' ? 'all' : 'unread';
  const rawPage = params.get('page') || '1', page = /^[1-9]\d*$/.test(rawPage) && Number(rawPage) <= 10000 ? Number(rawPage) : 1;
  const [revision, setRevision] = useState(0), key = `${me.user!.id}:${me.user!.login}:${me.mode}:${me.csrfToken}:${view}:${page}:${revision}`, [snapshot, setSnapshot] = useState<Snapshot>({ key: '', loading: true });
  // Private titles live only in this mounted page. No Query/localStorage cache or polling.
  useEffect(() => {
    if (me.mode !== 'gitea') return;
    const abort = new AbortController(); setSnapshot({ key, loading: true });
    request<NotificationWindow>(`${API}/notifications?${new URLSearchParams({ view, page: String(page), coverage: 'window' })}`, abort.signal, { cache: 'no-store' }).then(value => { if (!abort.signal.aborted) setSnapshot({ key, loading: false, data: validate(value, page, view) }); }).catch(error => { if (!abort.signal.aborted) setSnapshot({ key, loading: false, error }); });
    return () => abort.abort();
  }, [key]);
  const current = snapshot.key === key ? snapshot : { key, loading: true }, data = current.data, error = current.error;
  const refresh = () => { setSnapshot({ key: '', loading: true }); setRevision(value => value + 1); };
  const select = (next: string) => setParams({ view: next });
  const disabled = error instanceof ApiFailure && ['NOTIFICATIONS_DISABLED', 'UNSUPPORTED_NOTIFICATIONS'].includes(error.code || '');
  const reauth = error instanceof ApiFailure && (error.code === 'NOTIFICATION_REAUTH_REQUIRED' || error.status === 401);
  const incomplete = data?.coverage?.complete === false;
  return <section className="notification-inbox" aria-label="通知收件箱"><div className="workbench-heading"><h1><Bell size={22} />通知收件箱</h1>{me.mode === 'gitea' && <button type="button" className="button secondary" disabled={current.loading} onClick={refresh}><RefreshCw size={14} className={current.loading ? 'spin' : ''} />刷新通知</button>}</div>
    <p className="notification-scope">这里显示你的问题与修改审核通知。{mode === 'professional' && 'Issue / PR · '}打开通知不会将其标为已读；启用写入后可以单独确认标为已读。</p>
    {me.collaborationFeatures?.notificationCount !== false && <NotificationCount key={`${me.user!.id}:${me.user!.login}:${me.mode}:${me.csrfToken}:${revision}`} me={me} />}
    {me.mode === 'demo' ? <div className="notification-state"><Inbox size={28} /><h2>示例环境暂不模拟通知</h2><p>真实通知来自你在代码服务中的项目关注、问题订阅和协作活动。</p><Link className="text-link" to="/projects">查看我的项目</Link></div> : <>
      <div className="notification-toolbar"><div className="notification-filters" role="group" aria-label="通知筛选"><button type="button" aria-pressed={view === 'unread'} onClick={() => select('unread')}>未读</button><button type="button" aria-pressed={view === 'all'} onClick={() => select('all')}>全部</button></div>{data && <span className="notification-page-count">{incomplete ? '本页可展示' : '本页'} {data.items.length} 条</span>}</div>
      {incomplete && <p className="notification-scope" role="status">本页内容不完整，部分通知无法展示。这里不代表全部通知或未读总数，可刷新后重新核对。</p>}
      {current.loading ? <p className="notification-state" role="status">正在读取通知…</p> : error ? <div className="notification-state" role={disabled ? undefined : 'alert'}><Inbox size={27} /><h2>{disabled ? '当前环境尚未开放通知' : reauth ? '需要重新登录授权' : '暂时无法读取通知'}</h2><p>{error instanceof Error ? error.message : '请稍后重新读取。'}</p>{reauth ? <a className="button primary" href="/auth/login">重新登录并授权通知读取</a> : <button type="button" className="button secondary" onClick={refresh}>重新读取通知</button>}{reauth && <p className="subscription-hint">授权范围由当前环境的读取/写入配置决定；请核对登录授权页。</p>}</div> : data?.items.length ? <ul className="notification-list">{data.items.map(item => <li key={item.id} className={item.unread ? 'notification-row unread' : 'notification-row'}><span className="notification-kind" aria-hidden="true">{item.kind === 'issue' ? <MessageSquare size={19} /> : <GitPullRequest size={19} />}</span><div className="notification-content"><Link className="notification-title" to={`/repo/${item.repoId}/${item.kind === 'issue' ? 'issues' : 'pulls'}/${item.number}`}>{item.title}</Link><div className="notification-meta"><Link to={`/repo/${item.repoId}`}>项目 #{item.repoId}</Link><span>{item.kind === 'issue' ? mode === 'professional' ? 'Issue' : '问题' : mode === 'professional' ? 'PR' : '修改审核'} #{item.number}</span><time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString('zh-CN')}</time></div></div><div className="notification-status"><span className={`notification-state-label ${item.state}`}>{item.state === 'merged' ? '已合并' : item.state === 'closed' ? '已关闭' : '进行中'}</span><span className="notification-read-status">{item.unread ? '未读' : '已读'}</span>{item.unread && capabilities.data?.notificationRead && <NotificationRead me={me} item={item} refresh={refresh} />}</div></li>)}</ul> : <div className="notification-state"><Inbox size={28} /><h2>{incomplete ? '本页没有可展示的通知' : page > 1 ? '这一页没有通知' : view === 'unread' ? '本页没有未读通知' : '本页没有通知'}</h2>{view === 'unread' && <button type="button" className="text-link" onClick={() => select('all')}>查看全部通知</button>}</div>}
      {!current.loading && !error && data && <div className="pagination"><button type="button" className="button secondary" disabled={page <= 1} onClick={() => setParams({ view, page: String(page - 1) })}>上一页通知</button><span>第 {page} 页</span><button type="button" className="button secondary" disabled={!data.hasMore || page >= 10000} onClick={() => setParams({ view, page: String(page + 1) })}>下一页通知</button></div>}
      <p className="notification-footnote">每页最多 20 条。活动更新可能改变前后页内容；列表不提供通知总数。</p>
    </>}
  </section>;
}

function NotificationRead({ me, item, refresh }: { me: MeResponse; item: PortalNotification; refresh: () => void }) {
  return <details className="notification-read-action"><summary>标为已读</summary><ConfirmedAction me={me} repoId={item.repoId} scope={`notification-read-${item.id}`} path={`/notifications/${item.id}/read`} input={{ expected: item }} label="标记此通知为已读" description="仅修改这一条本人通知。原生没有时间戳锁，并发到达的同线程活动可能一并标为已读；不代表逐事件阅读回执。" validate={v => v?.id === item.id && v.repoId === item.repoId && v.kind === item.kind && v.number === item.number && v.unread === false} read={async () => { const result = validate(await request<PageResult<PortalNotification>>(`${API}/notifications?view=all&page=1`, undefined, { cache: 'no-store' }), 1, 'all', false); const found = result.items.find(n => n.id === item.id); return found ? `通知 #${found.id} 当前为${found.unread ? '未读' : '已读'}。` : '当前全部通知的第一页未找到该编号，不能据此判断写入结果；请在全部通知中核对，不要重发。'; }} after={refresh} /></details>;
}

