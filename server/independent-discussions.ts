import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { DiscussionCategory, DiscussionCategoryKind, DiscussionHistory, DiscussionWriteResult, IndependentDiscussionCatalog, IndependentDiscussionDetail, IndependentDiscussionSearch, IndependentReply, IndependentTopic } from '../shared/independent-discussions';
import { missing, PortalError } from './domain';
import { applyDiscussionGovernance, governanceDisabled, governanceReply, isGovernanceAction, mutableDiscussion, upgradeDiscussions, visibleReply, type GovernanceCommand } from './discussions-governance';
import { applyDiscussionOrganization, isOrganizationAction, type OrganizationCommand } from './discussions-organization';
import { applyDiscussionTags, isTagAction, readDiscussionTags, tagsDisabled, upgradeDiscussionTags, type TagCommand } from './discussions-tags';
import { applyDiscussionNotification, isNotificationAction, notificationsDisabled, readDiscussionInbox, readDiscussionSubscription, recordDiscussionNotifications, upgradeDiscussionNotifications, type NotificationCommand } from './discussions-notifications';
import { searchDiscussionRows, type DiscussionSearchQuery } from './discussions-search';
import { applyDiscussionReport, isReportAction, readDiscussionReport, readDiscussionReports, reportsDisabled, upgradeDiscussionReports, type ReportCommand } from './discussions-reports';
import type { DiscussionReportReason, DiscussionReportStatus } from '../shared/discussions-reports';

