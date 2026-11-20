import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { IndependentDiscussions, discussionCommand, type DiscussionActor, type DiscussionCommand } from './independent-discussions';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-11-16T00:00:00.000Z' };
const admin: DiscussionActor = { id: 1, login: 'owner', write: true, admin: true }, reader: DiscussionActor = { id: 2, login: 'reader', write: false, admin: false }, other = { ...reader, id: 3, login: 'other' };
const code = (c: string) => (e: any) => e.code === c;
function setup(t: { after(f: () => void): void }, file = ':memory:', governance = true) {
  const db = new IndependentDiscussions(file, origin, governance); t.after(() => db.close());
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, topic?: string, reply?: string, actor = admin, s = scope) => db.change(s, actor, discussionCommand(action, { revision: db.revision(s), ...body }, topic, reply));
  send('settings', { enabled: true }); const c = send('category', { name: 'Q&A', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'Original title', body: 'ORIGINAL\r\n正文\r\n' }, undefined, undefined, reader);
  return { db, send, topicId: p.topicId!, categoryId: c.categoryId! };
}
function temporary() {
  const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussion-governance-test-'));
  return { file: path.join(dir, 'discussions.sqlite'), cleanup: () => { if (path.dirname(path.resolve(dir)) !== base) throw Error('Unsafe cleanup'); rmSync(dir, { recursive: true }); } };
}

test('topic and accepted reply editing preserve other identities relationships and exact prior content', t => {
  const f = setup(t), reply = f.send('reply', { parentId: null, body: 'OLD-ANSWER\r\n' }, f.topicId, undefined, reader), child = f.send('reply', { parentId: reply.replyId, body: 'child' }, f.topicId);
  f.send('answer', { replyId: reply.replyId }, f.topicId, undefined, reader); const before = f.db.detail(scope, f.topicId, 1);
  f.send('edit-topic', { title: 'New title' }, f.topicId, undefined, reader); f.send('edit-reply', { body: 'NEW-ANSWER\r\n' }, f.topicId, reply.replyId, reader);
  const after = f.db.detail(scope, f.topicId, 1); assert.equal(after.topic.body, before.topic.body); assert.equal(after.topic.id, before.topic.id); assert.deepEqual(after.topic.author, before.topic.author); assert.equal(after.topic.createdAt, before.topic.createdAt); assert.equal(after.topic.categoryId, before.topic.categoryId); assert.equal(after.acceptedAnswer!.id, reply.replyId); assert.equal(after.acceptedAnswer!.body, 'NEW-ANSWER\r\n'); assert.deepEqual(after.replies.items.find(r => r.id === child.replyId), before.replies.items.find(r => r.id === child.replyId));
  const h = f.db.history(scope, reader, f.topicId, null, 1), r = f.db.history(scope, reader, f.topicId, reply.replyId!, 1); assert.equal(h.versions.items[0].title, 'Original title'); assert.equal(h.versions.items[0].body, 'ORIGINAL\r\n正文\r\n'); assert.equal(r.versions.items[0].body, 'OLD-ANSWER\r\n'); assert.equal(r.versions.items[0].title, null); assert.equal(r.currentVersion, 2); assert.equal(r.versions.items[0].replacedBy.id, reader.id);
});

test('only target author edits even if caller is admin; history belongs to author or current admin', t => {
  const f = setup(t), r = f.send('reply', { body: 'admin answer', parentId: null }, f.topicId), before = f.db.revision(scope);
  for (const actor of [admin, other]) assert.throws(() => f.send('edit-topic', { body: 'denied' }, f.topicId, undefined, actor), code('DISCUSSIONS_PERMISSION'));
  assert.throws(() => f.send('edit-reply', { body: 'denied' }, f.topicId, r.replyId, reader), code('DISCUSSIONS_PERMISSION'));
  assert.throws(() => f.db.history(scope, other, f.topicId, null, 1), code('DISCUSSIONS_PERMISSION')); assert.throws(() => f.db.history(scope, reader, f.topicId, r.replyId!, 1), code('DISCUSSIONS_PERMISSION'));
  assert.equal(f.db.history(scope, admin, f.topicId, null, 1).versions.total, 0); assert.equal(f.db.revision(scope), before);
});

