import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { IndependentDiscussions, discussionCommand, type DiscussionActor, type DiscussionCommand } from './independent-discussions';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-11-16T00:00:00.000Z' }, space = JSON.stringify([scope.repoId, scope.createdAt]);
const admin: DiscussionActor = { id: 1, login: 'owner', write: true, admin: true }, reader: DiscussionActor = { id: 2, login: 'reader', write: false, admin: false }, other = { ...reader, id: 3, login: 'other', write: true };
const code = (c: string) => (e: any) => e.code === c;
function setup(t: { after(f: () => void): void }, file = ':memory:', tags = true, governance = true) {
  const db = new IndependentDiscussions(file, origin, governance, false, tags); t.after(() => db.close());
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, actor = admin, s = scope, reply?: string) => db.change(s, actor, discussionCommand(action, { revision: db.revision(s), ...body }, target, reply));
  send('settings', { enabled: true }); const c = send('category', { name: 'Q&A', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'Original title', body: 'ORIGINAL\r\n正文\r\n' }, undefined, reader);
  if (governance) send('edit-topic', { body: 'EDITED' }, p.topicId, reader);
  return { db, send, topicId: p.topicId!, categoryId: c.categoryId!, sql: (db as any).db as DatabaseSync };
}
function temporary() { const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussion-tags-test-')); return { file: path.join(dir, 'discussions.sqlite'), dir, cleanup: () => { if (path.dirname(path.resolve(dir)) !== base) throw Error('Unsafe cleanup'); rmSync(dir, { recursive: true }); } }; }
const oldRows = (db: DatabaseSync) => Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers', ...(db.prepare("SELECT name FROM sqlite_master WHERE name='discussion_history'").get() ? ['history'] : [])].map(name => [name, db.prepare('SELECT * FROM discussion_' + name + ' ORDER BY rowid').all()]));

test('100 tags includes archived capacity and preserves every prior row when 101st rejects', t => {
  const f = setup(t); for (let i = 0; i < 100; i++) f.send('tag-create', { name: 'Tag ' + i, color: '123456' });
  const before = f.db.catalog(scope, 1); f.send('tag-state', { archived: true }, before.tags![0].id); const archived = f.db.catalog(scope, 1);
  assert.throws(() => f.send('tag-create', { name: 'Overflow', color: '112233' }), code('DISCUSSIONS_LIMIT')); assert.deepEqual(f.db.catalog(scope, 1), archived); assert.equal(archived.tags!.length, 100);
});

test('50 UTF16 name boundary Unicode literal case-only rename and color edits retain tag identity archive bindings and strict uniqueness', t => {
  const f = setup(t), a = f.send('tag-create', { name: '  ABC  ', color: '123456' }), b = f.send('tag-create', { name: '另'.repeat(50), color: 'abcdef' });
  f.send('topic-tags', { tagIds: [a.tagId, b.tagId] }, f.topicId, reader); f.send('tag-state', { archived: true }, a.tagId); const before = f.db.catalog(scope, 1);
  assert.throws(() => f.send('tag-create', { name: ' abc ', color: '111111' }), code('DISCUSSIONS_CHANGED')); assert.deepEqual(f.db.catalog(scope, 1), before);
  f.send('tag-edit', { name: 'abc', color: 'ffffff' }, a.tagId); const d = f.db.detail(scope, f.topicId, 1); assert.deepEqual(d.topic.tags!.find(tag => tag.id === a.tagId), { id: a.tagId, name: 'abc', color: 'ffffff', archived: true }); assert.equal(d.topic.contentVersion, 2);
});

test('ten-tag complete replacement accepts boundary rejects duplicate overflow stale and no-op permutations without history loss', t => {
  const f = setup(t), ids = Array.from({ length: 11 }, (_, i) => f.send('tag-create', { name: 'T' + i, color: '123456' }).tagId!);
  const before = f.db.detail(scope, f.topicId, 1), history = f.db.history(scope, reader, f.topicId, null, 1); f.send('topic-tags', { tagIds: ids.slice(0, 10) }, f.topicId, reader); const full = f.db.detail(scope, f.topicId, 1);
  assert.equal(full.topic.tags!.length, 10); assert.deepEqual({ ...full.topic, tags: [] }, before.topic); assert.deepEqual(f.db.history(scope, reader, f.topicId, null, 1).versions, history.versions);
  assert.throws(() => f.send('topic-tags', { tagIds: ids }, f.topicId, reader), code('INVALID_DISCUSSIONS_INPUT')); assert.throws(() => f.send('topic-tags', { tagIds: [ids[0], ids[0]] }, f.topicId, reader), code('INVALID_DISCUSSIONS_INPUT')); assert.throws(() => f.send('topic-tags', { tagIds: ids.slice(0, 10).reverse() }, f.topicId, reader), code('DISCUSSIONS_NO_CHANGE')); assert.deepEqual(f.db.detail(scope, f.topicId, 1), full);
  assert.equal(f.db.search(scope, { page: 1, sort: 'newest', tags: ids.slice(0, 10), q: 'EDITED' }).topics.total, 1);
  f.send('topic-tags', { tagIds: [] }, f.topicId, reader); assert.deepEqual(f.db.detail(scope, f.topicId, 1).topic.tags, []);
});

test('taxonomy is admin only; assignment requires target author or admin, not another writer, and current announcement author permission', t => {
  const f = setup(t), a = f.send('tag-create', { name: 'A', color: '123456' });
  for (const actor of [reader, other]) { assert.throws(() => f.send('tag-create', { name: 'Denied', color: '123456' }, undefined, actor), code('DISCUSSIONS_PERMISSION')); assert.throws(() => f.send('tag-edit', { name: 'Denied', color: '123456' }, a.tagId, actor), code('DISCUSSIONS_PERMISSION')); assert.throws(() => f.send('tag-state', { archived: true }, a.tagId, actor), code('DISCUSSIONS_PERMISSION')); }
  assert.throws(() => f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId, other), code('DISCUSSIONS_PERMISSION')); f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId, reader);
  const news = f.send('category', { name: 'News', kind: 'announcement' }); f.send('move-topic', { categoryId: news.categoryId, clearAnswer: false }, f.topicId);
  assert.throws(() => f.send('topic-tags', { tagIds: [] }, f.topicId, reader), code('DISCUSSIONS_PERMISSION')); f.send('topic-tags', { tagIds: [] }, f.topicId, { ...reader, write: true }); f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId); assert.equal(f.db.detail(scope, f.topicId, 1).topic.tags![0].id, a.tagId);
});