export const discussionInvalid = () => new PortalError(400, 'INVALID_DISCUSSIONS_INPUT', '独立讨论请求格式或字段无效。');
export const discussionChanged = () => new PortalError(409, 'DISCUSSIONS_CHANGED', '讨论版本或上下文已变化，请重新读取。');
export const discussionUncertain = () => new PortalError(503, 'DISCUSSIONS_WRITE_UNCERTAIN', '讨论操作可能已提交，请先只读核对，不要盲目重试。');
const denied = () => new PortalError(403, 'DISCUSSIONS_PERMISSION', '当前身份没有此讨论操作的权限。');
const limit = () => new PortalError(413, 'DISCUSSIONS_LIMIT', '讨论超过明确容量上限，不会截断或部分写入。');
export interface DiscussionScope { repoId: number; createdAt: string }
export interface DiscussionActor { id: number; login: string; write: boolean; admin: boolean }
type Revision = { revision: number };
export type DiscussionCommand = Revision & (
  { action: 'settings'; enabled: boolean } |
  { action: 'category'; name: string; kind: DiscussionCategoryKind } |
  { action: 'archive'; categoryId: string } | { action: 'restore'; categoryId: string } |
  { action: 'topic'; categoryId: string; title: string; body: string } |
  { action: 'reply'; topicId: string; body: string; parentId: string | null } |
  { action: 'answer'; topicId: string; replyId: string | null } | GovernanceCommand | OrganizationCommand | TagCommand | NotificationCommand | ReportCommand
);
export function discussionObject(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !keys.includes(k))) throw discussionInvalid(); return raw as Record<string, unknown>;
}
export function discussionId(raw: unknown): string { if (typeof raw !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw)) throw discussionInvalid(); return raw; }
function revision(raw: unknown): number { if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0 || raw >= Number.MAX_SAFE_INTEGER) throw discussionInvalid(); return raw; }
function text(raw: unknown, max: number, multiline = false): string {
  if (typeof raw !== 'string' || !raw.trim() || Buffer.from(raw).toString('utf8') !== raw || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(raw)) throw discussionInvalid();
  const value = multiline ? raw : raw.trim(); if (Buffer.byteLength(value) > max || !multiline && value.length > max / 4) throw limit(); return value;
}
export function discussionTagIds(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length > 10) throw discussionInvalid(); const ids = raw.map(discussionId); if (new Set(ids).size !== ids.length) throw discussionInvalid(); return ids;
}
export function discussionCommand(action: DiscussionCommand['action'], raw: unknown, target?: string, replyId?: string): DiscussionCommand {
  if (isReportAction(action)) {
    const b = discussionObject(raw, action === 'report-create' ? ['revision', 'reason', 'detail'] : ['revision', 'status', 'note']), r = revision(b.revision);
    if (action === 'report-create') {
      if (!['spam', 'abuse', 'off-topic', 'other'].includes(b.reason as string)) throw discussionInvalid();
      return { action, revision: r, topicId: discussionId(target), replyId: replyId === undefined ? null : discussionId(replyId), reason: b.reason as DiscussionReportReason, detail: text(b.detail, 2048, true) };
    }
    if (!['pending', 'reviewing', 'resolved', 'dismissed'].includes(b.status as string)) throw discussionInvalid();
    return { action, revision: r, reportId: discussionId(target), status: b.status as DiscussionReportStatus, note: text(b.note, 2048, true) };
  }
  if (isNotificationAction(action)) {
    if (action === 'notification-delete') {
      const b = discussionObject(raw, ['revision', 'notificationIds']);
      if (!Array.isArray(b.notificationIds) || b.notificationIds.length < 1 || b.notificationIds.length > 100) throw discussionInvalid();
      const notificationIds = b.notificationIds.map(discussionId);
      if (new Set(notificationIds).size !== notificationIds.length) throw discussionInvalid();
      return { action, revision: revision(b.revision), notificationIds };
    }
    const field = action === 'subscription' ? 'subscribed' : 'read', b = discussionObject(raw, ['revision', field]);
    if (typeof b[field] !== 'boolean') throw discussionInvalid();
    return action === 'subscription' ? { action, revision: revision(b.revision), topicId: discussionId(target), subscribed: b.subscribed as boolean } : { action, revision: revision(b.revision), notificationId: discussionId(target), read: b.read as boolean };
  }
  if (isTagAction(action)) {
    const b = discussionObject(raw, action === 'topic-tags' ? ['revision', 'tagIds'] : action === 'tag-state' ? ['revision', 'archived'] : ['revision', 'name', 'color']), r = revision(b.revision);
    if (action === 'topic-tags') return { action, revision: r, topicId: discussionId(target), tagIds: discussionTagIds(b.tagIds) };
    if (action === 'tag-state') { if (typeof b.archived !== 'boolean') throw discussionInvalid(); return { action, revision: r, tagId: discussionId(target), archived: b.archived }; }
    if (typeof b.color !== 'string' || !/^[0-9a-f]{6}$/.test(b.color)) throw discussionInvalid(); const name = text(b.name, 200);
    return action === 'tag-create' ? { action, revision: r, name, color: b.color } : { action, revision: r, tagId: discussionId(target), name, color: b.color };
  }
  if (isOrganizationAction(action)) {
    const b = discussionObject(raw, action === 'rename-category' ? ['revision', 'name'] : ['revision', 'categoryId', 'clearAnswer']), r = revision(b.revision);
    if (action === 'rename-category') return { action, revision: r, categoryId: discussionId(target), name: text(b.name, 320) };
    if (typeof b.clearAnswer !== 'boolean') throw discussionInvalid(); return { action, revision: r, topicId: discussionId(target), categoryId: discussionId(b.categoryId), clearAnswer: b.clearAnswer };
  }
  if (action === 'restore-topic' || action === 'restore-reply') {
    const b = discussionObject(raw, ['revision', 'version']);
    if (typeof b.version !== 'number' || !Number.isSafeInteger(b.version) || b.version < 1) throw discussionInvalid();
    const common = { revision: revision(b.revision), topicId: discussionId(target), version: b.version };
    return action === 'restore-topic' ? { action, ...common } : { action, ...common, replyId: discussionId(replyId) };
  }
  if (isGovernanceAction(action)) {
    const b = discussionObject(raw, ['revision', ...(action === 'edit-topic' ? ['title', 'body'] : action === 'edit-reply' ? ['body'] : action === 'moderate-topic' ? ['field', 'value'] : ['hidden'])]), r = revision(b.revision), topicId = discussionId(target);
    if (action === 'edit-topic') { if (!Object.hasOwn(b, 'title') && !Object.hasOwn(b, 'body')) throw discussionInvalid(); return { action, revision: r, topicId, ...(Object.hasOwn(b, 'title') ? { title: text(b.title, 800) } : {}), ...(Object.hasOwn(b, 'body') ? { body: text(b.body, 32768, true) } : {}) }; }
    if (action === 'edit-reply') return { action, revision: r, topicId, replyId: discussionId(replyId), body: text(b.body, 32768, true) };
    if (action === 'moderate-topic') { if (!['pinned', 'locked', 'closed', 'hidden'].includes(b.field as string) || typeof b.value !== 'boolean') throw discussionInvalid(); return { action, revision: r, topicId, field: b.field as 'pinned' | 'locked' | 'closed' | 'hidden', value: b.value }; }
    if (typeof b.hidden !== 'boolean') throw discussionInvalid(); return { action: 'moderate-reply', revision: r, topicId, replyId: discussionId(replyId), hidden: b.hidden };
  }
  const keys = action === 'settings' ? ['enabled'] : action === 'category' ? ['name', 'kind'] : action === 'topic' ? ['categoryId', 'title', 'body'] : action === 'reply' ? ['body', 'parentId'] : action === 'answer' ? ['replyId'] : [];
  const b = discussionObject(raw, ['revision', ...keys]), r = revision(b.revision);
  if (action === 'settings') { if (typeof b.enabled !== 'boolean') throw discussionInvalid(); return { action, revision: r, enabled: b.enabled }; }
  if (action === 'category') { if (!['conversation', 'question', 'announcement'].includes(b.kind as string)) throw discussionInvalid(); return { action, revision: r, name: text(b.name, 320), kind: b.kind as DiscussionCategoryKind }; }
  if (action === 'archive' || action === 'restore') return { action, revision: r, categoryId: discussionId(target) };
  if (action === 'topic') return { action, revision: r, categoryId: discussionId(b.categoryId), title: text(b.title, 800), body: text(b.body, 32768, true) };
  if (action === 'reply') return { action, revision: r, topicId: discussionId(target), body: text(b.body, 32768, true), parentId: b.parentId === null ? null : discussionId(b.parentId) };
  return { action, revision: r, topicId: discussionId(target), replyId: b.replyId === null ? null : discussionId(b.replyId) };
}
export function discussionPage(raw: unknown) { const b = discussionObject(raw, ['page']); if (b.page === undefined) return 1; if (typeof b.page !== 'string' || !/^[1-9]\d*$/.test(b.page) || Number(b.page) > 10000) throw discussionInvalid(); return Number(b.page); }
export function discussionSearch(raw: unknown): DiscussionSearchQuery {
  const b = discussionObject(raw, ['page', 'sort', 'q', 'categoryId', 'kind', 'author', 'answered', 'locked', 'closed', 'pinned', 'archived', 'tags']);
  if (b.sort !== undefined && !['newest', 'oldest', 'most-replies'].includes(b.sort as string) || b.kind !== undefined && !['conversation', 'question', 'announcement'].includes(b.kind as string) || b.answered !== undefined && !['yes', 'no'].includes(b.answered as string)) throw discussionInvalid();
  const query: DiscussionSearchQuery = { page: discussionPage({ page: b.page }), sort: (b.sort ?? 'newest') as DiscussionSearchQuery['sort'] };
  if (b.tags !== undefined) { if (typeof b.tags !== 'string' || !b.tags) throw discussionInvalid(); query.tags = discussionTagIds(b.tags.split(',')); }
  if (b.q !== undefined) query.q = text(b.q, 512);
  if (b.categoryId !== undefined) query.categoryId = discussionId(b.categoryId);
  if (b.kind !== undefined) query.kind = b.kind as DiscussionCategoryKind;
  if (b.answered !== undefined) query.answered = b.answered as 'yes' | 'no';
  if (b.author !== undefined) { if (typeof b.author !== 'string' || !/^[1-9]\d*$/.test(b.author) || !Number.isSafeInteger(Number(b.author))) throw discussionInvalid(); query.author = Number(b.author); }
  for (const name of ['locked', 'closed', 'pinned', 'archived'] as const) if (b[name] !== undefined) { if (b[name] !== 'true' && b[name] !== 'false') throw discussionInvalid(); query[name] = b[name] === 'true'; }
  return query;
}
const key = (scope: DiscussionScope) => JSON.stringify([scope.repoId, scope.createdAt]);
type Row = Record<string, any>;
const category = (r: Row): DiscussionCategory => ({ id: r.id, name: r.name, kind: r.kind, archived: r.archived === 1 });
const reply = (r: Row): IndependentReply => ({ id: r.id, parentId: r.parent, body: r.body, author: { id: r.author, login: r.login }, createdAt: r.created, ...(r.content_version === undefined ? {} : { contentVersion: r.content_version, hidden: r.hidden === 1, parentHidden: r.parent_hidden === 1 }) });
const topic = (r: Row): IndependentTopic => ({ id: r.id, categoryId: r.category, title: r.title, body: r.body, author: { id: r.author, login: r.login }, createdAt: r.created, replyCount: r.reply_count, answerId: r.answer_id, ...(r.content_version === undefined ? {} : { contentVersion: r.content_version, moderation: { pinned: r.pinned === 1, locked: r.locked === 1, closed: r.closed === 1, hidden: r.hidden === 1 } }) });