test('no-op content or moderation has zero revision and history growth', t => {
  const f = setup(t), before = f.db.revision(scope);
  for (const body of [{ title: 'Original title' }, { body: 'ORIGINAL\r\n正文\r\n' }, { title: 'Original title', body: 'ORIGINAL\r\n正文\r\n' }]) assert.throws(() => f.send('edit-topic', body, f.topicId, undefined, reader), code('DISCUSSIONS_NO_CHANGE'));
  assert.throws(() => f.send('moderate-topic', { field: 'locked', value: false }, f.topicId), code('DISCUSSIONS_NO_CHANGE')); assert.equal(f.db.revision(scope), before); assert.equal(f.db.history(scope, reader, f.topicId, null, 1).versions.total, 0);
});

for (const field of ['locked', 'closed'] as const) test(field + ' applies to all old reply/answer and new content write paths, including admin', t => {
  const f = setup(t), r = f.send('reply', { parentId: null, body: 'old reply' }, f.topicId, undefined, reader); f.send('moderate-topic', { field, value: true }, f.topicId); const before = f.db.revision(scope);
  for (const actor of [reader, admin]) {
    assert.throws(() => f.send('reply', { parentId: null, body: 'denied' }, f.topicId, undefined, actor), code('DISCUSSION_READ_ONLY'));
    assert.throws(() => f.send('answer', { replyId: r.replyId }, f.topicId, undefined, actor), code('DISCUSSION_READ_ONLY'));
    assert.throws(() => f.send('edit-topic', { body: 'denied' }, f.topicId, undefined, actor), code('DISCUSSION_READ_ONLY'));
    assert.throws(() => f.send('edit-reply', { body: 'denied' }, f.topicId, r.replyId, actor), code('DISCUSSION_READ_ONLY'));
  }
  assert.equal(f.db.revision(scope), before); assert.equal(f.db.detail(scope, f.topicId, 1).topic.body, 'ORIGINAL\r\n正文\r\n'); f.send('moderate-topic', { field, value: false }, f.topicId); f.send('edit-topic', { body: 'after explicit reopen/unlock' }, f.topicId, undefined, reader);
});

test('author may close/reopen but cannot pin lock hide or restore; archived category permits admin moderation not content', t => {
  const f = setup(t);
  for (const field of ['pinned', 'locked', 'hidden']) assert.throws(() => f.send('moderate-topic', { field, value: true }, f.topicId, undefined, reader), code('DISCUSSIONS_PERMISSION'));
  assert.throws(() => f.send('moderate-topic', { field: 'closed', value: true }, f.topicId, undefined, other), code('DISCUSSIONS_PERMISSION'));
  f.send('moderate-topic', { field: 'closed', value: true }, f.topicId, undefined, reader); f.send('moderate-topic', { field: 'closed', value: false }, f.topicId, undefined, reader);
  f.send('archive', {}, f.categoryId); assert.throws(() => f.send('edit-topic', { body: 'denied' }, f.topicId, undefined, reader), code('DISCUSSION_CATEGORY_ARCHIVED')); assert.throws(() => f.send('moderate-topic', { field: 'closed', value: true }, f.topicId, undefined, reader), code('DISCUSSION_CATEGORY_ARCHIVED'));
  f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId); assert.throws(() => f.db.detail(scope, f.topicId, 1), code('NOT_FOUND')); f.send('moderate-topic', { field: 'hidden', value: false }, f.topicId);
});

