import OrganizationManagement from './OrganizationManagement';
import { useWriteCapabilities } from './ManagementWrites';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, RefreshCw, Users } from 'lucide-react';
import type { MeResponse, PageResult, PersonalOrganization, PersonalTeam } from '../shared/contracts';
import { checkedPage, positiveId, usePrivateRead } from './admin-reads';
import { AdminError, AdminPages } from './RepositoryReleases';
import './release-admin.css';
export default function OrganizationMemberships({ me }: { me: MeResponse }) {
  const capabilities = useWriteCapabilities(me);
  const [params, setParams] = useSearchParams(), kind = params.get('view') === 'teams' ? 'teams' : 'orgs', raw = params.get('page') || '1', page = /^[1-9]\d*$/.test(raw) && Number(raw) <= 10000 ? Number(raw) : 1;
  const read = usePrivateRead<PageResult<PersonalOrganization | PersonalTeam>>(me, `/${kind}?page=${page}`, v => checkedPage(v, page, item => !!item && positiveId(item.id) && typeof item.name === 'string' && (kind === 'orgs' ? 'login' in item && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(item.login) : 'orgId' in item && positiveId(item.orgId) && !!item.name), item => item.id), me.mode === 'gitea');
  if (params.get('manage') === '1' && me.mode === 'gitea') return <OrganizationManagement me={me} />;
  return <section className="membership-page admin-page"><div className="collab-toolbar"><h1><Users size={24} />组织与团队</h1>{me.mode === 'gitea' && <button type="button" className="button secondary" onClick={read.refresh} disabled={read.loading}><RefreshCw size={15} />刷新本人清单</button>}</div><p className="muted">仅列出当前账号所属的组织和团队；清单不代表项目管理权限，也不是全校通讯录。</p>{capabilities.data?.organizationWrite && <Link className="button secondary" to="/organizations?manage=1">组织管理与邀请</Link>}
    {me.mode === 'demo' ? <div className="admin-empty"><Building2 size={28} /><h2>示例环境不模拟组织与团队</h2><p>真实成员资格由代码服务核验。</p><Link to="/projects" className="text-link">查看我的项目</Link></div> : <><div className="ref-tabs" aria-label="成员资格清单">{(['orgs', 'teams'] as const).map(value => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setParams({ view: value })}>{value === 'orgs' ? '我的组织' : '我的团队'}</button>)}</div>
      {read.loading ? <p role="status">正在读取本人资格…</p> : read.error ? <AdminError error={read.error} retry={read.refresh} /> : read.data && <><p className="muted">本页 {read.data.items.length} 项 · 每页最多 20 项</p><ul className="membership-list">{read.data.items.map(item => <li key={item.id}><span aria-hidden="true">{kind === 'orgs' ? <Building2 size={19} /> : <Users size={19} />}</span><div><strong>{item.name || ('login' in item ? item.login : '')}</strong><small>{'login' in item ? <><code>{item.login}</code>{capabilities.data?.organizationWrite && <Link className="text-link" to={`/organizations?manage=1&org=${encodeURIComponent(item.login)}`}> 管理此组织</Link>}</> : `所属组织 #${item.orgId}`} · {kind === 'orgs' ? '组织' : '团队'} #{item.id}</small></div></li>)}</ul>{!read.data.items.length && <p className="admin-empty">这一页没有{kind === 'orgs' ? '组织' : '团队'}。</p>}<AdminPages page={page} hasMore={read.data.hasMore} change={n => setParams({ view: kind, page: String(n) })} label="成员清单" /></>}
      <p className="admin-footnote">本人清单为只读；启用组织写管理后，由所有者在独立确认界面管理。团队所属组织按数字编号显示，不从另一页推断名称。</p></>}
  </section>;
}

