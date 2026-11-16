import type { DatabaseSync } from 'node:sqlite';
import { missing, PortalError } from './domain';
import type { DiscussionActor } from './independent-discussions';

export type OrganizationCommand =
  { action: 'rename-category'; categoryId: string; name: string } |
  { action: 'move-topic'; topicId: string; categoryId: string; clearAnswer: boolean };
export const isOrganizationAction = (action: string): action is OrganizationCommand['action'] => action === 'rename-category' || action === 'move-topic';
export const organizationDisabled = () => new PortalError(503, 'DISCUSSIONS_ORGANIZATION_DISABLED', '独立讨论分类更名与帖子移动未开放。');
const noop = () => new PortalError(422, 'DISCUSSIONS_NO_CHANGE', '请求未改变当前分类名称或帖子分类。');

// The existing caller owns the space revision and BEGIN IMMEDIATE transaction.
export function applyDiscussionOrganization(db: DatabaseSync, space: string, actor: DiscussionActor, command: OrganizationCommand) {
  if (!actor.admin) throw new PortalError(403, 'DISCUSSIONS_PERMISSION', '当前身份没有此讨论操作的权限。');
  const category = db.prepare('SELECT * FROM discussion_categories WHERE space=? AND id=?').get(space, command.categoryId); if (!category) throw missing();
  if (command.action === 'rename-category') {
    if (category.name === command.name) throw noop();
    if (db.prepare('SELECT id FROM discussion_categories WHERE space=? AND name_key=? AND id<>?').get(space, command.name.toLowerCase(), category.id)) throw new PortalError(409, 'DISCUSSIONS_CHANGED', '讨论版本或分类名称已变化，请重新读取。');
    db.prepare('UPDATE discussion_categories SET name=?,name_key=? WHERE space=? AND id=?').run(command.name, command.name.toLowerCase(), space, category.id);
    return { categoryId: command.categoryId };
  }
  const topic = db.prepare('SELECT * FROM discussion_topics WHERE space=? AND id=?').get(space, command.topicId); if (!topic) throw missing();
  if (topic.category === category.id) throw noop();
  if (category.archived === 1) throw new PortalError(409, 'DISCUSSION_CATEGORY_ARCHIVED', '归档分类不能接收移动的主题。');
  const answer = db.prepare('SELECT reply FROM discussion_answers WHERE topic=?').get(topic.id), clear = category.kind !== 'question' && !!answer;
  if (command.clearAnswer !== clear) throw new PortalError(409, 'DISCUSSIONS_ANSWER_CONFIRMATION_REQUIRED', '请核对采纳答案；仅移出问答分类且存在采纳时才能明确确认清除。');
  db.prepare('UPDATE discussion_topics SET category=? WHERE space=? AND id=?').run(category.id, space, topic.id);
  if (clear) db.prepare('DELETE FROM discussion_answers WHERE topic=?').run(topic.id);
  return { topicId: command.topicId, categoryId: command.categoryId };
}