test('hidden topic vanishes from normal admin/author reads but explicit admin moderation can inspect history', t => {
  const f = setup(t); f.send('edit-topic', { body: 'edited' }, f.topicId, undefined, reader); f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId);
  assert.equal(f.db.catalog(scope, 1).topics.total, 0); assert.throws(() => f.db.detail(scope, f.topicId, 1), code('NOT_FOUND'));
  for (const actor of [reader, admin]) assert.throws(() => f.db.history(scope, actor, f.topicId, null, 1), code('NOT_FOUND'));
  assert.throws(() => f.db.history(scope, reader, f.topicId, null, 1, true), code('DISCUSSIONS_PERMISSION')); assert.equal(f.db.history(scope, admin, f.topicId, null, 1, true).versions.items[0].body, 'ORIGINAL\r\n正文\r\n');
  assert.equal(f.db.detail(scope, f.topicId, 1, true).topic.moderation!.hidden, true); f.send('moderate-topic', { field: 'hidden', value: false }, f.topicId); assert.equal(f.db.detail(scope, f.topicId, 1).topic.body, 'edited');
});

test('hidden parent suppresses child count/page/history and basic write targets; restore never auto-accepts', t => {
  const f = setup(t), root = f.send('reply', { parentId: null, body: 'root' }, f.topicId, undefined, reader), child = f.send('reply', { parentId: root.replyId, body: 'child' }, f.topicId, undefined, reader);
  f.send('edit-reply', { body: 'child edited' }, f.topicId, child.replyId, reader); f.send('answer', { replyId: root.replyId }, f.topicId, undefined, reader); f.send('moderate-reply', { hidden: true }, f.topicId, root.replyId);
  const d = f.db.detail(scope, f.topicId, 1); assert.equal(d.replies.total, 0); assert.equal(d.topic.replyCount, 0); assert.equal(d.acceptedAnswer, null); assert.equal(f.db.catalog(scope, 1).topics.items[0].answerId, null);
  assert.throws(() => f.db.history(scope, reader, f.topicId, child.replyId!, 1), code('NOT_FOUND'));
  assert.throws(() => f.send('edit-reply', { body: 'denied' }, f.topicId, child.replyId, reader), code('NOT_FOUND'));
  assert.throws(() => f.send('reply', { parentId: root.replyId, body: 'denied' }, f.topicId, undefined, reader), code('NOT_FOUND'));
  assert.throws(() => f.send('answer', { replyId: root.replyId }, f.topicId, undefined, reader), code('NOT_FOUND'));
  const mod = f.db.detail(scope, f.topicId, 1, true); assert.equal(mod.replies.total, 2); assert.equal(mod.replies.items[1].parentHidden, true); assert.equal(f.db.history(scope, admin, f.topicId, child.replyId!, 1, true).versions.total, 1);
  f.send('moderate-reply', { hidden: false }, f.topicId, root.replyId); assert.equal(f.db.detail(scope, f.topicId, 1).replies.total, 2); assert.equal(f.db.detail(scope, f.topicId, 1).acceptedAnswer, null);
});

test('visible pin limit is atomic even when restoring a hidden pinned topic and order is stable', t => {
  const f = setup(t), ids = [f.topicId]; for (let i = 0; i < 5; i++) ids.push(f.send('topic', { categoryId: f.categoryId, title: 'topic' + i, body: 'x' }).topicId!);
  for (const id of ids.slice(0, 5)) f.send('moderate-topic', { field: 'pinned', value: true }, id); const before = f.db.revision(scope);
  assert.throws(() => f.send('moderate-topic', { field: 'pinned', value: true }, ids[5]), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), before);
  f.send('moderate-topic', { field: 'hidden', value: true }, ids[0]); f.send('moderate-topic', { field: 'pinned', value: true }, ids[5]);
  assert.throws(() => f.send('moderate-topic', { field: 'hidden', value: false }, ids[0]), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.catalog(scope, 1).topics.total, 5);
  f.send('moderate-topic', { field: 'pinned', value: false }, ids[5]); f.send('moderate-topic', { field: 'hidden', value: false }, ids[0]); assert.deepEqual(f.db.catalog(scope, 1).topics.items.map(r => r.id), ids);
});

