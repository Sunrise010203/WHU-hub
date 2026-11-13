import type { NotificationUnreadCount, PortalNotification } from '../shared/contracts';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { writeFlag, requireManagementGrant } from './management-auth';
import { NotificationContext, notificationRepositoryKey, type NotificationAccess, type NotificationObservation, type NotificationUser } from './notifications';

export function notificationCountFlag(env: NodeJS.ProcessEnv) {
  const enabled = writeFlag(env, 'WEB_NOTIFICATION_COUNT_ENABLED');
  if (enabled && env.WEB_NOTIFICATIONS_ENABLED !== 'true') throw Error('WEB_NOTIFICATION_COUNT_ENABLED requires WEB_NOTIFICATIONS_ENABLED=true');
  return enabled;
}
const changed = () => new PortalError(409, 'NOTIFICATION_CONTEXT_CHANGED', '通知或访问上下文已变化，请刷新后核对。');
const bad = () => new PortalError(502, 'INVALID_NOTIFICATION_RESPONSE', '通知服务返回了无法验证的数据。');
export async function notificationUnreadCount(adapter: GiteaAdapter, current: NotificationUser, access: NotificationAccess): Promise<NotificationUnreadCount> {
  const key = (identity: Identity) => { requireManagementGrant(identity, 'read:notification'); return JSON.stringify([identity.user.id, identity.user.login, identity.accessToken, [...identity.oauthScopes!].sort()]); };
  const actor = key(await current());
  const bind = (identity: Identity) => { if (key(identity) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。'); return identity; };
  const check = async () => bind(await current()), authorize: NotificationAccess = async id => { await check(); const result = await access(id); bind(result.identity); return result; };
  const scan = async () => {
    const ids = new Set<number>(), windows: NotificationObservation[] = [], items: PortalNotification[] = [], repositories = new Map<number, string>();
    for (let page = 1; page <= 6; page++) {
      let observed: NotificationObservation | undefined;
      const result = await NotificationContext.list(adapter, check, authorize, { page: String(page), view: 'unread', coverage: 'window' }, value => { observed = value; });
      if (!observed) throw bad();
      for (const id of observed.ids) { if (ids.has(id)) throw changed(); ids.add(id); }
      if (ids.size > 100) throw new PortalError(413, 'NOTIFICATION_COUNT_LIMIT', '未读统计超过100条原生通知预算，不返回部分数量。');
      for (const r of observed.repositories) { if (repositories.has(r.id) && repositories.get(r.id) !== r.key) throw changed(); repositories.set(r.id, r.key); }
      windows.push(observed); items.push(...result.items);
      if (!observed.ids.length) return { windows, items, repositories: [...repositories].map(([id, key]) => ({ id, key })) };
    }
    throw new PortalError(413, 'NOTIFICATION_COUNT_LIMIT', '未读统计未在有界窗口内读到结束，不返回部分数量。');
  };
  const before = await scan(), after = await scan(); if (JSON.stringify(before) !== JSON.stringify(after)) throw changed();
  for (const entry of after.repositories) {
    const { repo } = await authorize(entry.id); if (repo.id !== entry.id || !repo.permissions.read) throw missing(); if (notificationRepositoryKey(repo) !== entry.key) throw changed();
    for (const kind of ['issue', 'pull'] as const) if (after.items.some(item => item.repoId === entry.id && item.kind === kind)) {
      const enabled = kind === 'issue' ? repo.issuesEnabled : repo.pullsEnabled; if (enabled === false) throw new PortalError(422, 'NOTIFICATION_UNIT_DISABLED', '通知对应的讨论单元当前未开放。'); if (enabled !== true) throw bad();
    }
  }
  await check(); return { unreadCount: after.items.length, coverage: { scope: 'visible-issue-pr', complete: true }, nonAtomic: true };
}
