import type { PortalNotification, Repository } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';
import { notificationSubjectNumber } from './notification-subject';
import type { NotificationAccess, NotificationUser } from './notifications';
import { requireManagementGrant } from './management-auth';

const invalid = () => new PortalError(400, 'INVALID_NOTIFICATION_REQUEST', '请明确确认本条通知的完整观察版本。');
const changed = () => new PortalError(409, 'NOTIFICATION_CONTEXT_CHANGED', '通知或访问上下文已变化，请刷新后重新确认。');
const key = (r: PortalNotification) => JSON.stringify([r.id, r.repoId, r.kind, r.number, r.title, r.state, r.unread, r.updatedAt]);
export async function markNotificationRead(adapter: GiteaAdapter, current: NotificationUser, access: NotificationAccess, id: number, raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !['expected', 'confirm'].includes(k))) throw invalid();
  const input = raw as { expected: PortalNotification; confirm: boolean };
  if (input.confirm !== true || !input.expected || input.expected.id !== id || !Number.isSafeInteger(id) || id <= 0) throw invalid();
  const identityKey = (identity: Identity) => { requireManagementGrant(identity, 'write:notification'); return JSON.stringify([identity.user.id, identity.user.login, identity.accessToken, [...identity.oauthScopes!].sort()]); };
  const actor = identityKey(await current());
  const bind = (identity: Identity) => { if (identityKey(identity) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。'); return identity; };
  const check = async () => bind(await current());
  const unit = (repo: Repository, kind: PortalNotification['kind']) => {
    const enabled = kind === 'issue' ? repo.issuesEnabled : repo.pullsEnabled;
    if (enabled === false) throw new PortalError(422, 'NOTIFICATION_UNIT_DISABLED', '通知对应的讨论单元当前未开放。');
    if (enabled !== true) throw new PortalError(502, 'INVALID_NOTIFICATION_RESPONSE', '通知服务返回了无法验证的数据。');
  };
  const read = async () => {
    const identity = await check(), row = (await adapter.request<any>(`/api/v1/notifications/threads/${id}`, identity)).data;
    if (!row || row.id !== id || !row.repository || !Number.isSafeInteger(row.repository.id)) throw missing();
    const { identity: repoIdentity, repo } = await access(row.repository.id); bind(repoIdentity);
    if (repo.id !== row.repository.id || !repo.permissions.read) throw missing();
    if (row.repository.owner?.id !== repo.ownerId || row.repository.owner?.login !== repo.owner || row.repository.name !== repo.name || row.repository.private !== (repo.visibility === 'private')) throw changed();
    const number = notificationSubjectNumber(adapter.config.giteaUrl, repo.owner, repo.name, row.subject?.type, row.subject?.url);
    if (number === null || !['Issue', 'Pull'].includes(row.subject.type) || typeof row.unread !== 'boolean' || !Number.isFinite(Date.parse(row.updated_at))) throw changed();
    const kind = row.subject.type === 'Issue' ? 'issue' : 'pull'; unit(repo, kind);
    const subject = (await adapter.request<any>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/issues/${number}`, await check())).data;
    if (subject?.number !== number || typeof subject.title !== 'string' || !['open', 'closed'].includes(subject.state) || row.subject.type === 'Issue' && subject.pull_request || row.subject.type === 'Pull' && typeof subject.pull_request?.merged !== 'boolean') throw changed();
    const result: PortalNotification = { id, repoId: repo.id, kind: row.subject.type === 'Issue' ? 'issue' : 'pull', number, title: subject.title, state: subject.pull_request?.merged ? 'merged' : subject.state, unread: row.unread, updatedAt: row.updated_at };
    const final = await access(repo.id);
    bind(final.identity); unit(final.repo, kind);
    if (!final.repo.permissions.read || final.repo.id !== repo.id || final.repo.ownerId !== repo.ownerId || final.repo.owner !== repo.owner || final.repo.name !== repo.name || final.repo.visibility !== repo.visibility) throw changed();
    await check(); return result;
  };
  const before = await read(); if (!before.unread || key(before) !== key(input.expected)) throw changed();
  if (key(await read()) !== key(before)) throw changed();
  await check();
  try {
    const response = await adapter.request<unknown>(`/api/v1/notifications/threads/${id}?to-status=read`, await check(), { method: 'PATCH' });
    if (response.status !== 205 && response.status !== 200 && response.status !== 204) throw changed();
    // Native updates updated_at when changing read state; it has no timestamp CAS.
    // A subsequent unread=true event still fails verification rather than being hidden.
    const after = await read(); if (Date.parse(after.updatedAt) < Date.parse(before.updatedAt) || key({ ...after, updatedAt: before.updatedAt }) !== key({ ...before, unread: false })) throw changed(); return after;
  } catch { throw new PortalError(409, 'NOTIFICATION_WRITE_UNCERTAIN', '通知可能已标为已读；请只读刷新核对，不要自动重发。'); }
}