test('unknown and cross-space tags reject full replacement atomically and search treats them as empty without existence distinction', t => {
  const f = setup(t), a = f.send('tag-create', { name: 'A', color: '123456' }); f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId, reader);
  const s = { ...scope, repoId: 11 }; f.send('settings', { enabled: true }, undefined, admin, s); const foreign = f.send('tag-create', { name: 'A', color: '123456' }, undefined, admin, s), before = f.db.detail(scope, f.topicId, 1);
  for (const id of [randomUUID(), foreign.tagId!]) { assert.throws(() => f.send('topic-tags', { tagIds: [a.tagId, id] }, f.topicId, reader), code('NOT_FOUND')); assert.deepEqual(f.db.detail(scope, f.topicId, 1), before); assert.equal(f.db.search(scope, { page: 1, sort: 'newest', tags: [id] }).topics.total, 0); assert.throws(() => f.send('tag-state', { archived: true }, id), code('NOT_FOUND')); }
});

test('tag operations preserve accepted tree pin and history and remain across category move author restore and governance changes', t => {
  const f = setup(t), r = f.send('reply', { body: 'Answer', parentId: null }, f.topicId), child = f.send('reply', { body: 'Child', parentId: r.replyId }, f.topicId, reader); f.send('answer', { replyId: r.replyId }, f.topicId, reader); f.send('moderate-topic', { field: 'pinned', value: true }, f.topicId);
  const a = f.send('tag-create', { name: 'A', color: '123456' }), before = f.db.detail(scope, f.topicId, 1); f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId, reader); const d = f.db.detail(scope, f.topicId, 1); assert.deepEqual(d.replies, before.replies); assert.deepEqual(d.acceptedAnswer, before.acceptedAnswer); assert.equal(d.replies.items[1].id, child.replyId); assert.deepEqual({ ...d.topic, tags: [] }, before.topic);
  f.send('restore-topic', { version: 1 }, f.topicId, reader); const c = f.send('category', { name: 'Other questions', kind: 'question' }); f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId); f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId);
  assert.deepEqual(f.db.detail(scope, f.topicId, 1, true).topic.tags, d.topic.tags); assert.equal(f.db.catalog(scope, 1).topics.total, 0); assert.deepEqual(f.db.catalog(scope, 1).tags, d.topic.tags);
});

