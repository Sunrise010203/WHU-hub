import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { DiscussionTag } from '../shared/independent-discussions';
import type { DiscussionActor } from './independent-discussions';
import { missing, PortalError } from './domain';
import { mutableDiscussion } from './discussions-governance';

export type TagCommand =
  { action: 'tag-create'; name: string; color: string } |
  { action: 'tag-edit'; tagId: string; name: string; color: string } |
  { action: 'tag-state'; tagId: string; archived: boolean } |
  { action: 'topic-tags'; topicId: string; tagIds: string[] };
export const isTagAction = (action: string): action is TagCommand['action'] => ['tag-create', 'tag-edit', 'tag-state', 'topic-tags'].includes(action);
export const tagsDisabled = () => new PortalError(503, 'DISCUSSIONS_TAGS_DISABLED', '独立讨论标签管理和标签筛选未开放；已有标签仍保留。');
const denied = () => new PortalError(403, 'DISCUSSIONS_PERMISSION', '当前身份没有此讨论操作的权限。');
const noop = () => new PortalError(422, 'DISCUSSIONS_NO_CHANGE', '请求未改变当前标签或帖子标签集合。');

// Caller owns the single offline migration transaction. Never applied implicitly to an existing database.
export function upgradeDiscussionTags(db: DatabaseSync) {
  db.exec(`CREATE TABLE discussion_tags(id TEXT PRIMARY KEY,space TEXT NOT NULL REFERENCES discussion_spaces(id),name TEXT NOT NULL,name_key TEXT NOT NULL,color TEXT NOT NULL,archived INTEGER NOT NULL CHECK(archived IN(0,1)),UNIQUE(space,id),UNIQUE(space,name_key));
    CREATE TABLE discussion_topic_tags(space TEXT NOT NULL,topic TEXT NOT NULL,tag TEXT NOT NULL,PRIMARY KEY(topic,tag),FOREIGN KEY(space,topic) REFERENCES discussion_topics(space,id),FOREIGN KEY(space,tag) REFERENCES discussion_tags(space,id));
    UPDATE discussion_origin SET version=3 WHERE id=1;`);
}
export function readDiscussionTags(db: DatabaseSync, space: string, topicId?: string): DiscussionTag[] {
  return db.prepare('SELECT t.* FROM discussion_tags t' + (topicId === undefined ? ' WHERE t.space=?' : ' JOIN discussion_topic_tags b ON b.space=t.space AND b.tag=t.id WHERE t.space=? AND b.topic=?') + ' ORDER BY t.name_key,t.id').all(...(topicId === undefined ? [space] : [space, topicId])).map(r => ({ id: String(r.id), name: String(r.name), color: String(r.color), archived: r.archived === 1 }));
}
// Caller owns BEGIN IMMEDIATE and shared space revision CAS.
export function applyDiscussionTags(db: DatabaseSync, space: string, actor: DiscussionActor, command: TagCommand) {
  if (command.action === 'topic-tags') {
    const topic = db.prepare('SELECT t.*,c.kind,c.archived category_archived FROM discussion_topics t JOIN discussion_categories c ON c.space=t.space AND c.id=t.category WHERE t.space=? AND t.id=?').get(space, command.topicId);
    if (!topic) throw missing(); mutableDiscussion(topic, { archived: topic.category_archived });
    if (!actor.admin && (topic.author !== actor.id || topic.kind === 'announcement' && !actor.write)) throw denied();
    const prior = readDiscussionTags(db, space, command.topicId).map(t => t.id);
    for (const id of command.tagIds) {
      const tag = db.prepare('SELECT archived FROM discussion_tags WHERE space=? AND id=?').get(space, id); if (!tag) throw missing();
      if (tag.archived === 1 && !prior.includes(id)) throw new PortalError(409, 'DISCUSSION_TAG_ARCHIVED', '归档标签只能保留已有绑定或移除，请先明确恢复标签再新绑定。');
    }
    if (prior.sort().join(',') === [...command.tagIds].sort().join(',')) throw noop();
    db.prepare('DELETE FROM discussion_topic_tags WHERE space=? AND topic=?').run(space, command.topicId);
    for (const id of command.tagIds) db.prepare('INSERT INTO discussion_topic_tags VALUES(?,?,?)').run(space, command.topicId, id);
    return { topicId: command.topicId };
  }
  if (!actor.admin) throw denied();
  const current = command.action === 'tag-create' ? undefined : db.prepare('SELECT * FROM discussion_tags WHERE space=? AND id=?').get(space, command.tagId);
  if (command.action !== 'tag-create' && !current) throw missing();
  if (command.action === 'tag-state') {
    if (Boolean(current!.archived) === command.archived) throw noop();
    db.prepare('UPDATE discussion_tags SET archived=? WHERE space=? AND id=?').run(Number(command.archived), space, command.tagId); return { tagId: command.tagId };
  }
  if (current?.name === command.name && current?.color === command.color) throw noop();
  if (db.prepare('SELECT id FROM discussion_tags WHERE space=? AND name_key=? AND id<>?').get(space, command.name.toLowerCase(), current?.id ?? '')) throw new PortalError(409, 'DISCUSSIONS_CHANGED', '标签名称或讨论版本已变化，请重新读取。');
  if (command.action === 'tag-create') {
    if (Number(db.prepare('SELECT count(*) n FROM discussion_tags WHERE space=?').get(space)!.n) >= 100) throw new PortalError(413, 'DISCUSSIONS_LIMIT', '每仓库最多100个标签，归档标签仍计入容量。');
    const tagId = randomUUID(); db.prepare('INSERT INTO discussion_tags VALUES(?,?,?,?,?,0)').run(tagId, space, command.name, command.name.toLowerCase(), command.color); return { tagId };
  }
  db.prepare('UPDATE discussion_tags SET name=?,name_key=?,color=? WHERE space=? AND id=?').run(command.name, command.name.toLowerCase(), command.color, space, command.tagId); return { tagId: command.tagId };
}
