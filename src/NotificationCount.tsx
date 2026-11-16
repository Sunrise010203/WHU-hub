import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { MeResponse, NotificationUnreadCount } from '../shared/contracts';
import { API, ApiFailure, request } from './api';

export default function NotificationCount({ me }: { me: MeResponse }) {
  const [state, setState] = useState<{ loading: boolean; data?: NotificationUnreadCount; checkedAt?: string; error?: unknown }>({ loading: false });
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  async function check() {
    if (pending.current) return;
    const controller = new AbortController(); pending.current = controller;
    // Discard the previous number before starting. A failed read is never zero
    // and never leaves an old count presented as the current observation.
    setState({ loading: true });
    try {
      const value = await request<NotificationUnreadCount>(`${API}/notifications/unread-count`, controller.signal, { cache: 'no-store' });
      if (!value || !Number.isSafeInteger(value.unreadCount) || value.unreadCount < 0 || value.unreadCount > 100 || value.coverage?.scope !== 'visible-issue-pr' || value.coverage.complete !== true || value.nonAtomic !== true) throw Error('未读统计返回不完整，未显示无法核验的数字。');
      if (!controller.signal.aborted) setState({ loading: false, data: value, checkedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }) });
    } catch (error) {
      if (!controller.signal.aborted) setState({ loading: false, error });
    } finally { if (pending.current === controller) pending.current = null; }
  }
  const failure = state.error instanceof ApiFailure ? state.error : undefined;
  const reauth = failure?.status === 401 || failure?.code === 'NOTIFICATION_REAUTH_REQUIRED';
  const message = failure?.code === 'NOTIFICATION_COUNT_DISABLED' ? '当前环境尚未开放未读统计。'
    : failure?.status === 413 ? '通知超出本次核对范围，无法提供完整未读数。'
    : failure?.status === 409 ? '通知或访问权限发生变化，请重新核对。'
    : reauth ? '登录或授权已变化，请重新登录后核对。'
    : failure?.status === 403 || failure?.status === 404 ? '当前没有足够权限核对未读数。'
    : state.error instanceof Error ? state.error.message : '暂时无法核对未读数。';
  return <section className="notification-count" aria-label="未读统计">
    <div className="notification-count-summary"><h2>当前可见的未读讨论</h2><p>{me.mode === 'demo' ? '示例环境不提供真实未读数。' : '仅统计你有权查看的问题与修改审核线程，不是全部通知类型。'}</p></div>
    {me.mode === 'gitea' && <div className="notification-count-result">
      <div role={state.loading || state.data ? 'status' : undefined} aria-live="polite">{state.loading ? <span>正在核对，暂不显示数字…</span> : state.data ? <span className="notification-count-value"><strong>{state.data.unreadCount}</strong> 条未读<small>核对于 {state.checkedAt} · 非实时</small></span> : !state.error ? <span>尚未核对</span> : null}</div>
      <button type="button" className="button secondary small" disabled={state.loading} onClick={check}><RefreshCw size={14} className={state.loading ? 'spin' : ''} />{state.data || state.error ? '重新核对未读数' : '核对未读数'}</button>
    </div>}
    {!!state.error && <p className="notification-count-error" role="alert">{message} {reauth && <a href="/auth/login" className="text-link">重新登录并授权</a>}</p>}
  </section>;
}