for (const point of ['DELETE FROM discussion_topic_tags', 'INSERT INTO discussion_topic_tags', 'UPDATE discussion_spaces SET revision=revision+1']) test(point + ' failure rolls back complete prior bindings and shared revision', t => {
  const f = setup(t), a = f.send('tag-create', { name: 'A', color: '123456' }), b = f.send('tag-create', { name: 'B', color: '654321' }); f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId, reader); const before = f.db.detail(scope, f.topicId, 1), prepare = f.sql.prepare.bind(f.sql);
  f.sql.prepare = sql => { if (sql.startsWith(point)) throw Error('injected tag failure'); return prepare(sql); };
  try { assert.throws(() => f.send('topic-tags', { tagIds: [b.tagId] }, f.topicId, reader), /injected tag failure/); } finally { f.sql.prepare = prepare; }
  assert.deepEqual(f.db.detail(scope, f.topicId, 1), before);
});

test('actual tag COMMIT with lost acknowledgement returns unknown but stores exactly one binding and one revision', t => {
  const f = setup(t), a = f.send('tag-create', { name: 'A', color: '123456' }), before = f.db.revision(scope), exec = f.sql.exec.bind(f.sql); let injected = false;
  f.sql.exec = sql => { exec(sql); if (sql === 'COMMIT' && !injected) { injected = true; throw Error('lost ACK'); } };
  try { assert.throws(() => f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId, reader), code('DISCUSSIONS_WRITE_UNCERTAIN')); } finally { f.sql.exec = exec; }
  assert.equal(f.db.revision(scope), before + 1); assert.equal(f.db.detail(scope, f.topicId, 1).topic.tags!.length, 1); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_topic_tags').get()!.n, 1);
});

for (const governance of [false, true]) test('explicit schema' + (governance ? '2' : '1') + ' to3 upgrade preserves every old value and rejects stale connections without implicit upgrade', t => {
  const { file, dir, cleanup } = temporary(), f = setup(t, file, false, governance), before = oldRows(f.sql), version = governance ? 2 : 1;
  assert.throws(() => new IndependentDiscussions(file, origin, true, false, true), /offline backup/); assert.equal(f.sql.prepare('SELECT version FROM discussion_origin').get()!.version, version); assert.deepEqual(oldRows(f.sql), before);
  // Checkpoint gives an actual consistent offline image in this test fixture; real deployment must stop all processes.
  f.sql.exec('PRAGMA wal_checkpoint(TRUNCATE)'); copyFileSync(file, path.join(dir, 'backup.sqlite'));
  const b = new IndependentDiscussions(file, origin, true, true, true); t.after(() => b.close()); t.after(cleanup);
  const after = oldRows((b as any).db); for (const name of Object.keys(before)) {
    if (!governance && (name === 'topics' || name === 'replies')) for (let i = 0; i < before[name].length; i++) for (const key of Object.keys(before[name][i])) assert.deepEqual(after[name][i][key], before[name][i][key]);
    else assert.deepEqual(after[name], before[name]);
  }
  assert.equal((b as any).db.prepare('SELECT version FROM discussion_origin').get()!.version, 3); assert.deepEqual(b.catalog(scope, 1).tags, []);
  assert.throws(() => f.db.catalog(scope, 1), code(governance ? 'DISCUSSIONS_SCHEMA_CHANGED' : 'DISCUSSIONS_GOVERNANCE_DISABLED')); assert.throws(() => f.db.change(scope, reader, discussionCommand('reply', { revision: 3, body: 'stale', parentId: null }, f.topicId)), code(governance ? 'DISCUSSIONS_SCHEMA_CHANGED' : 'DISCUSSIONS_GOVERNANCE_DISABLED'));
});

