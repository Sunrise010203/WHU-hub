import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repository } from '../shared/contracts';
import type { DemoAdapter } from './demo';
import { missing, PortalError, type Identity } from './domain';
import { GiteaAdapter } from './gitea';
import { metadataFlag, metadataId, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { IndependentDiscussions, discussionChanged, discussionCommand, discussionId, discussionInvalid, discussionObject, discussionPage, discussionSearch, discussionUncertain, type DiscussionCommand } from './independent-discussions';
import { governanceDisabled } from './discussions-governance';
import { organizationDisabled } from './discussions-organization';
import { searchDisabled } from './discussions-search';
import { notificationsDisabled } from './discussions-notifications';
import { tagsDisabled } from './discussions-tags';
import { reportsDisabled } from './discussions-reports';
import type { DiscussionReportStatus } from '../shared/discussions-reports';

function actorKey(identity: Identity) {
  requireManagementGrant(identity, 'write:user');
  if (!identity.accessToken || !Number.isSafeInteger(identity.user.id) || identity.user.id <= 0 || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(identity.user.login)) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份无效，请重新登录。');
  return createHash('sha256').update(JSON.stringify([identity.user.id, identity.user.login, identity.accessToken, [...identity.oauthScopes!].sort()])).digest('hex');
}
function scope(repo: Repository, id: number) {
  if (repo.id !== id || repo.permissions.read !== true) throw missing();
  if (!Number.isSafeInteger(repo.ownerId) || repo.ownerId! <= 0 || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(repo.owner) || typeof repo.name !== 'string' || !repo.name || Buffer.from(repo.name).toString('utf8') !== repo.name || Buffer.byteLength(repo.name) > 255 || /[\\/\x00-\x1f\x7f?#]/.test(repo.name) || !['private', 'campus'].includes(repo.visibility) || typeof repo.archived !== 'boolean') throw new PortalError(502, 'INVALID_DISCUSSIONS_REPOSITORY', '代码服务未返回完整仓库绑定。');
  const raw = repo.createdAt, match = typeof raw === 'string' ? raw.match(/^((?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/) : null;
  const local = match ? match[1] + '.' + (match[2] ?? '').padEnd(3, '0') + 'Z' : '';
  if (!match || !Number.isFinite(Date.parse(local)) || new Date(local).toISOString() !== local || !Number.isFinite(Date.parse(raw!)) || !/^(?!0000)\d{4}-/.test(new Date(raw!).toISOString())) throw new PortalError(502, 'INVALID_DISCUSSIONS_REPOSITORY', '代码服务未返回有效仓库创建时间。');
  return { repoId: id, createdAt: new Date(raw!).toISOString() };
}
function repoKey(repo: Repository) { return JSON.stringify([repo.id, repo.ownerId, repo.owner, repo.name, repo.visibility, repo.createdAt, repo.archived, repo.permissions]); }
function resolved(file: string): string {
  const absolute = path.resolve(file); let parent = absolute;
  while (!existsSync(parent)) { const next = path.dirname(parent); if (next === parent) throw Error('Cannot resolve Discussions database path'); parent = next; }
  return path.resolve(realpathSync(parent), path.relative(parent, absolute));
}
export function independentDiscussionRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { env: NodeJS.ProcessEnv; staticRoots?: string[]; current(r: FastifyRequest): Promise<Identity>; access(r: FastifyRequest, id: number): ReturnType<MetadataAccess>; audit: MetadataAudit }) {
  const enabled = metadataFlag(options.env, 'WEB_INDEPENDENT_DISCUSSIONS_ENABLED'); let store: IndependentDiscussions | undefined;
  const governance = metadataFlag(options.env, 'WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED'), upgrade = metadataFlag(options.env, 'DISCUSSIONS_SCHEMA_UPGRADE_ENABLED');
  if (governance && !enabled) throw Error('WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED requires WEB_INDEPENDENT_DISCUSSIONS_ENABLED=true');
  if (upgrade && !governance) throw Error('DISCUSSIONS_SCHEMA_UPGRADE_ENABLED requires WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED=true');
  const organization = metadataFlag(options.env, 'WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED');
  if (organization && !governance) throw Error('WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED requires WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED=true');
  const search = metadataFlag(options.env, 'WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED');
  if (search && !governance) throw Error('WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED requires WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED=true');
  const historyRestore = metadataFlag(options.env, 'WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED');
  if (historyRestore && !governance) throw Error('WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED requires WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED=true');
  const tags = metadataFlag(options.env, 'WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED');
  if (tags && !governance) throw Error('WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED requires WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED=true');
  const notifications = metadataFlag(options.env, 'WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED');
  if (notifications && !governance) throw Error('WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED requires WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED=true');
  const reports = metadataFlag(options.env, 'WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED');
  if (reports && !governance) throw Error('WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED requires WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED=true');
  if (enabled && options.env.NODE_ENV === 'production') throw Error('Independent Discussions are not approved for production');
  if (enabled && adapter instanceof GiteaAdapter) {
    const file = options.env.DISCUSSIONS_DB_PATH || (options.env.NODE_ENV === 'test' ? ':memory:' : '');
    if (options.env.NODE_ENV !== 'test' && (!file || !path.isAbsolute(file))) throw Error('Independent Discussions require an absolute persistent DISCUSSIONS_DB_PATH');
    if (file !== ':memory:') {
      const target = resolved(file);
      for (const root of ['dist', 'public', ...(options.staticRoots ?? [])]) { const rel = path.relative(resolved(root), target); if (!rel || !rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel)) throw Error('Discussions database must not be inside a static directory'); }
      for (const [name, value] of Object.entries(options.env)) if (name !== 'DISCUSSIONS_DB_PATH' && name.endsWith('_DB_PATH') && value && value !== ':memory:' && path.relative(resolved(value), target) === '') throw Error('Discussions require a dedicated database path, not another configured database');
      mkdirSync(path.dirname(file), { recursive: true });
    }
    store = new IndependentDiscussions(file, adapter.config.giteaUrl, governance, upgrade, tags, notifications, reports); app.addHook('onClose', async () => store?.close());
  }
  const routes: Array<{ method: 'GET' | 'POST'; suffix: string; action?: DiscussionCommand['action']; detail?: boolean; governance?: boolean; organization?: boolean; search?: boolean; historyRestore?: boolean; tags?: boolean; notifications?: boolean; subscription?: boolean; inbox?: boolean; reports?: boolean; reportList?: boolean; reportDetail?: boolean; includeHidden?: boolean; history?: 'topic' | 'reply' }> = [
    { method: 'GET', suffix: '' }, { method: 'GET', suffix: '/topics/:topicId', detail: true },
    { method: 'POST', suffix: '/settings', action: 'settings' }, { method: 'POST', suffix: '/categories', action: 'category' },
    { method: 'POST', suffix: '/categories/:categoryId/archive', action: 'archive' }, { method: 'POST', suffix: '/categories/:categoryId/restore', action: 'restore' },
    { method: 'POST', suffix: '/topics', action: 'topic' }, { method: 'POST', suffix: '/topics/:topicId/replies', action: 'reply' }, { method: 'POST', suffix: '/topics/:topicId/answer', action: 'answer' },
    { method: 'POST', suffix: '/topics/:topicId/content', action: 'edit-topic', governance: true }, { method: 'POST', suffix: '/topics/:topicId/replies/:replyId/content', action: 'edit-reply', governance: true },
    { method: 'POST', suffix: '/topics/:topicId/moderation', action: 'moderate-topic', governance: true }, { method: 'POST', suffix: '/topics/:topicId/replies/:replyId/moderation', action: 'moderate-reply', governance: true },
    { method: 'GET', suffix: '/moderation/topics', includeHidden: true, governance: true }, { method: 'GET', suffix: '/moderation/topics/:topicId', detail: true, includeHidden: true, governance: true },
    { method: 'GET', suffix: '/topics/:topicId/history', history: 'topic', governance: true }, { method: 'GET', suffix: '/topics/:topicId/replies/:replyId/history', history: 'reply', governance: true },
    { method: 'GET', suffix: '/moderation/topics/:topicId/history', history: 'topic', includeHidden: true, governance: true }, { method: 'GET', suffix: '/moderation/topics/:topicId/replies/:replyId/history', history: 'reply', includeHidden: true, governance: true },
    { method: 'POST', suffix: '/categories/:categoryId/name', action: 'rename-category', organization: true }, { method: 'POST', suffix: '/topics/:topicId/category', action: 'move-topic', organization: true },
    { method: 'POST', suffix: '/topics/:topicId/history/restore', action: 'restore-topic', historyRestore: true }, { method: 'POST', suffix: '/topics/:topicId/replies/:replyId/history/restore', action: 'restore-reply', historyRestore: true },
    { method: 'POST', suffix: '/tags', action: 'tag-create', tags: true }, { method: 'POST', suffix: '/tags/:tagId/content', action: 'tag-edit', tags: true },
    { method: 'POST', suffix: '/tags/:tagId/state', action: 'tag-state', tags: true }, { method: 'POST', suffix: '/topics/:topicId/tags', action: 'topic-tags', tags: true },
    { method: 'GET', suffix: '/topics/:topicId/subscription', subscription: true, notifications: true }, { method: 'POST', suffix: '/topics/:topicId/subscription', action: 'subscription', notifications: true },
    { method: 'GET', suffix: '/notifications', inbox: true, notifications: true }, { method: 'POST', suffix: '/notifications/:notificationId/read', action: 'notification-read', notifications: true },
    { method: 'POST', suffix: '/notifications/delete', action: 'notification-delete', notifications: true },
    { method: 'POST', suffix: '/topics/:topicId/reports', action: 'report-create', reports: true }, { method: 'POST', suffix: '/topics/:topicId/replies/:replyId/reports', action: 'report-create', reports: true },
    { method: 'GET', suffix: '/reports', reportList: true, reports: true }, { method: 'GET', suffix: '/reports/:reportId', reportDetail: true, reports: true },
    { method: 'GET', suffix: '/moderation/reports', reportList: true, includeHidden: true, reports: true }, { method: 'GET', suffix: '/moderation/reports/:reportId', reportDetail: true, includeHidden: true, reports: true },
    { method: 'POST', suffix: '/moderation/reports/:reportId/state', action: 'report-state', includeHidden: true, reports: true },
    { method: 'GET', suffix: '/search', search: true }, { method: 'GET', suffix: '/moderation/search', search: true, includeHidden: true },
  ];
  for (const route of routes) app.route({ method: route.method, url: '/api/portal/v1/repos/:id/discussions' + route.suffix, bodyLimit: 64 * 1024, handler: async request => {
    const initialIdentity = await options.current(request);
    if (!enabled) throw new PortalError(503, 'INDEPENDENT_DISCUSSIONS_DISABLED', '当前环境未开放独立讨论。');
    if (!(adapter instanceof GiteaAdapter) || !store) throw new PortalError(422, 'UNSUPPORTED_INDEPENDENT_DISCUSSIONS', '演示环境不模拟独立讨论。');
    if (route.governance && !governance) throw governanceDisabled();
    if (route.organization && !organization) throw organizationDisabled();
    if (route.search && !search) throw searchDisabled();
    if (route.historyRestore && !historyRestore) throw new PortalError(503, 'DISCUSSIONS_HISTORY_RESTORE_DISABLED', '独立讨论历史恢复未开放。');
    if (route.tags && !tags) throw tagsDisabled();
    if (route.notifications && !notifications) throw notificationsDisabled();
    if (route.reports && !reports) throw reportsDisabled();
    const binding = actorKey(initialIdentity);
    const p = request.params as Record<string, string>, id = metadataId(p.id), write = route.action !== undefined;
    const filters = route.search ? discussionSearch(request.query) : undefined;
    if (filters?.tags && !tags) throw tagsDisabled();
    const inboxQuery = route.inbox ? discussionObject(request.query, ['page', 'state']) : undefined;
    if (inboxQuery && inboxQuery.state !== undefined && inboxQuery.state !== 'all' && inboxQuery.state !== 'unread') throw discussionInvalid();
    const reportQuery = route.reportList ? discussionObject(request.query, ['page', 'status']) : undefined;
    if (reportQuery?.status !== undefined && !['pending', 'reviewing', 'resolved', 'dismissed'].includes(reportQuery.status as string)) throw discussionInvalid();
    const page = route.subscription || route.reportDetail && !route.includeHidden ? (discussionObject(request.query, []), 1) : reportQuery ? discussionPage({ page: reportQuery.page }) : inboxQuery ? discussionPage({ page: inboxQuery.page }) : filters ? filters.page : write ? (discussionObject(request.query, []), 1) : discussionPage(request.query);
    if (!write && (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined)) throw discussionInvalid();
    const input = route.action ? discussionCommand(route.action, request.body, p.reportId ?? p.notificationId ?? p.tagId ?? p.categoryId ?? p.topicId, p.replyId) : undefined;
    const reportId = route.reportDetail ? discussionId(p.reportId) : undefined;
    const topicId = route.detail || route.history || route.subscription ? discussionId(p.topicId) : undefined, replyId = route.history === 'reply' ? discussionId(p.replyId) : null;
    const initial = await options.access(request, id), currentScope = scope(initial.repo, id), repository = repoKey(initial.repo);
    if (actorKey(initial.identity) !== binding || initial.identity !== initialIdentity) throw discussionChanged();
    if (route.includeHidden && !initial.repo.permissions.admin) throw new PortalError(403, 'DISCUSSIONS_PERMISSION', '隐藏内容仅允许当前仓库管理员通过明确治理入口核对。');
    const check = async () => {
      const value = await options.access(request, id); scope(value.repo, id);
      if (actorKey(value.identity) !== binding || value.identity !== initialIdentity || repoKey(value.repo) !== repository) throw discussionChanged();
      // Repository reads await native I/O. Recheck identity after that window too.
      if (actorKey(await options.current(request)) !== binding) throw discussionChanged();
    };
    if (write && initial.repo.archived) throw new PortalError(409, 'REPO_ARCHIVED', '归档仓库的独立讨论仅可读取。');
    await check(); let committed = false;
    try {
      const actor = { id: initial.identity.user.id, login: initial.identity.user.login, write: initial.repo.permissions.write, admin: initial.repo.permissions.admin };
      const result = input ? store.change(currentScope, actor, input) : route.reportList ? store.reports(currentScope, actor, page, reportQuery?.status as DiscussionReportStatus | undefined, route.includeHidden) : reportId ? store.report(currentScope, actor, reportId, page, route.includeHidden) : route.subscription ? store.subscription(currentScope, actor, topicId!) : route.inbox ? store.inbox(currentScope, actor, page, inboxQuery?.state === 'unread') : filters ? store.search(currentScope, filters, route.includeHidden) : route.history ? store.history(currentScope, actor, topicId!, replyId, page, route.includeHidden) : topicId ? store.detail(currentScope, topicId, page, route.includeHidden) : store.catalog(currentScope, page, route.includeHidden);
      committed = write;
      if (write) options.audit('discussions.' + route.action, id, initial.identity.user.id, JSON.stringify({ ...result, action: route.action, categoryId: p.categoryId ?? ('categoryId' in result ? result.categoryId : undefined), topicId: p.topicId ?? ('topicId' in result ? result.topicId : undefined), ...(input?.action === 'moderate-topic' ? { field: input.field, value: input.value } : input?.action === 'moderate-reply' ? { hidden: input.hidden } : input?.action === 'move-topic' ? { clearAnswer: input.clearAnswer } : input?.action === 'restore-topic' || input?.action === 'restore-reply' ? { version: input.version } : input?.action === 'topic-tags' ? { tagIds: input.tagIds } : input?.action === 'tag-state' ? { archived: input.archived } : {}) }));
      await check(); if (store.revision(currentScope) !== result.revision) throw discussionChanged();
      if (Buffer.byteLength(JSON.stringify(result)) > 2 * 1024 * 1024) throw new PortalError(413, 'DISCUSSIONS_LIMIT', '讨论响应超过完整读取上限。');
      return result;
    } catch (error) { if (committed) throw discussionUncertain(); throw error; }
  } });
}
