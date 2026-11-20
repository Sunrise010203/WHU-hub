import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { IndependentDiscussions, discussionCommand, discussionSearch, type DiscussionCommand, type DiscussionActor } from './independent-discussions';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-11-16T00:00:00.000Z' };
const admin: DiscussionActor = { id: 1, login: 'owner', write: true, admin: true }, reader: DiscussionActor = { id: 2, login: 'reader', write: false, admin: false };
const code = (c: string) => (e: any) => e.code === c;
function setup(t: { after(f: () => void): void }, file = ':memory:', governance = true) {
  const db = new IndependentDiscussions(file, origin, governance); t.after(() => db.close());
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, actor = admin, s = scope) => db.change(s, actor, discussionCommand(action, { revision: db.revision(s), ...body }, target));
  send('settings', { enabled: true }); const c = send('category', { name: 'Questions', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'ÉCOLE 中文 😀', body: 'Original-HISTORY\r\n' }, undefined, reader);
  const search = (q: Record<string, unknown> = {}, hidden = false, s = scope) => db.search(s, discussionSearch(q), hidden);
  return { db, send, search, topicId: p.topicId!, categoryId: c.categoryId!, sql: (db as any).db as DatabaseSync };
}

test('literal Unicode lowercase substring matching includes current title body and nested replies without SQL wildcard or expression syntax', t => {
  const f = setup(t); f.send('edit-topic', { body: '100% _literal_ \\ path \' OR 1=1 --\r\n正文' }, f.topicId, reader);
  const root = f.send('reply', { parentId: null, body: 'Shared needle' }, f.topicId); f.send('reply', { parentId: root.replyId, body: 'shared NEEDLE child' }, f.topicId);
  for (const q of ['école', '中文 😀', '100%', '_literal_', '\\ path', "' OR 1=1 --", 'shared needle', '正文']) { const s = f.search({ q }); assert.equal(s.topics.total, 1); assert.equal(s.topics.items.length, 1); assert.equal(Object.hasOwn(s.topics.items[0], 'body'), false); }
  for (const q of ['nonexistent%', 'anything_', 'Original-HISTORY']) assert.equal(f.search({ q }).topics.total, 0);
  assert.equal(f.search({ q: 'Original-HISTORY' }, true).topics.total, 0); assert.equal(f.db.history(scope, reader, f.topicId, null, 1).versions.total, 1);
});

test('all metadata filters combine with AND and unanswered means questions only, not conversations or announcements', t => {
  const f = setup(t), general = f.send('category', { name: 'General', kind: 'conversation' }), news = f.send('category', { name: 'News', kind: 'announcement' });
  f.send('topic', { categoryId: general.categoryId, title: 'General', body: 'x' }); f.send('topic', { categoryId: news.categoryId, title: 'News', body: 'x' }); const unanswered = f.send('topic', { categoryId: f.categoryId, title: 'Unanswered', body: 'x' });
  const r = f.send('reply', { parentId: null, body: 'answer' }, f.topicId); f.send('answer', { replyId: r.replyId }, f.topicId); f.send('moderate-topic', { field: 'pinned', value: true }, f.topicId); f.send('moderate-topic', { field: 'closed', value: true }, f.topicId);
  assert.deepEqual(f.search({ kind: 'question', categoryId: f.categoryId, author: '2', answered: 'yes', pinned: 'true', closed: 'true', locked: 'false', archived: 'false' }).topics.items.map(x => x.id), [f.topicId]);
  assert.deepEqual(f.search({ answered: 'no' }).topics.items.map(x => x.id), [unanswered.topicId]); assert.equal(f.search({ kind: 'conversation', answered: 'no' }).topics.total, 0); assert.equal(f.search({ kind: 'announcement', author: '2' }).topics.total, 0);
  f.send('archive', {}, f.categoryId); assert.equal(f.search({ archived: 'true' }).topics.total, 2); assert.equal(f.search({ archived: 'false' }).topics.total, 2);
});

test('normal hidden tree cannot affect matching totals reply counts accepted state or most-replies order while moderator includes it explicitly', t => {
  const f = setup(t), p = f.send('topic', { categoryId: f.categoryId, title: 'Other visible', body: 'public' }); f.send('reply', { parentId: null, body: 'public' }, p.topicId);
  const r = f.send('reply', { parentId: null, body: 'HIDDEN-ROOT' }, f.topicId); f.send('reply', { parentId: r.replyId, body: 'HIDDEN-CHILD' }, f.topicId); f.send('answer', { replyId: r.replyId }, f.topicId);
  f.db.change(scope, admin, discussionCommand('moderate-reply', { revision: f.db.revision(scope), hidden: true }, f.topicId, r.replyId));
  for (const q of ['HIDDEN-ROOT', 'HIDDEN-CHILD']) { assert.equal(f.search({ q }).topics.total, 0); assert.equal(f.search({ q }, true).topics.total, 1); }
  const normal = f.search({ sort: 'most-replies' }); assert.equal(normal.topics.items[0].id, p.topicId); assert.equal(normal.topics.items[1].replyCount, 0); assert.equal(normal.topics.items[1].answerId, null); assert.equal(f.search({ sort: 'most-replies' }, true).topics.items[0].id, f.topicId);
  f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId); assert.equal(f.search().topics.total, 1); assert.equal(f.search({}, true).topics.total, 2);
});