test('migration DDL failure rolls back schema tables metadata and all existing v2 business rows', t => {
  const { file, cleanup } = temporary(), f = setup(t, file, false), before = oldRows(f.sql), exec = DatabaseSync.prototype.exec; t.after(cleanup); let injected = false;
  DatabaseSync.prototype.exec = function(sql) { if (sql.startsWith('CREATE TABLE discussion_tags') && !injected) { injected = true; exec.call(this, sql.split('CREATE TABLE discussion_topic_tags')[0]); throw Error('partial tag DDL failure'); } return exec.call(this, sql); };
  try { assert.throws(() => new IndependentDiscussions(file, origin, true, true, true), /partial tag DDL failure/); } finally { DatabaseSync.prototype.exec = exec; }
  assert.equal(f.sql.prepare('SELECT version FROM discussion_origin').get()!.version, 2); assert.equal(f.sql.prepare("SELECT name FROM sqlite_master WHERE name='discussion_tags'").get(), undefined); assert.deepEqual(oldRows(f.sql), before);
});

test('migration actual COMMIT followed by lost ACK never claims rollback and requires schema inspection before reopen', t => {
  const { file, cleanup } = temporary(), f = setup(t, file, false), before = oldRows(f.sql), exec = DatabaseSync.prototype.exec; let injected = false;
  DatabaseSync.prototype.exec = function(sql) { exec.call(this, sql); if (sql === 'COMMIT' && !injected) { injected = true; throw Error('lost migration ACK'); } };
  try { assert.throws(() => new IndependentDiscussions(file, origin, true, true, true), /schema result unconfirmed/); } finally { DatabaseSync.prototype.exec = exec; }
  assert.equal(f.sql.prepare('SELECT version FROM discussion_origin').get()!.version, 3); assert.deepEqual(oldRows(f.sql), before); const reopened = new IndependentDiscussions(file, origin, true, false, true); t.after(() => reopened.close()); t.after(cleanup);
  assert.deepEqual(reopened.catalog(scope, 1).tags, []); assert.throws(() => f.db.catalog(scope, 1), code('DISCUSSIONS_SCHEMA_CHANGED'));
});

test('new v3 binary with tag flag off preserves metadata and old writes including moves and historical restore without allowing tag commands or queries', t => {
  const { file, cleanup } = temporary(), f = setup(t, file), a = f.send('tag-create', { name: 'A', color: '123456' }); f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId, reader); const before = f.db.detail(scope, f.topicId, 1);
  const b = new IndependentDiscussions(file, origin, true); t.after(() => b.close()); assert.deepEqual(b.detail(scope, f.topicId, 1), before);
  assert.throws(() => b.change(scope, reader, discussionCommand('topic-tags', { revision: before.revision, tagIds: [] }, f.topicId)), code('DISCUSSIONS_TAGS_DISABLED')); assert.throws(() => b.search(scope, { page: 1, sort: 'newest', tags: [a.tagId!] }), code('DISCUSSIONS_TAGS_DISABLED'));
  b.change(scope, reader, discussionCommand('restore-topic', { revision: before.revision, version: 1 }, f.topicId)); assert.deepEqual(b.detail(scope, f.topicId, 1).topic.tags, before.topic.tags); assert.deepEqual(b.search(scope, { page: 1, sort: 'newest' }).topics.items[0].tags, before.topic.tags);
  const c = f.send('category', { name: 'Flag-off destination', kind: 'question' }); b.change(scope, admin, discussionCommand('move-topic', { revision: b.revision(scope), categoryId: c.categoryId, clearAnswer: false }, f.topicId)); assert.deepEqual(b.detail(scope, f.topicId, 1).topic.tags, before.topic.tags);
  const off = new IndependentDiscussions(file, origin, false); t.after(() => off.close()); t.after(cleanup); assert.throws(() => off.catalog(scope, 1), code('DISCUSSIONS_GOVERNANCE_DISABLED'));
});

