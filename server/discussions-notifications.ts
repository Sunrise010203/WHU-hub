import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { DiscussionInbox, DiscussionSubscription, DiscussionWriteResult } from '../shared/independent-discussions';
import type { DiscussionActor, DiscussionCommand } from './independent-discussions';
import { missing, PortalError } from './domain';
import { visibleReply } from './discussions-governance';

export type NotificationCommand = { action: 'subscription'; topicId: string; subscribed: boolean } | { action: 'notification-read'; notificationId: string; read: boolean } | { action: 'notification-delete'; notificationIds: string[] };
export const isNotificationAction = (action: string): action is NotificationCommand['action'] => action === 'subscription' || action === 'notification-read' || action === 'notification-delete';
export const notificationsDisabled = () => new PortalError(503, 'DISCUSSIONS_NOTIFICATIONS_DISABLED', '独立讨论订阅与站内通知入口未开放；已存在的订阅和通知仍持久保留。');
const noop = () => new PortalError(422, 'DISCUSSIONS_NO_CHANGE', '请求未改变本人的订阅或通知已读状态。');
const limit = () => new PortalError(413, 'DISCUSSIONS_LIMIT', '讨论订阅或通知达到容量上限，整项操作未写入，不会丢弃通知。');

// Called only inside the caller's explicit, offline schema migration transaction.
export function upgradeDiscussionNotifications(db: DatabaseSync) {
  db.exec(`CREATE TABLE discussion_subscriptions(space TEXT NOT NULL,topic TEXT NOT NULL,actor INTEGER NOT NULL,PRIMARY KEY(space,topic,actor),FOREIGN KEY(space,topic) REFERENCES discussion_topics(space,id));
    CREATE TABLE discussion_notifications(id TEXT NOT NULL,space TEXT NOT NULL,topic TEXT NOT NULL,reply TEXT,recipient INTEGER NOT NULL,actor INTEGER NOT NULL,action TEXT NOT NULL,revision INTEGER NOT NULL,created TEXT NOT NULL,is_read INTEGER NOT NULL DEFAULT 0 CHECK(is_read IN(0,1)),PRIMARY KEY(recipient,id),UNIQUE(space,recipient,revision),FOREIGN KEY(space,topic) REFERENCES discussion_topics(space,id),FOREIGN KEY(topic,reply) REFERENCES discussion_replies(topic,id));
    CREATE INDEX discussion_notifications_inbox ON discussion_notifications(space,recipient,revision DESC,id);
    CREATE INDEX discussion_notifications_unread ON discussion_notifications(space,recipient,is_read,revision DESC,id);
    UPDATE discussion_origin SET version=4 WHERE id=1;`);
}
function visibleTopic(db: DatabaseSync, space: string, topicId: string) {
  if (!db.prepare('SELECT id FROM discussion_topics WHERE space=? AND id=? AND hidden=0').get(space, topicId)) throw missing();
}
const inboxWhere = ` FROM discussion_notifications n JOIN discussion_topics t ON t.space=n.space AND t.id=n.topic WHERE n.space=? AND n.recipient=? AND t.hidden=0 AND (n.reply IS NULL OR EXISTS(SELECT 1 FROM discussion_replies r WHERE r.topic=n.topic AND r.id=n.reply AND ${visibleReply('r')}))`;
export function readDiscussionSubscription(db: DatabaseSync, space: string, actor: DiscussionActor, topicId: string, revision: number): DiscussionSubscription {
  visibleTopic(db, space, topicId);
  return { revision, topicId, subscribed: Boolean(db.prepare('SELECT 1 FROM discussion_subscriptions WHERE space=? AND topic=? AND actor=?').get(space, topicId, actor.id)) };
}
export function readDiscussionInbox(db: DatabaseSync, space: string, actor: DiscussionActor, page: number, unread: boolean, revision: number): DiscussionInbox {
  const args = [space, actor.id], filter = unread ? ' AND n.is_read=0' : '';
  const total = Number(db.prepare('SELECT count(*) n' + inboxWhere + filter).get(...args)!.n), unreadTotal = Number(db.prepare('SELECT count(*) n' + inboxWhere + ' AND n.is_read=0').get(...args)!.n);
  const items = db.prepare('SELECT n.*' + inboxWhere + filter + ' ORDER BY n.revision DESC,n.id LIMIT 20 OFFSET ?').all(...args, (page - 1) * 20).map(r => ({ id: String(r.id), topicId: String(r.topic), replyId: r.reply === null ? null : String(r.reply), actorId: Number(r.actor), action: String(r.action), eventRevision: Number(r.revision), createdAt: String(r.created), read: r.is_read === 1 }));
  return { revision, unreadTotal, notifications: { items, total, page, pageSize: 20 } };
}
// Caller holds BEGIN IMMEDIATE, validates current actor and updates shared space revision.
export function applyDiscussionNotification(db: DatabaseSync, space: string, actor: DiscussionActor, input: NotificationCommand) {
  if (input.action === 'notification-delete') {
    const visible = db.prepare('SELECT n.id' + inboxWhere + ' AND n.id=?');
    for (const id of input.notificationIds) if (!visible.get(space, actor.id, id)) throw missing();
    const remove = db.prepare('DELETE FROM discussion_notifications WHERE space=? AND recipient=? AND id=?');
    for (const id of input.notificationIds) remove.run(space, actor.id, id);
    return { deletedNotificationIds: input.notificationIds };
  }
  if (input.action === 'subscription') {
    const current = readDiscussionSubscription(db, space, actor, input.topicId, 0);
    if (current.subscribed === input.subscribed) throw noop();
    if (input.subscribed) {
      if (Number(db.prepare('SELECT count(*) n FROM discussion_subscriptions WHERE space=? AND topic=?').get(space, input.topicId)!.n) >= 100 || Number(db.prepare('SELECT count(*) n FROM discussion_subscriptions WHERE space=?').get(space)!.n) >= 10000) throw limit();
      db.prepare('INSERT INTO discussion_subscriptions VALUES(?,?,?)').run(space, input.topicId, actor.id);
    } else db.prepare('DELETE FROM discussion_subscriptions WHERE space=? AND topic=? AND actor=?').run(space, input.topicId, actor.id);
    return { topicId: input.topicId, subscribed: input.subscribed };
  }
  const row = db.prepare('SELECT n.is_read' + inboxWhere + ' AND n.id=?').get(space, actor.id, input.notificationId);
  if (!row) throw missing(); if (Boolean(row.is_read) === input.read) throw noop();
  db.prepare('UPDATE discussion_notifications SET is_read=? WHERE space=? AND recipient=? AND id=?').run(Number(input.read), space, actor.id, input.notificationId);
  return { notificationId: input.notificationId, read: input.read };
}
// Runs BEFORE the business transaction's COMMIT, including when API controls are off.
export function recordDiscussionNotifications(db: DatabaseSync, space: string, actor: DiscussionActor, input: DiscussionCommand, result: DiscussionWriteResult, now: string) {
  if (!['reply', 'edit-topic', 'edit-reply', 'restore-topic', 'restore-reply', 'answer', 'move-topic', 'topic-tags', 'moderate-topic'].includes(input.action)) return;
  if (input.action === 'moderate-topic' && input.field === 'hidden') return;
  const topicId = result.topicId!;
  if (!db.prepare('SELECT id FROM discussion_topics WHERE space=? AND id=? AND hidden=0').get(space, topicId)) return;
  const recipients = db.prepare('SELECT actor FROM discussion_subscriptions WHERE space=? AND topic=? AND actor<>? ORDER BY actor').all(space, topicId, actor.id);
  if (!recipients.length) return;
  if (Number(db.prepare('SELECT count(*) n FROM discussion_notifications WHERE space=?').get(space)!.n) + recipients.length > 100000) throw limit();
  const replyId = input.action === 'answer' ? input.replyId : result.replyId ?? null, id = randomUUID();
  const insert = db.prepare('INSERT INTO discussion_notifications(id,space,topic,reply,recipient,actor,action,revision,created) VALUES(?,?,?,?,?,?,?,?,?)');
  for (const recipient of recipients) insert.run(id, space, topicId, replyId, recipient.actor, actor.id, input.action, result.revision, now);
}
