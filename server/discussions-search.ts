import type { DatabaseSync } from 'node:sqlite';
import type { DiscussionCategoryKind } from '../shared/independent-discussions';
import { PortalError } from './domain';
import { visibleReply } from './discussions-governance';

export interface DiscussionSearchQuery {
  page: number; sort: 'newest' | 'oldest' | 'most-replies'; q?: string; categoryId?: string; kind?: DiscussionCategoryKind; author?: number;
  tags?: string[]; answered?: 'yes' | 'no'; locked?: boolean; closed?: boolean; pinned?: boolean; archived?: boolean;
}
export const searchDisabled = () => new PortalError(503, 'DISCUSSIONS_SEARCH_DISABLED', '独立讨论搜索未开放。');

// Caller holds one read snapshot; metadata budget and matching use identical visibility.
export function searchDiscussionRows(db: DatabaseSync, space: string, query: DiscussionSearchQuery, topicSelect: string, includeHidden: boolean) {
  const conditions = ['t.space=?', ...(includeHidden ? [] : ['t.hidden=0'])], params: (string | number)[] = [space];
  const replies = `r.topic=t.id${includeHidden ? '' : ' AND ' + visibleReply('r')}`;
  for (const [key, column] of [['categoryId', 't.category'], ['kind', 'c.kind'], ['author', 't.author'], ['locked', 't.locked'], ['closed', 't.closed'], ['pinned', 't.pinned'], ['archived', 'c.archived']] as const) {
    const value = query[key]; if (value !== undefined) { conditions.push(column + '=?'); params.push(typeof value === 'boolean' ? Number(value) : value); }
  }
  for (const tag of query.tags ?? []) { conditions.push('EXISTS(SELECT 1 FROM discussion_topic_tags b WHERE b.space=t.space AND b.topic=t.id AND b.tag=?)'); params.push(tag); }
  if (query.answered) conditions.push(`c.kind='question' AND ${query.answered === 'no' ? 'NOT ' : ''}EXISTS(SELECT 1 FROM discussion_answers a JOIN discussion_replies r ON r.topic=a.topic AND r.id=a.reply WHERE a.topic=t.id${includeHidden ? '' : ' AND ' + visibleReply('r')})`);
  const join = ' JOIN discussion_categories c ON c.space=t.space AND c.id=t.category WHERE ';
  if (query.q !== undefined) {
    const bytes = db.prepare(`SELECT COALESCE(sum(length(CAST(t.title AS BLOB))+length(CAST(t.body AS BLOB))+(SELECT COALESCE(sum(length(CAST(r.body AS BLOB))),0) FROM discussion_replies r WHERE ${replies})),0) bytes FROM discussion_topics t` + join + conditions.join(' AND ')).get(...params)!.bytes;
    if (Number(bytes) > 32 * 1024 * 1024) throw new PortalError(413, 'DISCUSSIONS_SEARCH_LIMIT', '候选可见正文超过32MiB搜索预算，请先缩小分类或作者等筛选；不会返回部分结果。');
    db.function('discussion_search_match', { deterministic: true }, (haystack, needle) => String(haystack).toLowerCase().includes(String(needle).toLowerCase()) ? 1 : 0);
    conditions.push(`(discussion_search_match(t.title,?)=1 OR discussion_search_match(t.body,?)=1 OR EXISTS(SELECT 1 FROM discussion_replies r WHERE ${replies} AND discussion_search_match(r.body,?)=1))`); params.push(query.q, query.q, query.q);
  }
  const where = join + conditions.join(' AND '), total = Number(db.prepare('SELECT count(*) total FROM discussion_topics t' + where).get(...params)!.total);
  const order = query.sort === 'oldest' ? 't.created ASC,t.rowid ASC' : query.sort === 'most-replies' ? 'reply_count DESC,t.created DESC,t.rowid DESC' : 't.created DESC,t.rowid DESC';
  return { total, rows: db.prepare(topicSelect + where + ' ORDER BY ' + order + ' LIMIT 20 OFFSET ?').all(...params, (query.page - 1) * 20) };
}
