import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AccountSession, AccountSessionState } from '../shared/account';
import type { MeResponse, PageResult } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { accountRoot, findAccountItem, useAccountRead, validAccountPage } from './account-reads';
import { AccountPagination, AccountReadFeedback } from './AccountReadFeedback';
import { clearUploadDrafts } from './upload-draft';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';

type Revocation = { revoked: number; currentRevoked: boolean };
const sessionPath = '/sessions';
const sessionId = (id: string) => typeof id === 'string' && /^[A-Za-z0-9_-]{32}$/.test(id);
const validSession = (item: AccountSession) => !!item && sessionId(item.id) && typeof item.current === 'boolean' &&
  [item.createdAt, item.expiresAt].every(value => typeof value === 'string' && Number.isFinite(Date.parse(value)));
const displayTime = (iso: string) => new Date(iso).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

async function observeSession(id: string) {
  try {
    const value = await request<AccountSessionState>(`${API + accountRoot + sessionPath}/${id}`, undefined, { cache: 'no-store' });
    if (validSession(value) && value.id === id && ['revoked', 'active', 'expired'].includes(value.status)) {
      return { revoked: '目标门户会话已经结束。', active: '目标门户会话仍有效。', expired: '目标门户会话已到期。' }[value.status];
    }
    throw Error('无法核对指定会话。');
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.code !== 'SHARED_SESSIONS_DISABLED' && error.status !== 404) throw error;
    const item = await findAccountItem(sessionPath, validSession, v => v.id, v => v.id === id);
    return item ? '目标仍列在有效门户会话中。' : '当前有效会话列表中未见此会话。';
  }
}

export default function AccountSessions({ me }: { me: MeResponse }) {
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState<AccountSession | 'others'>();
  const [confirmed, setConfirmed] = useState(false);
  const [status, setStatus] = useState('');
  const client = useQueryClient();
  const result = useAccountRead<PageResult<AccountSession>>(me, `${sessionPath}?page=${page}`, data => validAccountPage(data, page, validSession, item => item.id));
  const write = useWorkflowWrite(me, 0, 'account-sessions', '会话撤销');
  const blocked = write.busy || !!write.pending;
  useWorkflowLeaveGuard(false, write.busy);

  function select(value?: AccountSession | 'others') {
    setSelection(value); setConfirmed(false); setStatus(''); write.clearError();
  }

  async function revoke(event: FormEvent) {
    event.preventDefault();
    if (!confirmed || blocked || !selection) return;
    const others = selection === 'others';
    const path = `${accountRoot}${sessionPath}/${others ? 'revoke-others' : selection.id}`;
    const value = await write.run<Revocation>(path, { confirm: true }, { operation: others ? 'revoke-other-sessions' : 'revoke-session',
      name: others ? '其他门户会话' : '指定门户会话', reference: !others ? selection.id : undefined }, data =>
      !!data && Number.isSafeInteger(data.revoked) && data.revoked >= 0 && (others ? data.currentRevoked === false : data.revoked === 1 && data.currentRevoked === selection.current), others ? 'POST' : 'DELETE');
    setConfirmed(false);
    if (!value) return;
    if (value.currentRevoked) {
      clearUploadDrafts();
      await client.cancelQueries();
      client.removeQueries({ predicate: query => query.queryKey[0] !== 'me' });
      client.setQueryData(['me'], { ...me, user: null, csrfToken: '' });
      void client.invalidateQueries({ queryKey: ['me'], exact: true });
    } else {
      setSelection(undefined); setStatus(`已结束 ${value.revoked} 个门户会话。`);
      if (page > 1) setPage(1); else void result.refetch();
    }
  }

  return <section className="account-panel" aria-labelledby="account-session-heading">
    <div className="account-panel-heading"><h2 id="account-session-heading">门户会话</h2>{result.data && !result.error && <button type="button" className="button secondary" disabled={blocked || !!selection} onClick={() => select('others')}>结束其他会话</button>}</div>
    <p className="muted">会话记录仅覆盖珞珈代码门户。Gitea 原生登录需在 Gitea 管理。</p>
    {status && <p className="account-status" role="status">{status}</p>}
    {write.error && <p className="inline-error" role="alert">{write.error}</p>}
    <WorkflowRecovery write={write} noun="会话撤销" read={async target => {
      if (target.reference && sessionId(target.reference)) return observeSession(target.reference);
      if (target.operation !== 'revoke-other-sessions') throw Error('暂时无法定位上次操作的会话。');
      const found = await findAccountItem(sessionPath, validSession, item => item.id, item => !item.current);
      return found ? '当前仍有其他有效门户会话，请检查会话列表。' : '当前有效会话中仅见本次会话，或列表为空。';
    }} after={() => void result.refetch()} />
    {result.error || !result.data ? <AccountReadFeedback error={result.error} retry={() => void result.refetch()} /> : <>
      {result.data.items.length ? <ul className="account-list">{result.data.items.map(item => <li key={item.id} className="account-list-row">
        <div><strong>{item.current ? '当前会话' : '其他会话'}</strong><span>登录于 {displayTime(item.createdAt)}</span><span>到期于 {displayTime(item.expiresAt)}</span></div>
        <button type="button" className="button secondary small" disabled={blocked || !!selection} onClick={() => select(item)}>{item.current ? '结束当前会话' : '结束此会话'}</button>
      </li>)}</ul> : <p className="muted">此页没有有效门户会话。</p>}
      {selection && <form className="collab-form account-form" onSubmit={event => void revoke(event)}>
        <label className="collab-checkbox"><input type="checkbox" checked={confirmed} disabled={blocked} onChange={event => setConfirmed(event.target.checked)} />
          {selection === 'others' ? '确认结束除当前外的其他门户会话' : selection.current ? '确认结束当前门户会话，之后需要重新登录' : `确认结束 ${displayTime(selection.createdAt)} 登录的门户会话`}</label>
        <div className="collab-actions"><button type="submit" className="button primary" disabled={blocked || !confirmed}>确认结束</button><button type="button" className="button secondary" disabled={write.busy} onClick={() => select()}>取消</button></div>
      </form>}
      <AccountPagination page={page} next={result.data.hasMore} change={setPage} locked={blocked || !!selection} />
    </>}
    <NativeLinks me={me} />
  </section>;
}

function NativeLinks({ me }: { me: MeResponse }) {
  const { data, error } = useAccountRead<import('../shared/account').AccountSecurity>(me, '/security', value =>
    !!value && value.account?.id === me.user!.id && value.account.login === me.user!.login && value.authentication === 'native-session' && !!value.native);
  if (!data || error) return null;
  const links = [{ url: data.native.securityUrl, path: 'security', label: '密码与双因素认证' }, { url: data.native.applicationsUrl, path: 'applications', label: '访问令牌与应用' }, { url: data.native.sessionsUrl, path: 'security/sessions', label: 'Gitea 原生会话' }];
  return <section className="collab-section"><h3>在 Gitea 管理</h3><ul className="account-native-links">{links.map(link => {
    let expected: URL;
    try { expected = new URL(`user/settings/${link.path}`, me.giteaUrl.replace(/\/+$/, '') + '/'); } catch { return null; }
    return ['https:', 'http:'].includes(expected.protocol) && !expected.username && !expected.password && expected.href === link.url
      ? <li key={link.path}><a href={link.url} className="text-link" target="_blank" rel="noopener noreferrer">{link.label} ↗</a></li> : null;
  })}</ul></section>;
}