test('history has complete descending pagination and fifty-version cap without truncation or partial update', t => {
  const f = setup(t); for (let i = 1; i <= 50; i++) f.send('edit-topic', { body: 'version ' + (i + 1) }, f.topicId, undefined, reader);
  const before = f.db.revision(scope), h = f.db.history(scope, reader, f.topicId, null, 1), page = f.db.history(scope, reader, f.topicId, null, 3);
  assert.equal(h.currentVersion, 51); assert.equal(h.versions.total, 50); assert.deepEqual(h.versions.items.map(r => r.version), Array.from({ length: 20 }, (_, i) => 50 - i)); assert.equal(page.versions.items.length, 10); assert.equal(page.versions.items[9].body, 'ORIGINAL\r\n正文\r\n');
  assert.throws(() => f.send('edit-topic', { body: 'must not overwrite' }, f.topicId, undefined, reader), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), before); assert.equal(f.db.detail(scope, f.topicId, 1).topic.body, 'version 51');
});

test('cross-space recycled identity and cross-topic reply IDs cannot edit moderate or read history', t => {
  const f = setup(t), r = f.send('reply', { body: 'root', parentId: null }, f.topicId), p = f.send('topic', { categoryId: f.categoryId, title: 'Other', body: 'x' });
  for (const action of ['edit-reply', 'moderate-reply'] as const) assert.throws(() => f.send(action, action === 'edit-reply' ? { body: 'denied' } : { hidden: true }, p.topicId, r.replyId), code('NOT_FOUND'));
  const otherScope = { ...scope, createdAt: '2026-11-16T00:00:01.000Z' }; f.send('settings', { enabled: true }, undefined, undefined, admin, otherScope);
  assert.throws(() => f.send('edit-topic', { body: 'denied' }, f.topicId, undefined, admin, otherScope), code('NOT_FOUND')); assert.throws(() => f.db.history(otherScope, admin, f.topicId, null, 1, true), code('NOT_FOUND'));
});

test('explicit v1 upgrade preserves all old rows; new-code v1 reader connection fails closed after upgrade', t => {
  const { file, cleanup } = temporary(), f = setup(t, file, false); const before = f.db.detail(scope, f.topicId, 1);
  assert.throws(() => new IndependentDiscussions(file, origin, true), /explicit DISCUSSIONS_SCHEMA_UPGRADE_ENABLED/);
  const upgraded = new IndependentDiscussions(file, origin, true, true); t.after(() => upgraded.close()); t.after(cleanup);
  const d = upgraded.detail(scope, f.topicId, 1); for (const k of ['id', 'categoryId', 'title', 'body', 'author', 'createdAt', 'replyCount', 'answerId'] as const) assert.deepEqual(d.topic[k], before.topic[k]); assert.equal(d.revision, before.revision); assert.equal(d.topic.contentVersion, 1); assert.equal(upgraded.history(scope, reader, f.topicId, null, 1).versions.total, 0);
  assert.throws(() => f.db.catalog(scope, 1), code('DISCUSSIONS_GOVERNANCE_DISABLED')); assert.throws(() => f.db.revision(scope), code('DISCUSSIONS_GOVERNANCE_DISABLED'));
  assert.throws(() => f.db.change(scope, reader, discussionCommand('reply', { revision: before.revision, parentId: null, body: 'must not bypass' }, f.topicId)), code('DISCUSSIONS_GOVERNANCE_DISABLED'));
});

test('migration failure rolls back previous ALTER columns version and history table without touching original rows', t => {
  const { file, cleanup } = temporary(), f = setup(t, file, false); t.after(cleanup); const before = f.db.detail(scope, f.topicId, 1), original = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function(sql: string) { if (sql.startsWith('ALTER TABLE discussion_topics ADD COLUMN closed')) throw Error('simulated migration disk failure'); return original.call(this, sql); };
  try { assert.throws(() => new IndependentDiscussions(file, origin, true, true), /simulated migration/); } finally { DatabaseSync.prototype.exec = original; }
  assert.deepEqual(f.db.detail(scope, f.topicId, 1), before); const db = new DatabaseSync(file, { readOnly: true }); try { assert.equal(db.prepare('SELECT version FROM discussion_origin').get()!.version, 1); assert.ok(!db.prepare('PRAGMA table_info(discussion_topics)').all().some(r => r.name === 'pinned')); assert.ok(!db.prepare("SELECT name FROM sqlite_master WHERE name='discussion_history'").get()); } finally { db.close(); }
});

