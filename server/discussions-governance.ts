import type { DatabaseSync } from 'node:sqlite';
import { missing, PortalError } from './domain';
import type { DiscussionActor } from './independent-discussions';

export type GovernanceCommand =
  { action: 'restore-topic'; topicId: string; version: number } |
  { action: 'restore-reply'; topicId: string; replyId: string; version: number } |
  { action: 'edit-topic'; topicId: string; title?: string; body?: string } |
  { action: 'edit-reply'; topicId: string; replyId: string; body: string } |
  { action: 'moderate-topic'; topicId: string; field: 'pinned' | 'locked' | 'closed' | 'hidden'; value: boolean } |
  { action: 'moderate-reply'; topicId: string; replyId: string; hidden: boolean };
export const isGovernanceAction = (action: string): action is GovernanceCommand['action'] => ['edit-topic', 'edit-reply', 'moderate-topic', 'moderate-reply', 'restore-topic', 'restore-reply'].includes(action);
export const governanceDisabled = () => new PortalError(503, 'DISCUSSIONS_GOVERNANCE_DISABLED', '独立讨论治理未开放；已升级数据不会忽略治理状态或回退读取。');
const denied = () => new PortalError(403, 'DISCUSSIONS_PERMISSION', '当前身份没有此讨论操作的权限。');
const limit = () => new PortalError(413, 'DISCUSSIONS_LIMIT', '讨论治理或历史超过明确容量上限。');
const noop = () => new PortalError(422, 'DISCUSSIONS_NO_CHANGE', '请求未改变当前内容或治理状态。');
type Row = Record<string, any>;

