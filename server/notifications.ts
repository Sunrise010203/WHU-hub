import type { NotificationWindow, PageResult, PortalNotification, Repository } from '../shared/contracts';
import { missing, PortalError, type Identity } from './domain';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { notificationSubjectNumber } from './notification-subject';
import { requireManagementGrant } from './management-auth';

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
  requireManagementGrant(identity, 'read:notification');
  if (!positive(identity.user.id) || !text(identity.user.login, 100)) throw bad();
}
export type NotificationUser = () => Promise<Identity>;
export type NotificationAccess = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
// Internal collector for complete counts; never added to the list HTTP projection.
export interface NotificationObservation { ids: number[]; fingerprint: string; repositories: Array<{ id: number; key: string }> }
function query(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !['page', 'view', 'coverage'].includes(k))) throw invalid();
  const { page = '1', view = 'unread', coverage } = raw as Record<string, unknown>;
  if (typeof page !== 'string' || !/^[1-9]\d*$/.test(page) || Number(page) > 10000 || !['unread', 'all'].includes(view as string) || coverage !== undefined && coverage !== 'window') throw invalid();
  return { page: Number(page), view, window: coverage === 'window' };
}
const repoKey = (r: Repository) => JSON.stringify([r.id, r.ownerId, r.owner, r.name, r.visibility, r.archived]);
function thread(row: any, window = false) {
  if (!row || !positive(row.id)) throw bad();
  // Native retains recipient threads after revocation but redacts repository as null.
  if (row.repository === null && !window) throw missing();
  if (typeof row.unread !== 'boolean' || typeof row.pinned !== 'boolean' || !text(row.updated_at, 64) || !/^\d{4}-\d{2}-\d{2}T/.test(row.updated_at) || !Number.isFinite(Date.parse(row.updated_at))) throw bad();
  if (row.repository === null) return row;
  if (!row.subject || !row.repository || !positive(row.repository.id)) throw bad();
  if (!['Issue', 'Pull'].includes(row.subject.type) && !(window && ['Commit', 'Repository'].includes(row.subject.type) && text(row.subject.url, 4096))) throw new PortalError(422, 'UNSUPPORTED_NOTIFICATION', '当前通知列表只支持可核验的Issue和PR。');
  return row;
}
const threadKey = (r: any) => JSON.stringify([r.id, r.repository === null ? null : [r.repository.id, r.subject.type, r.subject.url], r.unread, r.pinned, r.updated_at]);
// Bound each phase, preserve native order, and drain started work on any failure.
async function notificationMap<T, R>(items: T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0, failed = false, failure: unknown;
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    while (!failed && next < items.length) {
      const index = next++;
      try { results[index] = await read(items[index]); }
      catch (error) { if (!failed) { failed = true; failure = error; } }
    }
  }));
  if (failed) throw failure;
  return results;
}
export class NotificationContext {
  static async list(adapter: GiteaAdapter, current: NotificationUser, access: NotificationAccess, raw: unknown, observe?: (value: NotificationObservation) => void): Promise<PageResult<PortalNotification> | NotificationWindow> {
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
    const records = rows.map(row => thread(row, input.window)); if (new Set(records.map(r => r.id)).size !== records.length || (input.view === 'unread' && records.some(r => !r.unread))) throw bad();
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
    const ownThread = async (row: any) => {
      // A list entry is not an ownership proof. Native thread GET enforces the current recipient.
      const own = thread(await read('/api/v1/notifications/threads/' + row.id), input.window); if (threadKey(own) !== threadKey(row)) throw changed();
    };
    type Context = { row: any; key: string | null; root: string | null; item: PortalNotification | null };
    const contexts = await notificationMap<any, Context>(records, async row => {
      if (row.repository === null) { await ownThread(row); return { row, key: null, root: null, item: null }; }
      const repo = await repository(row), supported = ['Issue', 'Pull'].includes(row.subject.type), kind = row.subject.type === 'Issue' ? 'issue' : 'pull';
      const number = supported ? notificationSubjectNumber(adapter.config.giteaUrl, repo.owner, repo.name, row.subject.type, row.subject.url) : null; if (supported && number === null) throw bad();
      await ownThread(row);
      if (!supported) return { row, key: repoKey(repo), root: null, item: null };
      const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`, value = await subject(root, kind, number!);
      return { row, key: repoKey(repo), root, item: { id: row.id, repoId: repo.id, kind, number: number!, title: value.title, state: value.state, unread: row.unread, updatedAt: row.updated_at } };
    });
    await notificationMap(contexts, async c => {
      if (c.row.repository === null) { await ownThread(c.row); return; }
      if (repoKey(await repository(c.row)) !== c.key) throw changed();
      await ownThread(c.row);
      if (c.item) { const value = await subject(c.root!, c.item.kind, c.item.number); if (value.title !== c.item.title || value.state !== c.item.state) throw changed(); }
    });
    // Recheck every repository after the last subject await; no stale authorization on an earlier item.
    await notificationMap(contexts, async c => {
      if (c.row.repository === null) await ownThread(c.row);
      else if (repoKey(await repository(c.row)) !== c.key) throw changed();
    });
    await check();
    observe?.({ ids: records.map(r => r.id), fingerprint: JSON.stringify(records.map(threadKey)), repositories: contexts.flatMap(c => c.key === null ? [] : [{ id: c.row.repository.id, key: c.key }]) });
    const result = { items: contexts.flatMap(c => c.item ? [c.item] : []), page: input.page, hasMore: records.length === 20 };
    return input.window ? { ...result, coverage: { scope: 'native-page', complete: result.items.length === records.length } } : result;
  }
}
export { repoKey as notificationRepositoryKey };