test('v2 flag-off never falls back to unfiltered data; offline backup/reopen retains prior content and hidden state', t => {
  const { file, cleanup } = temporary(), f = setup(t, file); f.send('edit-topic', { body: 'edited' }, f.topicId, undefined, reader); f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId);
  const off = new IndependentDiscussions(file, origin); t.after(() => off.close()); t.after(cleanup);
  for (const read of [() => off.catalog(scope, 1), () => off.detail(scope, f.topicId, 1), () => off.history(scope, admin, f.topicId, null, 1, true)]) assert.throws(read, code('DISCUSSIONS_GOVERNANCE_DISABLED'));
  // VACUUM INTO is SQLite's consistent online snapshot, not a raw live main-file copy.
  const backup = file + '.backup', db = (f.db as any).db as DatabaseSync; db.prepare('VACUUM INTO ?').run(backup); const restored = new IndependentDiscussions(backup, origin, true);
  try { assert.equal(restored.detail(scope, f.topicId, 1, true).topic.body, 'edited'); assert.equal(restored.catalog(scope, 1).topics.total, 0); assert.equal(restored.history(scope, admin, f.topicId, null, 1, true).versions.items[0].body, 'ORIGINAL\r\n正文\r\n'); } finally { restored.close(); }
});

test('announcement topic edits still require current write after author downgrade but own replies only need read', t => {
  const f = setup(t), c = f.send('category', { name: 'Announcements', kind: 'announcement' }), writer = { ...reader, write: true };
  const p = f.send('topic', { categoryId: c.categoryId, title: 'Notice', body: 'Original notice' }, undefined, undefined, writer), r = f.send('reply', { body: 'reader reply', parentId: null }, p.topicId, undefined, reader);
  assert.throws(() => f.send('edit-topic', { body: 'denied' }, p.topicId, undefined, reader), code('DISCUSSIONS_PERMISSION')); f.send('edit-reply', { body: 'edited reader reply' }, p.topicId, r.replyId, reader);
});

test('strict governance input cannot select arbitrary SQL identifiers content or targets', t => {
  const f = setup(t), revision = f.db.revision(scope);
  for (const input of [{ revision }, { revision, field: 'body', value: true }, { revision, field: 'hidden=0;DROP TABLE discussion_topics;', value: true }, { revision, field: 'locked', value: 1 }, { revision, field: 'closed', value: true, title: 'injected' }]) assert.throws(() => discussionCommand('moderate-topic', input, f.topicId), code('INVALID_DISCUSSIONS_INPUT'));
  for (const input of [{ revision }, { revision, body: null }, { revision, body: '' }, { revision, title: 'x\n' }, { revision, body: '\ud800' }, { revision, body: 'x', author: other.id }]) assert.throws(() => discussionCommand('edit-topic', input, f.topicId), code('INVALID_DISCUSSIONS_INPUT'));
  for (const action of ['edit-reply', 'moderate-reply'] as const) assert.throws(() => discussionCommand(action, { revision, body: 'x', hidden: true }, f.topicId, 'not-an-id'), code('INVALID_DISCUSSIONS_INPUT'));
});

test('space-wide 32MiB history byte budget rejects before editing even below per-target fifty limit', t => {
  const f = setup(t), ids: string[] = [], old = 'x'.repeat(32768), db = (f.db as any).db as DatabaseSync;
  for (let i = 0; i < 21; i++) ids.push(f.send('topic', { categoryId: f.categoryId, title: 'x', body: old }, undefined, undefined, reader).topicId!);
  // Explicit SQL capacity fixture, not a claim that these history rows came through OAuth.
  db.exec('BEGIN IMMEDIATE'); const statement = db.prepare('INSERT INTO discussion_history VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  try { for (let i = 0; i < 1023; i++) statement.run('topic', ids[Math.floor(i / 50)], i % 50 + 1, JSON.stringify([scope.repoId, scope.createdAt]), ids[Math.floor(i / 50)], null, 'x', old, reader.id, reader.login, '2026-11-16T00:00:00.000Z', i + 1); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  const before = f.db.revision(scope); assert.equal(f.db.history(scope, reader, ids[20], null, 1).versions.total, 23);
  assert.throws(() => f.send('edit-topic', { body: 'must not replace' }, ids[20], undefined, reader), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), before); assert.equal(f.db.detail(scope, ids[20], 1).topic.body, old); assert.equal(f.db.history(scope, reader, ids[20], null, 1).versions.total, 23);
});

