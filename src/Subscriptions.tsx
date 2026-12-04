import { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, ChevronDown, Eye, RefreshCw } from 'lucide-react';
import type { IssueSubscription, MeResponse, Repository, RepositorySubscription } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { useDisplayMode } from './DisplayMode';
import './notifications.css';

type Pending = { target: boolean | null; time: number };
const inactive = (error: unknown) => error instanceof ApiFailure && ['SUBSCRIPTIONS_DISABLED', 'UNSUPPORTED_SUBSCRIPTIONS'].includes(error.code || '');
function verified(value: unknown, issue: boolean): boolean {
  if (!value || typeof value !== 'object') throw Error('订阅服务未返回可确认的状态，请重新读取。');
  if (issue && typeof (value as IssueSubscription).subscribed === 'boolean') return (value as IssueSubscription).subscribed;
  if (!issue && ['none', 'watching'].includes((value as RepositorySubscription).state)) return (value as RepositorySubscription).state === 'watching';
  throw Error('订阅服务未返回可确认的状态，请重新读取。');
}
// No preference cache or optimistic state: every mounted scope reads current authorization.
function useSubscription(me: MeResponse, repo: Repository, number?: number) {
  const issue = number !== undefined, path = `/repos/${repo.id}${issue ? `/issues/${number}` : ''}/subscription`, key = `luojia:pending-subscription:${me.user!.id}:${path}`;
  const mounted = useRef(false), phase = useRef<'idle' | 'read' | 'write'>('idle'), generation = useRef(0), controller = useRef<AbortController | null>(null);
  const [value, setValue] = useState<boolean | null>(null), [reading, setReading] = useState(me.mode === 'gitea'), [busy, setBusy] = useState(false), [readError, setReadError] = useState<unknown>(null), [writeError, setWriteError] = useState(''), [notice, setNotice] = useState(''), [reviewed, setReviewed] = useState(false);
  const [pending, setPending] = useState<Pending | null>(() => { try { const stored = sessionStorage.getItem(key); if (!stored) return null; const data = JSON.parse(stored); return { target: typeof data.target === 'boolean' ? data.target : null, time: Number(data.time) || 0 }; } catch { return { target: null, time: 0 }; } });
  async function read(explicit = false) {
    if (me.mode !== 'gitea' || phase.current === 'write') return;
    controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    const version = ++generation.current; phase.current = 'read'; setReading(true); setValue(null); setReadError(null); setReviewed(false);
    try {
      const current = verified(await request(API + path, abort.signal, { cache: 'no-store' }), issue);
      if (mounted.current && version === generation.current) { setValue(current); if (explicit && pending) setReviewed(true); }
    } catch (failure) { if (mounted.current && !abort.signal.aborted && version === generation.current) setReadError(failure); }
    finally { if (version === generation.current) { phase.current = 'idle'; if (mounted.current) setReading(false); } }
  }
  useEffect(() => { mounted.current = true; void read(); return () => { mounted.current = false; generation.current++; controller.current?.abort(); }; }, []);
  async function toggle() {
    if (phase.current !== 'idle' || !mounted.current || me.mode !== 'gitea' || value === null || readError || pending) return;
    phase.current = 'write'; setBusy(true); setWriteError(''); setNotice(''); setReviewed(false);
    const target = !value; let sent = false;
    try {
      const marker = { target, time: Date.now() }; sessionStorage.setItem(key, JSON.stringify(marker)); setPending(marker);
      sent = true;
      const result = verified(await request(API + path, undefined, { method: target ? 'PUT' : 'DELETE', headers: { 'X-CSRF-Token': me.csrfToken, ...(!issue && target ? { 'Content-Type': 'application/json' } : {}) }, ...(!issue && target ? { body: JSON.stringify({ state: 'watching' }) } : {}) }), issue);
      if (result !== target) throw Error('返回状态与本次操作不一致。');
      sessionStorage.removeItem(key);
      if (mounted.current) { setPending(null); setValue(result); setNotice(issue ? result ? '已订阅此问题。' : '已取消此问题的订阅。' : result ? '已关注此项目。' : '已取消项目关注；提及和单独订阅仍可能产生通知。'); }
    } catch (failure) {
      const uncertain = sent && (!(failure instanceof ApiFailure) || /UNKNOWN|UNCERTAIN/.test(failure.code || '') || failure.status >= 500 && !inactive(failure));
      if (!uncertain) { try { sessionStorage.removeItem(key); if (mounted.current) setPending(null); } catch {} }
      if (mounted.current) { setValue(null); setReadError(failure); setWriteError(!sent ? '浏览器未能保存核对标记，订阅操作未发出。' : uncertain ? '操作结果待核对，可能已经生效。请重新读取，不要重复提交。' : failure instanceof Error ? failure.message : '订阅操作未完成。'); }
    } finally { phase.current = 'idle'; if (mounted.current) setBusy(false); }
  }
  function acknowledge() {
    if (!reviewed || value === null || reading || phase.current !== 'idle') return;
    try { sessionStorage.removeItem(key); setPending(null); setReviewed(false); setWriteError(''); setNotice('已完成状态核对；后续操作需要重新点击，不会重发上次请求。'); } catch { setWriteError('浏览器未能保存核对结果，请保留当前状态。'); }
  }
  return { value, reading, busy, readError, writeError, notice, pending, reviewed, read, toggle, acknowledge };
}
type Subscription = ReturnType<typeof useSubscription>;
function SubscriptionState({ state, me, repo, issue }: { state: Subscription; me: MeResponse; repo: Repository; issue: boolean }) {
  const action = useRef<HTMLButtonElement>(null), actions = useRef<HTMLDivElement>(null), restoreFocus = useRef(false);
  useEffect(() => {
    if (state.busy || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement !== document.body) return;
    const target = action.current || actions.current?.closest('details')?.querySelector<HTMLElement>('summary') || actions.current?.closest<HTMLElement>('.issue-subscription');
    target?.focus();
  }, [state.busy]);
  if (me.mode === 'demo') return <p className="subscription-hint">示例环境不模拟真实{issue ? '问题订阅' : '项目关注'}。</p>;
  const failed = state.readError, disabled = inactive(failed);
  return <>
    {state.reading ? <p role="status" className="subscription-hint">正在读取当前{issue ? '订阅' : '关注'}状态…</p> : state.value !== null && <p className="subscription-current">当前状态：{state.value ? issue ? '已订阅' : '已关注' : issue ? '未订阅' : '未关注'}</p>}
    {!state.reading && failed && !state.writeError && <p className={disabled ? 'subscription-hint' : 'inline-error'} role={disabled ? undefined : 'alert'}>{failed instanceof Error ? failed.message : '无法读取当前状态。'}</p>}
    {state.writeError && <p role="alert" className="inline-error">{state.writeError}</p>}
    {state.pending && !state.busy && <div className="subscription-recovery"><strong>上次操作结果待核对</strong><p>请先重新读取当前状态。核对完成后才可再次修改。</p>{state.reviewed && <button type="button" className="button secondary" onClick={state.acknowledge}>已核对当前状态，结束核对</button>}</div>}
    <div className="subscription-actions" ref={actions}>
      {state.value !== null && (!state.pending || state.busy) && <button ref={action} type="button" className="button secondary" aria-pressed={state.value} disabled={state.busy || state.reading} onClick={event => { restoreFocus.current = document.activeElement === event.currentTarget; void state.toggle(); }}>{state.value ? <BellOff size={14} /> : <Bell size={14} />}{state.busy ? '正在保存…' : issue ? state.value ? '取消问题订阅' : '订阅此问题' : state.value ? '取消项目关注' : '关注此项目'}</button>}
      <button type="button" className="text-link" disabled={state.busy || state.reading} onClick={() => void state.read(true)}><RefreshCw size={13} />重新读取{issue ? '订阅' : '关注'}状态</button>
      {failed instanceof ApiFailure && failed.code === 'UNSUPPORTED_SUBSCRIPTION_STATE' && repo.htmlUrl && <a className="text-link" href={repo.htmlUrl} target="_blank" rel="noopener noreferrer">在 Gitea 中管理高级关注设置</a>}
    </div>
    {state.notice && <p role="status" className="subscription-hint">{state.notice}</p>}
  </>;
}
export function RepositoryWatch(props: { me: MeResponse; repo: Repository }) {
  return props.me.collaborationFeatures?.subscriptions === false ? null : <EnabledRepositoryWatch {...props} />;
}
function EnabledRepositoryWatch({ me, repo }: { me: MeResponse; repo: Repository }) {
  const state = useSubscription(me, repo), { mode } = useDisplayMode(), menu = useRef<HTMLDetailsElement>(null);
  const position = () => { const current = menu.current, panel = current?.querySelector<HTMLElement>('section'); if (!current?.open || !panel) return; const rect = current.getBoundingClientRect(), width = Math.min(320, innerWidth - 32), ideal = innerWidth <= 740 ? rect.left : rect.right - width; panel.style.left = `${Math.max(16, Math.min(ideal, innerWidth - width - 16)) - rect.left}px`; panel.style.right = 'auto'; };
  useEffect(() => { window.addEventListener('resize', position); return () => window.removeEventListener('resize', position); }, []);
  useEffect(() => { const outside = (event: PointerEvent) => { if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false; }; const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && menu.current?.open) { event.preventDefault(); menu.current.open = false; menu.current.querySelector('summary')?.focus(); } }; document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape); return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); }; }, []);
  const status = state.pending ? '待核对' : state.value === null ? '关注项目' : state.value ? '已关注' : '关注项目';
  return <details ref={menu} className="repository-watch" onToggle={position} onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}><summary aria-label="项目关注设置"><Eye size={15} /><span>{mode === 'professional' ? `Watch · ${status}` : status}</span><ChevronDown size={13} /></summary><section aria-label="项目关注偏好"><h3>项目关注{mode === 'professional' ? ' · Watch' : ''}</h3><p className="subscription-hint">关注后可接收项目活动。取消关注后，单独订阅和提及仍可能产生通知。</p><SubscriptionState state={state} me={me} repo={repo} issue={false} /></section></details>;
}
export function IssueSubscriptionControl(props: { me: MeResponse; repo: Repository; number: number }) {
  return props.me.collaborationFeatures?.subscriptions === false ? null : <EnabledIssueSubscriptionControl {...props} />;
}
function EnabledIssueSubscriptionControl({ me, repo, number }: { me: MeResponse; repo: Repository; number: number }) {
  const state = useSubscription(me, repo, number);
  return <section className="issue-subscription" aria-label="问题订阅" tabIndex={-1}><div className="issue-subscription-heading"><Bell size={17} /><strong>问题订阅</strong></div><p className="subscription-hint">接收此问题的后续动态；项目关注和提及也可能产生通知。</p><SubscriptionState state={state} me={me} repo={repo} issue /></section>;
}