// Caller holds BEGIN IMMEDIATE. No online/implicit upgrade of an existing v1 DB.
export function upgradeDiscussions(db: DatabaseSync) {
  for (const column of ['pinned', 'locked', 'closed', 'hidden']) db.exec(`ALTER TABLE discussion_topics ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0 CHECK(${column} IN(0,1))`);
  db.exec('ALTER TABLE discussion_topics ADD COLUMN content_version INTEGER NOT NULL DEFAULT 1 CHECK(content_version>0)');
  db.exec('ALTER TABLE discussion_replies ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN(0,1)); ALTER TABLE discussion_replies ADD COLUMN content_version INTEGER NOT NULL DEFAULT 1 CHECK(content_version>0)');
  db.exec(`CREATE TABLE discussion_history(kind TEXT NOT NULL CHECK(kind IN('topic','reply')),target TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),space TEXT NOT NULL,topic TEXT NOT NULL,reply TEXT,title TEXT,body TEXT NOT NULL,actor INTEGER NOT NULL,login TEXT NOT NULL,replaced TEXT NOT NULL,revision INTEGER NOT NULL,
    PRIMARY KEY(kind,target,version),CHECK((kind='topic' AND reply IS NULL AND target=topic AND title IS NOT NULL) OR (kind='reply' AND reply IS NOT NULL AND target=reply AND title IS NULL)),FOREIGN KEY(space,topic) REFERENCES discussion_topics(space,id),FOREIGN KEY(topic,reply) REFERENCES discussion_replies(topic,id));
    UPDATE discussion_origin SET version=2 WHERE id=1;`);
}
export const visibleReply = (alias: string) => `${alias}.hidden=0 AND (${alias}.parent IS NULL OR EXISTS(SELECT 1 FROM discussion_replies parent WHERE parent.topic=${alias}.topic AND parent.id=${alias}.parent AND parent.hidden=0))`;
export function mutableDiscussion(topic: Row, category: Row) {
  if (topic.hidden === 1) throw missing();
  if (category.archived === 1) throw new PortalError(409, 'DISCUSSION_CATEGORY_ARCHIVED', '归档分类仅可读取。');
  if (topic.locked === 1 || topic.closed === 1) throw new PortalError(409, 'DISCUSSION_READ_ONLY', '锁定或关闭的主题仅可读取，请先明确解锁或重开。');
}
export function governanceReply(db: DatabaseSync, topicId: string, replyId: string, includeHidden: boolean) {
  const row = db.prepare(`SELECT r.*,COALESCE(p.hidden,0) parent_hidden FROM discussion_replies r LEFT JOIN discussion_replies p ON p.topic=r.topic AND p.id=r.parent WHERE r.topic=? AND r.id=?${includeHidden ? '' : ' AND ' + visibleReply('r')}`).get(topicId, replyId); if (!row) throw missing(); return row as Row;
}
export function applyDiscussionGovernance(db: DatabaseSync, space: string, actor: DiscussionActor, topic: Row, category: Row, command: GovernanceCommand, revision: number, now: string) {
  if (command.action === 'moderate-topic') {
    if (!actor.admin && topic.hidden === 1) throw missing();
    if (command.field !== 'closed' && !actor.admin || command.field === 'closed' && !actor.admin && topic.author !== actor.id) throw denied();
    if (!actor.admin) { if (topic.hidden === 1) throw missing(); if (category.archived === 1) throw new PortalError(409, 'DISCUSSION_CATEGORY_ARCHIVED', '归档分类仅可读取。'); }
    if (Boolean(topic[command.field]) === command.value) throw noop();
    if (command.value && command.field === 'pinned' && topic.hidden === 0) checkPin(db, space, topic.id);
    if (command.field === 'hidden' && !command.value && topic.pinned === 1) checkPin(db, space, topic.id);
    // field comes only from the fixed command parser, never an arbitrary SQL identifier.
    db.prepare(`UPDATE discussion_topics SET ${command.field}=? WHERE space=? AND id=?`).run(Number(command.value), space, topic.id); return;
  }
  if (command.action === 'moderate-reply') {
    if (!actor.admin) throw denied(); const r = governanceReply(db, topic.id, command.replyId, true); if (Boolean(r.hidden) === command.hidden) throw noop();
    db.prepare('UPDATE discussion_replies SET hidden=? WHERE topic=? AND id=?').run(Number(command.hidden), topic.id, r.id);
    if (command.hidden) db.prepare('DELETE FROM discussion_answers WHERE topic=? AND reply=?').run(topic.id, r.id); return;
  }
  mutableDiscussion(topic, category);
  const isTopic = command.action === 'edit-topic' || command.action === 'restore-topic', kind = isTopic ? 'topic' : 'reply';
  const row = isTopic ? topic : governanceReply(db, topic.id, command.replyId, false);
  if (row.author !== actor.id || isTopic && category.kind === 'announcement' && !actor.write && !actor.admin) throw denied();
  let title = command.action === 'edit-topic' ? command.title ?? row.title : isTopic ? row.title : null, body = 'body' in command ? command.body ?? row.body : row.body;
  if (command.action === 'restore-topic' || command.action === 'restore-reply') {
    // Check current visibility, mutability and authorship before historical existence.
    const past = db.prepare('SELECT title,body FROM discussion_history WHERE space=? AND topic=? AND kind=? AND target=? AND version=?').get(space, topic.id, kind, row.id, command.version);
    if (!past) throw missing(); title = past.title; body = past.body;
  }
  if (body === row.body && (!isTopic || title === row.title)) throw noop();
  if (Number(db.prepare('SELECT count(*) n FROM discussion_history WHERE kind=? AND target=?').get(kind, row.id)!.n) >= 50) throw limit();
  const bytes = Number(db.prepare('SELECT COALESCE(sum(length(CAST(body AS BLOB))+COALESCE(length(CAST(title AS BLOB)),0)),0) n FROM discussion_history WHERE space=?').get(space)!.n);
  if (bytes + Buffer.byteLength(row.body) + (kind === 'topic' ? Buffer.byteLength(row.title) : 0) > 32 * 1024 * 1024) throw limit();
  db.prepare('INSERT INTO discussion_history VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(kind, row.id, row.content_version, space, topic.id, kind === 'reply' ? row.id : null, kind === 'topic' ? row.title : null, row.body, actor.id, actor.login, now, revision);
  if (isTopic) db.prepare('UPDATE discussion_topics SET title=?,body=?,content_version=content_version+1 WHERE space=? AND id=?').run(title, body, space, topic.id);
  else db.prepare('UPDATE discussion_replies SET body=?,content_version=content_version+1 WHERE topic=? AND id=?').run(body, topic.id, row.id);
}
function checkPin(db: DatabaseSync, space: string, id: string) { if (Number(db.prepare('SELECT count(*) n FROM discussion_topics WHERE space=? AND pinned=1 AND hidden=0 AND id<>?').get(space, id)!.n) >= 5) throw limit(); }
