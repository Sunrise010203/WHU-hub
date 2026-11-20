import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { IndependentDiscussions, discussionCommand, type DiscussionActor, type DiscussionCommand } from './independent-discussions';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-11-16T00:00:00.000Z' };
const admin: DiscussionActor = { id: 1, login: 'owner', write: true, admin: true }, reader: DiscussionActor = { id: 2, login: 'reader', write: false, admin: false }, other = { ...reader, id: 3, login: 'other' };
const code = (c: string) => (e: any) => e.code === c;
function setup(t: { after(f: () => void): void }, file = ':memory:', governance = true) {
  const db = new IndependentDiscussions(file, origin, governance); t.after(() => db.close());
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, reply?: string, actor = admin, s = scope) => db.change(s, actor, discussionCommand(action, { revision: db.revision(s), ...body }, target, reply));
  send('settings', { enabled: true }); const c = send('category', { name: 'Q&A', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'Original title', body: 'ORIGINAL\r\n正文\r\n' }, undefined, undefined, reader);
  if (governance) send('edit-topic', { body: 'EDITED' }, p.topicId, undefined, reader);
  return { db, send, topicId: p.topicId!, categoryId: c.categoryId!, sql: (db as any).db as DatabaseSync };
}
function temporary() { const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussion-history-restore-test-')); return { file: path.join(dir, 'discussions.sqlite'), cleanup: () => { if (path.dirname(path.resolve(dir)) !== base) throw Error('Unsafe cleanup'); rmSync(dir, { recursive: true }); } }; }

test('admin reads others history but cannot restore or probe version existence; reply author not topic author controls restoration', t => {
  const f = setup(t), r = f.send('reply', { body: 'owner answer', parentId: null }, f.topicId); f.send('edit-reply', { body: 'owner edited' }, f.topicId, r.replyId);
  const revision = f.db.revision(scope); assert.equal(f.db.history(scope, admin, f.topicId, null, 1).versions.total, 1);
  for (const actor of [admin, other]) for (const version of [1, 999]) assert.throws(() => f.send('restore-topic', { version }, f.topicId, undefined, actor), code('DISCUSSIONS_PERMISSION'));
  for (const version of [1, 999]) assert.throws(() => f.send('restore-reply', { version }, f.topicId, r.replyId, reader), code('DISCUSSIONS_PERMISSION'));
  assert.equal(f.db.revision(scope), revision); f.send('restore-reply', { version: 1 }, f.topicId, r.replyId); assert.equal(f.db.detail(scope, f.topicId, 1).replies.items[0].body, 'owner answer');
});

test('restoration is bound to exact repository topic kind and reply rather than a coincident version number', t => {
  const f = setup(t), p = f.send('topic', { categoryId: f.categoryId, title: 'Other', body: 'other' }, undefined, undefined, reader), r = f.send('reply', { body: 'R1', parentId: null }, f.topicId, undefined, reader), child = f.send('reply', { body: 'C1', parentId: r.replyId }, f.topicId, undefined, reader);
  f.send('edit-reply', { body: 'R2' }, f.topicId, r.replyId, reader); const revision = f.db.revision(scope);
  assert.throws(() => f.send('restore-topic', { version: 1 }, p.topicId, undefined, reader), code('NOT_FOUND'));
  assert.throws(() => f.send('restore-reply', { version: 1 }, p.topicId, r.replyId, reader), code('NOT_FOUND'));
  assert.throws(() => f.send('restore-reply', { version: 1 }, f.topicId, child.replyId, reader), code('NOT_FOUND'));
  const s = { ...scope, repoId: 11 }; f.send('settings', { enabled: true }, undefined, undefined, admin, s);
  assert.throws(() => f.send('restore-topic', { version: 1 }, f.topicId, undefined, reader, s), code('NOT_FOUND')); assert.equal(f.db.revision(scope), revision);
});

test('current announcement write permission is required for topic restoration even when old version predates a move', t => {
  const f = setup(t), c = f.send('category', { name: 'News', kind: 'announcement' }); f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId);
  assert.throws(() => f.send('restore-topic', { version: 1 }, f.topicId, undefined, reader), code('DISCUSSIONS_PERMISSION'));
  f.send('restore-topic', { version: 1 }, f.topicId, undefined, { ...reader, write: true }); assert.equal(f.db.detail(scope, f.topicId, 1).topic.body, 'ORIGINAL\r\n正文\r\n');
});