export class IndependentDiscussions {
  private db: DatabaseSync;
  private version = 1;
  constructor(file: string, origin: string, private governance = false, upgrade = false, private tagsEnabled = false, private notificationsEnabled = false, private reportsEnabled = false) {
    if (reportsEnabled && !governance) throw Error('Discussions reports require governance');
    if (notificationsEnabled && !governance) throw Error('Discussions notifications require governance');
    if (tagsEnabled && !governance) throw Error('Discussions tags require governance');
    this.db = new DatabaseSync(file); let transaction = false, commitAttempted = false;
    try {
      this.db.exec('PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE'); transaction = true;
      const tables = this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(r => String(r.name));
      const stored = tables.includes('discussion_origin') ? this.db.prepare('SELECT origin,version FROM discussion_origin WHERE id=1').get() : undefined;
      const expected = ['discussion_origin', 'discussion_spaces', 'discussion_categories', 'discussion_topics', 'discussion_replies', 'discussion_answers', ...([2, 3, 4, 5].includes(Number(stored?.version)) ? ['discussion_history'] : []), ...([3, 4, 5].includes(Number(stored?.version)) ? ['discussion_tags', 'discussion_topic_tags'] : []), ...([4, 5].includes(Number(stored?.version)) ? ['discussion_subscriptions', 'discussion_notifications'] : []), ...(stored?.version === 5 ? ['discussion_reports', 'discussion_report_events'] : [])];
      if (tables.length && (tables.length !== expected.length || expected.some(t => !tables.includes(t)))) throw Error('Discussions require a dedicated database, not an existing foreign database');
      if (tables.length) { if (!stored || stored.origin !== origin || ![1, 2, 3, 4, 5].includes(Number(stored.version))) throw Error('Discussions database origin or schema version mismatch'); }
      else {
        this.db.exec(`
          CREATE TABLE discussion_origin(id INTEGER PRIMARY KEY CHECK(id=1),origin TEXT NOT NULL,version INTEGER NOT NULL);
          CREATE TABLE discussion_spaces(id TEXT PRIMARY KEY,repo INTEGER NOT NULL,created TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>=0),enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),UNIQUE(repo,created));
          CREATE TABLE discussion_categories(id TEXT PRIMARY KEY,space TEXT NOT NULL REFERENCES discussion_spaces(id),name TEXT NOT NULL,name_key TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN('conversation','question','announcement')),archived INTEGER NOT NULL CHECK(archived IN(0,1)),UNIQUE(space,id),UNIQUE(space,name_key));
          CREATE TABLE discussion_topics(id TEXT PRIMARY KEY,space TEXT NOT NULL,category TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,author INTEGER NOT NULL,login TEXT NOT NULL,created TEXT NOT NULL,UNIQUE(space,id),FOREIGN KEY(space,category) REFERENCES discussion_categories(space,id));
          CREATE TABLE discussion_replies(id TEXT PRIMARY KEY,space TEXT NOT NULL,topic TEXT NOT NULL,parent TEXT,body TEXT NOT NULL,author INTEGER NOT NULL,login TEXT NOT NULL,created TEXT NOT NULL,UNIQUE(topic,id),FOREIGN KEY(space,topic) REFERENCES discussion_topics(space,id),FOREIGN KEY(topic,parent) REFERENCES discussion_replies(topic,id));
          CREATE TABLE discussion_answers(topic TEXT PRIMARY KEY,reply TEXT NOT NULL,FOREIGN KEY(topic,reply) REFERENCES discussion_replies(topic,id));
          CREATE INDEX discussion_topics_space ON discussion_topics(space);
          CREATE INDEX discussion_replies_topic ON discussion_replies(topic);
        `);
        this.db.prepare('INSERT INTO discussion_origin VALUES(1,?,1)').run(origin);
      }
      if (governance && Number(stored?.version ?? 1) < 2) { if (tables.length && !upgrade) throw Error('Existing v1 Discussions require offline backup and explicit DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=true'); upgradeDiscussions(this.db); }
      if ((tagsEnabled || notificationsEnabled || reportsEnabled) && Number(stored?.version ?? 1) < 3) { if (tables.length && !upgrade) throw Error('Existing Discussions require offline backup and explicit DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=true for tags'); upgradeDiscussionTags(this.db); }
      if ((notificationsEnabled || reportsEnabled) && Number(stored?.version ?? 1) < 4) { if (tables.length && !upgrade) throw Error('Existing Discussions require offline backup and explicit DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=true for notifications'); upgradeDiscussionNotifications(this.db); }
      if (reportsEnabled && Number(stored?.version ?? 1) < 5) { if (tables.length && !upgrade) throw Error('Existing Discussions require offline backup and explicit DISCUSSIONS_SCHEMA_UPGRADE_ENABLED=true for reports'); upgradeDiscussionReports(this.db); }
      this.version = Number(this.db.prepare('SELECT version FROM discussion_origin WHERE id=1').get()!.version);
      commitAttempted = true; this.db.exec('COMMIT'); transaction = false; this.db.exec('PRAGMA journal_mode=WAL');
    } catch (error) { try { if (transaction) this.db.exec('ROLLBACK'); } catch { /* Initialization may already have committed. */ } finally { this.db.close(); } if (commitAttempted) throw new Error('Discussions schema result unconfirmed; inspect origin/version and offline backup before retry', { cause: error }); throw error; }
  }
  close() { this.db.close(); }
  private schemaGuard() { const version = this.db.prepare('SELECT version FROM discussion_origin WHERE id=1').get()?.version; if (version !== (this.governance ? this.version : 1)) { if (this.governance) throw new PortalError(503, 'DISCUSSIONS_SCHEMA_CHANGED', '讨论库版本已变化，请停止旧进程并按离线升级流程重新启动。'); throw governanceDisabled(); } }
  revision(scope: DiscussionScope): number { this.schemaGuard(); return Number(this.db.prepare('SELECT revision FROM discussion_spaces WHERE id=?').get(key(scope))?.revision ?? 0); }
  private space(scope: DiscussionScope): Row { this.schemaGuard(); return this.db.prepare('SELECT * FROM discussion_spaces WHERE id=?').get(key(scope)) ?? { enabled: 0, revision: 0 }; }
  private snapshot<T>(read: () => T): T { this.db.exec('BEGIN'); try { const value = read(); this.db.exec('COMMIT'); return value; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
  private findCategory(space: string, id: string): Row { const row = this.db.prepare('SELECT * FROM discussion_categories WHERE space=? AND id=?').get(space, id); if (!row) throw missing(); return row; }
  private topicSelect(includeHidden = false) { const filter = this.governance && !includeHidden ? ' AND ' + visibleReply('r') : ''; return `SELECT t.*, (SELECT count(*) FROM discussion_replies r WHERE r.topic=t.id${filter}) reply_count, (SELECT a.reply FROM discussion_answers a JOIN discussion_replies r ON r.topic=a.topic AND r.id=a.reply WHERE a.topic=t.id${filter}) answer_id FROM discussion_topics t`; }
  private projectTopic(row: Row): IndependentTopic { return { ...topic(row), ...(this.version >= 3 ? { tags: readDiscussionTags(this.db, row.space, row.id) } : {}) }; }
  private topicFilter(includeHidden: boolean) { return this.governance && !includeHidden ? ' AND t.hidden=0' : ''; }
  private findTopic(space: string, id: string, includeHidden = false): Row { const row = this.db.prepare(this.topicSelect(includeHidden) + ' WHERE t.space=? AND t.id=?' + this.topicFilter(includeHidden)).get(space, id); if (!row) throw missing(); return row; }
  private active(row: Row) { if (row.archived === 1) throw new PortalError(409, 'DISCUSSION_CATEGORY_ARCHIVED', '归档分类仅可读取。'); }
  private requireEnabled(state: Row) { if (state.enabled !== 1) throw new PortalError(409, 'REPOSITORY_DISCUSSIONS_DISABLED', '仓库管理员尚未开启独立讨论。'); }
  catalog(scope: DiscussionScope, page: number, includeHidden = false): IndependentDiscussionCatalog {
    return this.snapshot(() => {
      const state = this.space(scope), space = key(scope), enabled = state.enabled === 1;
      const categories = enabled ? this.db.prepare('SELECT * FROM discussion_categories WHERE space=? ORDER BY rowid').all(space).map(category) : [];
      const filter = this.topicFilter(includeHidden);
      const total = enabled ? Number(this.db.prepare('SELECT count(*) total FROM discussion_topics t WHERE t.space=?' + filter).get(space)!.total) : 0;
      const items = enabled ? this.db.prepare(this.topicSelect(includeHidden) + ' WHERE t.space=?' + filter + ' ORDER BY ' + (this.governance ? 't.pinned DESC,' : '') + 't.rowid LIMIT 20 OFFSET ?').all(space, (page - 1) * 20).map(row => { const { body: _body, ...summary } = this.projectTopic(row); return summary; }) : [];
      return { revision: state.revision, enabled, categories, ...(this.version >= 3 ? { tags: enabled ? readDiscussionTags(this.db, space) : [] } : {}), topics: { items, total, page, pageSize: 20 } };
    });
  }
  detail(scope: DiscussionScope, id: string, page: number, includeHidden = false): IndependentDiscussionDetail {
    return this.snapshot(() => {
      const state = this.space(scope); this.requireEnabled(state); const space = key(scope), row = this.findTopic(space, id, includeHidden);
      const query = this.governance ? `SELECT r.*,COALESCE(p.hidden,0) parent_hidden FROM discussion_replies r LEFT JOIN discussion_replies p ON p.topic=r.topic AND p.id=r.parent WHERE r.space=? AND r.topic=?${includeHidden ? '' : ' AND ' + visibleReply('r')} ORDER BY r.rowid LIMIT 20 OFFSET ?` : 'SELECT * FROM discussion_replies WHERE space=? AND topic=? ORDER BY rowid LIMIT 20 OFFSET ?';
      const items = this.db.prepare(query).all(space, id, (page - 1) * 20).map(reply);
      const accepted = row.answer_id === null ? null : this.db.prepare('SELECT * FROM discussion_replies WHERE topic=? AND id=?').get(id, row.answer_id);
      if (row.answer_id !== null && !accepted) throw Error('Invalid accepted answer relationship');
      return { revision: state.revision, topic: this.projectTopic(row), category: category(this.findCategory(space, row.category)), replies: { items, total: row.reply_count, page, pageSize: 20 }, acceptedAnswer: accepted ? reply(accepted) : null };
    });
  }
  search(scope: DiscussionScope, query: DiscussionSearchQuery, includeHidden = false): IndependentDiscussionSearch {
    return this.snapshot(() => {
      const state = this.space(scope); if (!this.governance) throw governanceDisabled(); this.requireEnabled(state);
      if (query.tags && !this.tagsEnabled) throw tagsDisabled();
      const result = searchDiscussionRows(this.db, key(scope), query, this.topicSelect(includeHidden), includeHidden);
      const items = result.rows.map(row => { const { body: _body, ...summary } = this.projectTopic(row); return summary; });
      return { revision: state.revision, topics: { items, total: result.total, page: query.page, pageSize: 20 } };
    });
  }
  history(scope: DiscussionScope, actor: DiscussionActor, topicId: string, replyId: string | null, page: number, includeHidden = false): DiscussionHistory {
    return this.snapshot(() => {
      const state = this.space(scope); this.requireEnabled(state); if (!this.governance) throw governanceDisabled();
      if (includeHidden && !actor.admin) throw denied();
      const space = key(scope), t = this.findTopic(space, topicId, includeHidden), target = replyId ? governanceReply(this.db, topicId, replyId, includeHidden) : t;
      if (!actor.admin && target.author !== actor.id) throw denied();
      const args = [space, topicId, replyId ? 'reply' : 'topic', target.id], where = ' WHERE space=? AND topic=? AND kind=? AND target=?';
      const total = Number(this.db.prepare('SELECT count(*) n FROM discussion_history' + where).get(...args)!.n);
      const items = this.db.prepare('SELECT * FROM discussion_history' + where + ' ORDER BY version DESC LIMIT 20 OFFSET ?').all(...args, (page - 1) * 20).map(r => ({ version: Number(r.version), title: r.title as string | null, body: String(r.body), replacedAt: String(r.replaced), replacedBy: { id: Number(r.actor), login: String(r.login) }, supersededAtRevision: Number(r.revision) }));
      return { revision: state.revision, topicId, replyId, currentVersion: target.content_version, versions: { items, total, page, pageSize: 20 } };
    });
  }
  subscription(scope: DiscussionScope, actor: DiscussionActor, topicId: string) {
    return this.snapshot(() => { const state = this.space(scope); this.requireEnabled(state); if (!this.notificationsEnabled) throw notificationsDisabled(); return readDiscussionSubscription(this.db, key(scope), actor, topicId, state.revision); });
  }
  inbox(scope: DiscussionScope, actor: DiscussionActor, page: number, unread = false) {
    return this.snapshot(() => { const state = this.space(scope); this.requireEnabled(state); if (!this.notificationsEnabled) throw notificationsDisabled(); return readDiscussionInbox(this.db, key(scope), actor, page, unread, state.revision); });
  }
  reports(scope: DiscussionScope, actor: DiscussionActor, page: number, status?: DiscussionReportStatus, moderation = false) {
    return this.snapshot(() => { const state = this.space(scope); this.requireEnabled(state); if (!this.reportsEnabled) throw reportsDisabled(); return readDiscussionReports(this.db, key(scope), actor, page, state.revision, status, moderation); });
  }
  report(scope: DiscussionScope, actor: DiscussionActor, id: string, page: number, moderation = false) {
    return this.snapshot(() => { const state = this.space(scope); this.requireEnabled(state); if (!this.reportsEnabled) throw reportsDisabled(); return readDiscussionReport(this.db, key(scope), actor, id, page, state.revision, moderation); });
  }
  change(scope: DiscussionScope, actor: DiscussionActor, input: DiscussionCommand): DiscussionWriteResult {
    if (isReportAction(input.action) && !this.reportsEnabled) throw reportsDisabled();
    if ((isGovernanceAction(input.action) || isOrganizationAction(input.action)) && !this.governance) throw governanceDisabled();
    if (isNotificationAction(input.action) && !this.notificationsEnabled) throw notificationsDisabled();
    if (isTagAction(input.action) && !this.tagsEnabled) throw tagsDisabled();
    this.db.exec('BEGIN IMMEDIATE'); let commitAttempted = false;
    try {
      const space = key(scope), state = this.space(scope); if (state.revision !== input.revision) throw discussionChanged();
      if (input.action === 'settings' || input.action === 'category' || input.action === 'archive' || input.action === 'restore') { if (!actor.admin) throw denied(); }
      if (input.action !== 'settings') this.requireEnabled(state);
      this.db.prepare('INSERT OR IGNORE INTO discussion_spaces VALUES(?,?,?,?,0)').run(space, scope.repoId, scope.createdAt, 0);
      const result: DiscussionWriteResult = { revision: input.revision + 1 }, now = new Date().toISOString();
      if (input.action === 'settings') { this.db.prepare('UPDATE discussion_spaces SET enabled=? WHERE id=?').run(Number(input.enabled), space); result.enabled = input.enabled; }
      else if (input.action === 'category') {
        if (Number(this.db.prepare('SELECT count(*) n FROM discussion_categories WHERE space=?').get(space)!.n) >= 20) throw limit();
        if (this.db.prepare('SELECT id FROM discussion_categories WHERE space=? AND name_key=?').get(space, input.name.toLowerCase())) throw discussionChanged();
        result.categoryId = randomUUID(); this.db.prepare('INSERT INTO discussion_categories VALUES(?,?,?,?,?,0)').run(result.categoryId, space, input.name, input.name.toLowerCase(), input.kind);
      } else if (input.action === 'archive' || input.action === 'restore') {
        this.findCategory(space, input.categoryId); this.db.prepare('UPDATE discussion_categories SET archived=? WHERE space=? AND id=?').run(Number(input.action === 'archive'), space, input.categoryId); result.categoryId = input.categoryId;
      } else if (input.action === 'topic') {
        const c = this.findCategory(space, input.categoryId); this.active(c); if (c.kind === 'announcement' && !actor.write && !actor.admin) throw denied();
        if (Number(this.db.prepare('SELECT count(*) n FROM discussion_topics WHERE space=?').get(space)!.n) >= 1000) throw limit();
        result.topicId = randomUUID(); this.db.prepare('INSERT INTO discussion_topics(id,space,category,title,body,author,login,created) VALUES(?,?,?,?,?,?,?,?)').run(result.topicId, space, input.categoryId, input.title, input.body, actor.id, actor.login, now);
      } else if (input.action === 'report-create' || input.action === 'report-state') {
        Object.assign(result, applyDiscussionReport(this.db, space, actor, input, input.revision + 1, now));
      } else if (input.action === 'subscription' || input.action === 'notification-read' || input.action === 'notification-delete') {
        Object.assign(result, applyDiscussionNotification(this.db, space, actor, input));
      } else if (input.action === 'tag-create' || input.action === 'tag-edit' || input.action === 'tag-state' || input.action === 'topic-tags') {
        Object.assign(result, applyDiscussionTags(this.db, space, actor, input));
      } else if (input.action === 'rename-category' || input.action === 'move-topic') {
        Object.assign(result, applyDiscussionOrganization(this.db, space, actor, input));
      } else if (input.action === 'edit-topic' || input.action === 'edit-reply' || input.action === 'moderate-topic' || input.action === 'moderate-reply' || input.action === 'restore-topic' || input.action === 'restore-reply') {
        const t = this.findTopic(space, input.topicId, true), c = this.findCategory(space, t.category);
        applyDiscussionGovernance(this.db, space, actor, t, c, input, input.revision + 1, now); result.topicId = input.topicId;
        if ('replyId' in input) result.replyId = input.replyId;
      } else {
        const t = this.findTopic(space, input.topicId), c = this.findCategory(space, t.category); mutableDiscussion(t, c); result.topicId = input.topicId;
        if (input.action === 'reply') {
          if (Number(this.db.prepare('SELECT count(*) n FROM discussion_replies WHERE topic=?').get(input.topicId)!.n) >= 100) throw limit();
          if (input.parentId !== null) { const p = this.governance ? governanceReply(this.db, input.topicId, input.parentId, false) : this.db.prepare('SELECT parent FROM discussion_replies WHERE topic=? AND id=?').get(input.topicId, input.parentId); if (!p) throw missing(); if (p.parent !== null) throw discussionInvalid(); }
          result.replyId = randomUUID(); this.db.prepare('INSERT INTO discussion_replies(id,space,topic,parent,body,author,login,created) VALUES(?,?,?,?,?,?,?,?)').run(result.replyId, space, input.topicId, input.parentId, input.body, actor.id, actor.login, now);
        } else {
          if (c.kind !== 'question') throw discussionInvalid(); if (!actor.admin && t.author !== actor.id) throw denied();
          if (input.replyId === null) this.db.prepare('DELETE FROM discussion_answers WHERE topic=?').run(input.topicId);
          else { const r = this.governance ? governanceReply(this.db, input.topicId, input.replyId, false) : this.db.prepare('SELECT parent FROM discussion_replies WHERE topic=? AND id=?').get(input.topicId, input.replyId); if (!r) throw missing(); if (r.parent !== null) throw discussionInvalid(); this.db.prepare('INSERT INTO discussion_answers VALUES(?,?) ON CONFLICT(topic) DO UPDATE SET reply=excluded.reply').run(input.topicId, input.replyId); }
        }
      }
      if (this.version >= 4) recordDiscussionNotifications(this.db, space, actor, input, result, now);
      if (!this.db.prepare('UPDATE discussion_spaces SET revision=revision+1 WHERE id=? AND revision=?').run(space, input.revision).changes) throw discussionChanged();
      commitAttempted = true; this.db.exec('COMMIT'); return result;
    } catch (error) { try { this.db.exec('ROLLBACK'); } catch { /* COMMIT may already have completed. */ } if (commitAttempted) throw discussionUncertain(); throw error; }
  }
}
