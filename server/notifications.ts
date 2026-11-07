import type { PageResult, PortalNotification, Repository } from '../shared/contracts';
import { missing, PortalError, type Identity } from './domain';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { notificationSubjectNumber } from './notification-subject';

export const NOTIFICATION_SCOPES = [...OAUTH_SCOPES, 'read:notification'] as const;
export function notificationFlag(env: NodeJS.ProcessEnv) {
  if (env.WEB_NOTIFICATIONS_ENABLED === undefined) return false;
  if (!['true', 'false'].includes(env.WEB_NOTIFICATIONS_ENABLED)) throw new Error('WEB_NOTIFICATIONS_ENABLED must be true or false');
  return env.WEB_NOTIFICATIONS_ENABLED === 'true';
}
const invalid = () => new PortalError(400, 'INVALID_NOTIFICATION_REQUEST', '通知请求参数无效。');
const bad = () => new PortalError(502, 'INVALID_NOTIFICATION_RESPONSE', '通知服务返回了无法验证的数据。');
const changed = () => new PortalError(409, 'NOTIFICATION_CONTEXT_CHANGED', '通知或访问上下文已变化，请刷新后核对。');
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const text = (s: unknown, max: number): s is string => typeof s === 'string' && !!s && Buffer.byteLength(s) <= max && Buffer.from(s).toString('utf8') === s && !/[\x00-\x1f\x7f-\x9f]/.test(s);
function grant(identity: Identity) {
  const values = identity.oauthScopes;
  if (!values || values.length !== NOTIFICATION_SCOPES.length || new Set(values).size !== values.length || values.some(s => !NOTIFICATION_SCOPES.includes(s as typeof NOTIFICATION_SCOPES[number]))) throw new PortalError(403, 'NOTIFICATION_REAUTH_REQUIRED', '读取通知需要重新登录并明确授权通知只读权限。');
  if (!positive(identity.user.id) || !text(identity.user.login, 100)) throw bad();
}
export type NotificationUser = () => Promise<Identity>;
export type NotificationAccess = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
function query(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !['page', 'view'].includes(k))) throw invalid();
  const { page = '1', view = 'unread' } = raw as Record<string, unknown>;
  if (typeof page !== 'string' || !/^[1-9]\d*$/.test(page) || Number(page) > 10000 || !['unread', 'all'].includes(view as string)) throw invalid();
  return { page: Number(page), view };
}
const repoKey = (r: Repository) => JSON.stringify([r.id, r.ownerId, r.owner, r.name, r.visibility, r.archived]);
function thread(row: any) {
  if (!row || !positive(row.id)) throw bad();
  // Native retains recipient threads after revocation but redacts repository as null.
  if (row.repository === null) throw missing();
  if (typeof row.unread !== 'boolean' || typeof row.pinned !== 'boolean' || !text(row.updated_at, 64) || !/^\d{4}-\d{2}-\d{2}T/.test(row.updated_at) || !Number.isFinite(Date.parse(row.updated_at)) || !row.subject || !row.repository || !positive(row.repository.id)) throw bad();
  if (!['Issue', 'Pull'].includes(row.subject.type)) throw new PortalError(422, 'UNSUPPORTED_NOTIFICATION', '当前通知列表只支持可核验的Issue和PR。');
  return row;
}
const threadKey = (r: any) => JSON.stringify([r.id, r.repository.id, r.subject.type, r.subject.url, r.unread, r.pinned, r.updated_at]);
export class NotificationContext {
  static async list(adapter: GiteaAdapter, current: NotificationUser, access: NotificationAccess, raw: unknown): Promise<PageResult<PortalNotification>> {
    const input = query(raw), first = await current(); grant(first);
    const actor = [first.user.id, first.user.login];
    const check = async () => { const identity = await current(); grant(identity); if (identity.user.id !== actor[0] || identity.user.login !== actor[1]) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份已变化，请重新登录。'); return identity; };
    const read = async (path: string) => {
      const response = await adapter.request<Uint8Array>(path, await check(), {}, 'bytes'); if (response.status !== 200) throw bad();
      const bytes = Buffer.from(response.data), decoded = bytes.toString('utf8'); if (!Buffer.from(decoded).equals(bytes)) throw bad();
      try { return JSON.parse(decoded); } catch { throw bad(); }
    };
    const rows = await read(`/api/v1/notifications?all=${input.view === 'all'}&page=${input.page}&limit=20`);
    if (!Array.isArray(rows)) throw bad(); if (rows.length > 20) throw new PortalError(413, 'NOTIFICATION_TOO_LARGE', '通知返回数量超出限制，未返回部分数据。');
    const records = rows.map(thread); if (new Set(records.map(r => r.id)).size !== records.length || (input.view === 'unread' && records.some(r => !r.unread))) throw bad();
    const contexts: Array<{ row: any; key: string; root: string; item: PortalNotification }> = [];
    const repository = async (row: any) => {
      const { identity, repo } = await access(row.repository.id); grant(identity);
      if (identity.user.id !== actor[0] || identity.user.login !== actor[1]) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份已变化，请重新登录。');
      if (repo.id !== row.repository.id || !repo.permissions.read) throw missing();
      if (!positive(repo.ownerId) || !text(repo.owner, 100) || !text(repo.name, 255) || [repo.owner, repo.name].some(s => /[\\/?#]/.test(s) || ['.', '..'].includes(s)) || !['private', 'campus'].includes(repo.visibility) || typeof repo.archived !== 'boolean') throw bad();
      if (row.repository.owner?.id !== repo.ownerId || row.repository.owner?.login !== repo.owner || row.repository.name !== repo.name || row.repository.private !== (repo.visibility === 'private')) throw changed();
      return repo;
    };
    const subject = async (root: string, kind: 'issue' | 'pull', number: number) => {
      // Native /pulls/:number can404 when archived. Current /issues/:number still
      // exposes explicit PR metadata; this is not a fallback from an authorization denial.
      const data = await read(`${root}/issues/${number}`);
      if (!data || data.number !== number || !text(data.title, 4096) || !['open', 'closed'].includes(data.state) || (kind === 'issue' && data.pull_request)) throw bad();
      if (kind === 'pull' && (typeof data.pull_request?.merged !== 'boolean' || (data.pull_request.merged && data.state !== 'closed'))) throw bad();
      return { title: data.title as string, state: (kind === 'pull' && data.pull_request.merged ? 'merged' : data.state) as PortalNotification['state'] };
    };
    for (const row of records) {
      const repo = await repository(row), kind = row.subject.type === 'Issue' ? 'issue' : 'pull';
      const number = notificationSubjectNumber(adapter.config.giteaUrl, repo.owner, repo.name, row.subject.type, row.subject.url); if (number === null) throw bad();
      // A list entry is not an ownership proof. Native thread GET enforces the current recipient.
      const own = thread(await read('/api/v1/notifications/threads/' + row.id)); if (threadKey(own) !== threadKey(row)) throw changed();
      const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`, value = await subject(root, kind, number);
      contexts.push({ row, key: repoKey(repo), root, item: { id: row.id, repoId: repo.id, kind, number, title: value.title, state: value.state, unread: row.unread, updatedAt: row.updated_at } });
    }
    for (const c of contexts) {
      if (repoKey(await repository(c.row)) !== c.key) throw changed();
      const own = thread(await read('/api/v1/notifications/threads/' + c.row.id)); if (threadKey(own) !== threadKey(c.row)) throw changed();
      const value = await subject(c.root, c.item.kind, c.item.number);
      if (value.title !== c.item.title || value.state !== c.item.state) throw changed();
    }
    // Recheck every repository after the last subject await; no stale authorization on an earlier item.
    for (const c of contexts) if (repoKey(await repository(c.row)) !== c.key) throw changed();
    await check(); return { items: contexts.map(c => c.item), page: input.page, hasMore: records.length === 20 };
  }
}