test('metadata filters and search immediately reflect moves edits archives and restored content without stale history or cache', t => {
  const f = setup(t), c = f.send('category', { name: 'General', kind: 'conversation' }); f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId);
  assert.equal(f.search({ categoryId: f.categoryId }).topics.total, 0); assert.equal(f.search({ categoryId: c.categoryId, kind: 'conversation' }).topics.total, 1);
  f.send('edit-topic', { body: 'Current replacement' }, f.topicId, reader); assert.equal(f.search({ q: 'Original-HISTORY' }, true).topics.total, 0); assert.equal(f.search({ q: 'replacement' }).topics.total, 1);
  f.send('archive', {}, c.categoryId); f.send('rename-category', { name: 'Archived renamed' }, c.categoryId); assert.equal(f.search({ categoryId: c.categoryId, archived: 'true' }).topics.total, 1);
  f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId); assert.equal(f.search({ q: 'replacement' }).topics.total, 0); f.send('moderate-topic', { field: 'hidden', value: false }, f.topicId); assert.equal(f.search({ q: 'replacement' }).topics.total, 1);
});

test('all sorts have stable ties and real multi-page totals, do not force pinned ordering, and page overflow is empty', t => {
  const f = setup(t), ids: string[] = [];
  for (let i = 0; i < 41; i++) ids.push(f.send('topic', { categoryId: f.categoryId, title: 'Page-' + i, body: 'page body' }).topicId!);
  // Timestamp tie fixture proves the documented rowid tiebreaker, not wall-clock timing.
  f.sql.prepare('UPDATE discussion_topics SET created=?').run('2026-11-16T00:00:00.000Z'); f.send('moderate-topic', { field: 'pinned', value: true }, ids[0]);
  const newest = f.search({ q: 'Page-', sort: 'newest' }), oldest = f.search({ q: 'Page-', sort: 'oldest' }); assert.equal(newest.topics.total, 41); assert.deepEqual(newest.topics.items.map(x => x.id), [...ids].reverse().slice(0, 20)); assert.deepEqual(oldest.topics.items.map(x => x.id), ids.slice(0, 20));
  assert.deepEqual(f.search({ q: 'Page-', page: '3', sort: 'oldest' }).topics.items.map(x => x.id), [ids[40]]); assert.equal(f.search({ q: 'Page-', page: '10000' }).topics.total, 41); assert.deepEqual(f.search({ q: 'Page-', page: '10000' }).topics.items, []);
  f.send('reply', { parentId: null, body: 'reply' }, ids[0]); assert.equal(f.search({ q: 'Page-', sort: 'most-replies' }).topics.items[0].id, ids[0]);
});

test('query parser strictly rejects unknown duplicate malformed and noncanonical filters while normalizing only documented text defaults', () => {
  const invalid = [{ q: '' }, { q: '  ' }, { q: 'x\n' }, { q: '\ud800' }, { q: ['a', 'b'] }, { page: ['1', '2'] }, { sort: 'relevance' }, { kind: 'issue' }, { answered: 'false' }, { author: '0' }, { author: '01' }, { author: '1e3' }, { author: '9007199254740992' }, { author: 2 }, { categoryId: '1' }, { locked: true }, { pinned: '1' }, { closed: 'False' }, { archived: '' }, { includeHidden: 'true' }, { page: '0' }, { page: '10001' }];
  for (const q of invalid) assert.throws(() => discussionSearch(q), code('INVALID_DISCUSSIONS_INPUT'));
  assert.throws(() => discussionSearch({ q: 'x'.repeat(129) }), code('DISCUSSIONS_LIMIT')); assert.deepEqual(discussionSearch({ q: '  中文  ', locked: 'false', author: '2' }), { q: '中文', page: 1, sort: 'newest', locked: false, author: 2 });
});

test('unknown and foreign category filters return empty without distinguishing existence or importing another space', t => {
  const f = setup(t), s = { ...scope, createdAt: '2026-11-16T00:00:01.000Z' }; f.send('settings', { enabled: true }, undefined, admin, s); const c = f.send('category', { name: 'Foreign', kind: 'question' }, undefined, admin, s); f.send('topic', { categoryId: c.categoryId, title: 'Foreign', body: 'PRIVATE-FOREIGN' }, undefined, admin, s);
  assert.equal(f.search({ categoryId: c.categoryId }).topics.total, 0); assert.equal(f.search({ categoryId: randomUUID() }).topics.total, 0); assert.equal(f.search({ q: 'PRIVATE-FOREIGN' }).topics.total, 0); assert.equal(f.search({ q: 'Original-HISTORY' }, false, s).topics.total, 0);
});