test('restoration keeps pin accepted answer child tree and topic metadata; hidden answer restoration never reaccepts automatically', t => {
  const f = setup(t), r = f.send('reply', { body: 'R1', parentId: null }, f.topicId, undefined, reader), child = f.send('reply', { body: 'C1', parentId: r.replyId }, f.topicId, undefined, reader);
  f.send('edit-reply', { body: 'R2' }, f.topicId, r.replyId, reader); f.send('edit-reply', { body: 'C2' }, f.topicId, child.replyId, reader); f.send('answer', { replyId: r.replyId }, f.topicId, undefined, reader); f.send('moderate-topic', { field: 'pinned', value: true }, f.topicId);
  const before = f.db.detail(scope, f.topicId, 1); f.send('restore-reply', { version: 1 }, f.topicId, child.replyId, reader); const after = f.db.detail(scope, f.topicId, 1); assert.deepEqual(after.topic, before.topic); assert.deepEqual(after.acceptedAnswer, before.acceptedAnswer); assert.equal(after.replies.items[1].body, 'C1');
  f.send('moderate-reply', { hidden: true }, f.topicId, r.replyId); f.send('moderate-reply', { hidden: false }, f.topicId, r.replyId); f.send('restore-reply', { version: 1 }, f.topicId, r.replyId, reader); assert.equal(f.db.detail(scope, f.topicId, 1).acceptedAnswer, null);
});

for (const kind of ['topic', 'reply'] as const) test(kind + ' restoration accepts 50th saved history but rejects 51st without deleting or overwriting older versions', t => {
  const f = setup(t), r = kind === 'reply' ? f.send('reply', { body: 'R1', parentId: null }, f.topicId, undefined, reader) : undefined;
  const edit = kind === 'topic' ? 'edit-topic' : 'edit-reply', restore = kind === 'topic' ? 'restore-topic' : 'restore-reply', replyId = r?.replyId;
  const existing = kind === 'topic' ? 1 : 0;
  for (let i = existing; i < 49; i++) f.send(edit, { body: 'version ' + i }, f.topicId, replyId, reader);
  f.send(restore, { version: 1 }, f.topicId, replyId, reader); const before = f.db.history(scope, reader, f.topicId, replyId ?? null, 1); assert.equal(before.versions.total, 50); assert.equal(before.currentVersion, 51);
  assert.throws(() => f.send(restore, { version: 49 }, f.topicId, replyId, reader), code('DISCUSSIONS_LIMIT')); assert.deepEqual(f.db.history(scope, reader, f.topicId, replyId ?? null, 1), before);
});

