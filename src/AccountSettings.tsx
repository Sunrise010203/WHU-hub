import { Link, useSearchParams } from 'react-router-dom';
import type { MeResponse } from '../shared/contracts';
import AccountKeys from './AccountKeys';
import AccountProfileSettings from './AccountProfileSettings';
import AccountSessions from './AccountSessions';
import './collaboration.css';
import './account-settings.css';

const tabs = [{ id: 'profile', label: '个人资料' }, { id: 'keys', label: 'SSH / GPG 公钥' }, { id: 'sessions', label: '门户会话' }] as const;

export default function AccountSettings({ me }: { me: MeResponse }) {
  const [params] = useSearchParams();
  const selected = tabs.find(tab => tab.id === params.get('section'))?.id ?? 'profile';
  return <section className="collaboration account-settings">
    <div className="account-title"><div><h1>账户设置</h1><p className="muted">@{me.user?.login}</p></div>
      {me.collaborationFeatures?.publicContributions && me.user && <Link className="button secondary" to={`/profile/${encodeURIComponent(me.user.login)}`}>公开个人页</Link>}</div>
    {me.mode === 'demo' ? <p className="collab-notice">连接真实账号后可管理资料、公钥和门户会话。</p> : <>
      <nav aria-label="账户设置分类" className="account-tabs">{tabs.map(tab => <Link key={tab.id}
        to={`?${new URLSearchParams({ section: tab.id })}`} aria-current={selected === tab.id ? 'page' : undefined}>{tab.label}</Link>)}</nav>
      {selected === 'keys' ? <AccountKeys me={me} /> : selected === 'sessions' ? <AccountSessions me={me} /> : <AccountProfileSettings me={me} />}
    </>}
  </section>;
}