test('search is read-only and missing or disabled space never creates stored rows; schema1 cannot bypass governance', t => {
  const f = setup(t), tables = f.sql.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all(), changes = f.sql.prepare('SELECT total_changes() n').get()!.n, before = f.db.revision(scope);
  for (let i = 0; i < 3; i++) { f.search({ q: 'école' }); f.search({ answered: 'no' }); }
  assert.equal(f.db.revision(scope), before); assert.equal(f.sql.prepare('SELECT total_changes() n').get()!.n, changes); assert.deepEqual(f.sql.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all(), tables);
  assert.throws(() => f.search({}, false, { ...scope, repoId: 99 }), code('REPOSITORY_DISCUSSIONS_DISABLED')); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_spaces').get()!.n, 1);
  f.send('settings', { enabled: false }); assert.throws(() => f.search(), code('REPOSITORY_DISCUSSIONS_DISABLED'));
  const v1 = setup(t, ':memory:', false); assert.throws(() => v1.search(), code('DISCUSSIONS_GOVERNANCE_DISABLED'));
});

test('32MiB whole candidate text budget is inclusive, rejects plus one byte before returning even zero matches, and honors metadata/hidden scope', t => {
  const f = setup(t), ids = [f.topicId]; for (let i = 0; i < 10; i++) ids.push(f.send('topic', { categoryId: f.categoryId, title: 'x', body: 'x'.repeat(32768) }).topicId!);
  // Explicit normalized SQL capacity fixture, not OAuth/business-row provenance.
  f.sql.exec('BEGIN IMMEDIATE'); f.sql.prepare('UPDATE discussion_topics SET title=?,body=? WHERE id=?').run('x', 'x'.repeat(32768), f.topicId); const insert = f.sql.prepare('INSERT INTO discussion_replies(id,space,topic,parent,body,author,login,created) VALUES(?,?,?,NULL,?,?,?,?)'); let last = '';
  try { for (let i = 0; i < 1013; i++) { last = randomUUID(); insert.run(last, JSON.stringify([scope.repoId, scope.createdAt]), ids[Math.floor(i / 100)], 'x'.repeat(i === 1012 ? 32768 - 11 : 32768), admin.id, admin.login, scope.createdAt); } f.sql.exec('COMMIT'); } catch (e) { f.sql.exec('ROLLBACK'); throw e; }
  assert.equal(f.search({ q: 'x' }).topics.total, 11); f.sql.prepare('UPDATE discussion_replies SET body=body||? WHERE id=?').run('x', last);
  for (const q of ['x', 'definitely-no-match']) assert.throws(() => f.search({ q }), code('DISCUSSIONS_SEARCH_LIMIT'));
  assert.equal(f.search().topics.total, 11); const c = f.send('category', { name: 'Small subset', kind: 'question' }); f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, ids[10]); assert.equal(f.search({ categoryId: c.categoryId, q: 'x' }).topics.total, 1);
  f.db.change(scope, admin, discussionCommand('moderate-reply', { revision: f.db.revision(scope), hidden: true }, ids[10], last)); assert.equal(f.search({ q: 'x' }).topics.total, 11); assert.throws(() => f.search({ q: 'x' }, true), code('DISCUSSIONS_SEARCH_LIMIT'));
});

test('WAL dual connection mutation between budget and count cannot mix visibility snapshots; returned revision proves old snapshot', t => {
  const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussion-search-test-')), file = path.join(dir, 'discussions.sqlite'), f = setup(t, file), writer = new IndependentDiscussions(file, origin, true); t.after(() => writer.close()); t.after(() => { if (path.dirname(path.resolve(dir)) !== base) throw Error('Unsafe cleanup'); rmSync(dir, { recursive: true }); });
  const before = f.db.revision(scope), prepare = f.sql.prepare.bind(f.sql); let changed = false;
  f.sql.prepare = (sql: string) => { if (!changed && sql.startsWith('SELECT count(*) total FROM discussion_topics t')) { changed = true; writer.change(scope, admin, discussionCommand('moderate-topic', { revision: before, field: 'hidden', value: true }, f.topicId)); } return prepare(sql); };
  let result; try { result = f.search({ q: 'école' }); } finally { f.sql.prepare = prepare; }
  assert.equal(changed, true); assert.equal(result.revision, before); assert.equal(result.topics.total, 1); assert.equal(result.topics.items[0].id, f.topicId); assert.equal(f.db.revision(scope), before + 1); assert.equal(f.search({ q: 'école' }).topics.total, 0);
});