// Explicit SQL capacity fixtures, not OAuth-created data. Each saved title/body and per-target count remains legal.
for (const extraByte of [0, 1]) test('complete history budget ' + (extraByte ? '+1 rejects atomically' : 'exact 32MiB accepts') + ' when restoring', t => {
  const f = setup(t), space = JSON.stringify([scope.repoId, scope.createdAt]), cap = 32 * 1024 * 1024;
  const current = f.db.detail(scope, f.topicId, 1).topic, added = Buffer.byteLength(current.title) + Buffer.byteLength(current.body);
  const old = Number(f.sql.prepare('SELECT sum(length(CAST(title AS BLOB))+length(CAST(body AS BLOB))) n FROM discussion_history').get()!.n);
  let remaining = cap - added - old + extraByte, index = 0, id = '';
  f.sql.exec('BEGIN');
  try {
    while (remaining) {
      const i = index % 50; if (i === 0) id = randomUUID();
      if (i === 0) f.sql.prepare('INSERT INTO discussion_topics(id,space,category,title,body,author,login,created) VALUES(?,?,?,?,?,?,?,?)').run(id, space, f.categoryId, 'x', 'x', reader.id, reader.login, scope.createdAt);
      const bytes = Math.min(32769, remaining); assert.ok(bytes >= 2); f.sql.prepare('INSERT INTO discussion_history VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('topic', id, i + 1, space, id, null, 'x', 'x'.repeat(bytes - 1), reader.id, reader.login, scope.createdAt, i + 1);
      f.sql.prepare('UPDATE discussion_topics SET content_version=? WHERE id=?').run(i + 2, id); index++; remaining -= bytes;
    }
    f.sql.exec('COMMIT');
  } catch (e) { f.sql.exec('ROLLBACK'); throw e; }
  const before = f.db.detail(scope, f.topicId, 1), history = f.db.history(scope, reader, f.topicId, null, 1);
  if (extraByte) { assert.throws(() => f.send('restore-topic', { version: 1 }, f.topicId, undefined, reader), code('DISCUSSIONS_LIMIT')); assert.deepEqual(f.db.detail(scope, f.topicId, 1), before); assert.deepEqual(f.db.history(scope, reader, f.topicId, null, 1), history); }
  else { f.send('restore-topic', { version: 1 }, f.topicId, undefined, reader); assert.equal(f.sql.prepare('SELECT sum(length(CAST(title AS BLOB))+length(CAST(body AS BLOB))) n FROM discussion_history').get()!.n, cap); }
});

for (const point of ['INSERT INTO discussion_history', 'UPDATE discussion_topics SET title=', 'UPDATE discussion_spaces SET revision=revision+1']) test(point + ' failure rolls back both restored current and saved prior history', t => {
  const f = setup(t), before = f.db.detail(scope, f.topicId, 1), history = f.db.history(scope, reader, f.topicId, null, 1), prepare = f.sql.prepare.bind(f.sql);
  f.sql.prepare = sql => { if (sql.startsWith(point)) throw Error('injected statement failure'); return prepare(sql); };
  try { assert.throws(() => f.send('restore-topic', { version: 1 }, f.topicId, undefined, reader), /injected statement/); } finally { f.sql.prepare = prepare; }
  assert.deepEqual(f.db.detail(scope, f.topicId, 1), before); assert.deepEqual(f.db.history(scope, reader, f.topicId, null, 1), history);
});

test('actual restoration COMMIT with lost acknowledgement stays unknown and preserves one exact prior version', t => {
  const f = setup(t), exec = f.sql.exec.bind(f.sql); let injected = false;
  f.sql.exec = sql => { exec(sql); if (sql === 'COMMIT' && !injected) { injected = true; throw Error('lost acknowledgement'); } };
  try { assert.throws(() => f.send('restore-topic', { version: 1 }, f.topicId, undefined, reader), code('DISCUSSIONS_WRITE_UNCERTAIN')); } finally { f.sql.exec = exec; }
  assert.equal(f.db.detail(scope, f.topicId, 1).topic.body, 'ORIGINAL\r\n正文\r\n'); const h = f.db.history(scope, reader, f.topicId, null, 1); assert.equal(h.versions.total, 2); assert.equal(h.versions.items[0].body, 'EDITED');
});

test('two SQLite connections reject stale restore revision without losing an intervening edit or duplicating history', t => {
  const { file, cleanup } = temporary(), f = setup(t, file), second = new IndependentDiscussions(file, origin, true); t.after(() => second.close()); t.after(cleanup);
  const revision = f.db.revision(scope); f.send('edit-topic', { body: 'Concurrent edit' }, f.topicId, undefined, reader);
  assert.throws(() => second.change(scope, reader, discussionCommand('restore-topic', { revision, version: 1 }, f.topicId)), code('DISCUSSIONS_CHANGED'));
  assert.equal(second.detail(scope, f.topicId, 1).topic.body, 'Concurrent edit'); assert.equal(second.history(scope, reader, f.topicId, null, 1).versions.total, 2);
});

test('schema1 refuses restoration without implicit migration or history writes', t => {
  const f = setup(t, ':memory:', false), before = f.db.detail(scope, f.topicId, 1);
  assert.throws(() => f.send('restore-topic', { version: 1 }, f.topicId, undefined, reader), code('DISCUSSIONS_GOVERNANCE_DISABLED')); assert.deepEqual(f.db.detail(scope, f.topicId, 1), before);
});