test('two v2 connections competing with same revision cannot lose a content update or duplicate history', t => {
  const { file, cleanup } = temporary(), f = setup(t, file), b = new IndependentDiscussions(file, origin, true); t.after(() => b.close()); t.after(cleanup);
  const body = discussionCommand('edit-topic', { revision: 3, body: 'first winner' }, f.topicId); f.db.change(scope, reader, body);
  assert.throws(() => b.change(scope, reader, discussionCommand('edit-topic', { revision: 3, body: 'stale loser' }, f.topicId)), code('DISCUSSIONS_CHANGED'));
  assert.equal(b.detail(scope, f.topicId, 1).topic.body, 'first winner'); assert.equal(b.history(scope, reader, f.topicId, null, 1).versions.total, 1);
});

test('failed hide relation update rolls back hidden bit answer removal and shared revision together', t => {
  const f = setup(t), r = f.send('reply', { body: 'answer', parentId: null }, f.topicId); f.send('answer', { replyId: r.replyId }, f.topicId); const before = f.db.detail(scope, f.topicId, 1), db = (f.db as any).db as DatabaseSync, prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => { if (sql.startsWith('DELETE FROM discussion_answers WHERE topic=? AND reply=?')) throw Error('simulated relation failure'); return prepare(sql); };
  try { assert.throws(() => f.send('moderate-reply', { hidden: true }, f.topicId, r.replyId), /simulated relation/); } finally { db.prepare = prepare; }
  assert.deepEqual(f.db.detail(scope, f.topicId, 1), before);
});

test('actual content/history COMMIT with lost acknowledgement is uncertain and preserves exactly one old version', t => {
  const f = setup(t), db = (f.db as any).db as DatabaseSync, exec = db.exec.bind(db); let injected = false;
  db.exec = (sql: string) => { exec(sql); if (sql === 'COMMIT' && !injected) { injected = true; throw Error('lost ack'); } };
  try { assert.throws(() => f.send('edit-topic', { body: 'committed new body' }, f.topicId, undefined, reader), code('DISCUSSIONS_WRITE_UNCERTAIN')); } finally { db.exec = exec; }
  assert.equal(f.db.detail(scope, f.topicId, 1).topic.body, 'committed new body'); assert.equal(f.db.history(scope, reader, f.topicId, null, 1).versions.total, 1);
});

test('upgrade COMMIT acknowledgement loss does not claim rollback; metadata and original data must be inspected before retry', t => {
  const { file, cleanup } = temporary(), f = setup(t, file, false); t.after(cleanup); const original = DatabaseSync.prototype.exec; let injected = false;
  DatabaseSync.prototype.exec = function(sql: string) { original.call(this, sql); if (sql === 'COMMIT' && !injected) { injected = true; throw Error('upgrade ack lost after commit'); } };
  try { assert.throws(() => new IndependentDiscussions(file, origin, true, true), /schema result unconfirmed/); } finally { DatabaseSync.prototype.exec = original; }
  const reopened = new IndependentDiscussions(file, origin, true); try { assert.equal(reopened.detail(scope, f.topicId, 1).topic.body, 'ORIGINAL\r\n正文\r\n'); assert.equal(reopened.detail(scope, f.topicId, 1).topic.contentVersion, 1); assert.equal(reopened.history(scope, reader, f.topicId, null, 1).versions.total, 0); } finally { reopened.close(); }
  assert.throws(() => f.db.catalog(scope, 1), code('DISCUSSIONS_GOVERNANCE_DISABLED'));
});