test('two connections serialize concurrent taxonomy revisions and WAL snapshot keeps tag metadata and topic projection coherent', t => {
  const { file, cleanup } = temporary(), f = setup(t, file), a = f.send('tag-create', { name: 'A', color: '123456' }); f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId, reader);
  const b = new IndependentDiscussions(file, origin, true, false, true); t.after(() => b.close()); t.after(cleanup); const revision = f.db.revision(scope), before = f.db.catalog(scope, 1), prepare = f.sql.prepare.bind(f.sql); let injected = false;
  f.sql.prepare = sql => { if (sql.startsWith('SELECT t.*,') && !injected) { injected = true; b.change(scope, admin, discussionCommand('tag-edit', { revision, name: 'B', color: 'abcdef' }, a.tagId)); } return prepare(sql); };
  try { assert.deepEqual(f.db.catalog(scope, 1), before); } finally { f.sql.prepare = prepare; }
  assert.ok(injected); const after = f.db.catalog(scope, 1); assert.equal(after.tags![0].name, 'B'); assert.equal(after.topics.items[0].tags![0].name, 'B'); assert.equal(after.revision, revision + 1);
  assert.throws(() => b.change(scope, admin, discussionCommand('tag-state', { revision, archived: true }, a.tagId)), code('DISCUSSIONS_CHANGED'));
});

test('tag metadata filter narrows before complete text budget and does not add label name to text search', t => {
  const f = setup(t), a = f.send('tag-create', { name: 'ONLY-LABEL-TERM', color: '123456' }); f.send('topic-tags', { tagIds: [a.tagId] }, f.topicId, reader);
  const id = f.send('topic', { categoryId: f.categoryId, title: 'large fixture', body: 'x'.repeat(32768) }).topicId!;
  // Explicit bounded SQL fixture: 11 large topics plus the original topic, <=100 replies each, each body <=32KiB; total searchable text exceeds32MiB.
  for (let i = 0; i < 11; i++) { const topicId = i === 0 ? id : f.send('topic', { categoryId: f.categoryId, title: 'fixture ' + i, body: 'x'.repeat(32768) }).topicId!; const stmt = f.sql.prepare('INSERT INTO discussion_replies(id,space,topic,parent,body,author,login,created) VALUES(?,?,?,NULL,?,?,?,?)'); f.sql.exec('BEGIN'); try { for (let k = 0; k < 100; k++) stmt.run(randomUUID(), space, topicId, 'x'.repeat(32768), admin.id, admin.login, scope.createdAt); f.sql.exec('COMMIT'); } catch (e) { f.sql.exec('ROLLBACK'); throw e; } }
  assert.throws(() => f.db.search(scope, { page: 1, sort: 'newest', q: 'EDITED' }), code('DISCUSSIONS_SEARCH_LIMIT'));
  assert.equal(f.db.search(scope, { page: 1, sort: 'newest', q: 'EDITED', tags: [a.tagId!] }).topics.total, 1); assert.equal(f.db.search(scope, { page: 1, sort: 'newest', q: 'ONLY-LABEL-TERM', tags: [a.tagId!] }).topics.total, 0);
});
