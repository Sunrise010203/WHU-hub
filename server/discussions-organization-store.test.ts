import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { IndependentDiscussions, discussionCommand, type DiscussionCommand, type DiscussionActor } from './independent-discussions';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-11-16T00:00:00.000Z' };
const admin: DiscussionActor = { id: 1, login: 'owner', write: true, admin: true }, reader: DiscussionActor = { id: 2, login: 'reader', write: false, admin: false };
const code = (c: string) => (e: any) => e.code === c;
function setup(t: { after(f: () => void): void }, file = ':memory:', governance = true) {
  const db = new IndependentDiscussions(file, origin, governance); t.after(() => db.close());
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, actor = admin, s = scope) => db.change(s, actor, discussionCommand(action, { revision: db.revision(s), ...body }, target));
  send('settings', { enabled: true }); const c = send('category', { name: 'Q&A', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'Original title', body: 'ORIGINAL\r\n正文\r\n' }, undefined, reader);
  return { db, send, topicId: p.topicId!, categoryId: c.categoryId! };
}
function temporary() { const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussion-organization-test-')); return { file: path.join(dir, 'discussions.sqlite'), cleanup: () => { if (path.dirname(path.resolve(dir)) !== base) throw Error('Unsafe cleanup'); rmSync(dir, { recursive: true }); } }; }

test('rename preserves category id kind archived ordering topic content versions and exact history', t => {
  const f = setup(t); f.send('edit-topic', { body: 'EDITED' }, f.topicId, reader); f.send('archive', {}, f.categoryId);
  const before = f.db.detail(scope, f.topicId, 1), h = f.db.history(scope, reader, f.topicId, null, 1), order = f.db.catalog(scope, 1).categories.map(c => c.id);
  f.send('rename-category', { name: '  新分类  ' }, f.categoryId); const after = f.db.detail(scope, f.topicId, 1);
  assert.deepEqual(after.topic, before.topic); assert.deepEqual(after.category, { ...before.category, name: '新分类' }); assert.equal(after.revision, before.revision + 1); assert.deepEqual(f.db.history(scope, reader, f.topicId, null, 1).versions, h.versions); assert.deepEqual(f.db.catalog(scope, 1).categories.map(c => c.id), order);
});

test('rename uniqueness includes archived categories, permits own case-only change and rejects exact no-op', t => {
  const f = setup(t), c = f.send('category', { name: 'Other', kind: 'conversation' }); f.send('archive', {}, c.categoryId);
  const revision = f.db.revision(scope); assert.throws(() => f.send('rename-category', { name: ' OTHER ' }, f.categoryId), code('DISCUSSIONS_CHANGED')); assert.throws(() => f.send('rename-category', { name: 'Q&A' }, f.categoryId), code('DISCUSSIONS_NO_CHANGE')); assert.equal(f.db.revision(scope), revision);
  f.send('rename-category', { name: 'q&a' }, f.categoryId); assert.equal(f.db.detail(scope, f.topicId, 1).category.name, 'q&a');
  assert.throws(() => f.send('category', { name: 'Q&A', kind: 'question' }), code('DISCUSSIONS_CHANGED'));
});

for (const from of ['question', 'conversation', 'announcement'] as const) for (const to of ['question', 'conversation', 'announcement'] as const) test('moves ' + from + ' to ' + to + ' without converting content or losing independent references', t => {
  const f = setup(t), a = f.send('category', { name: 'Source', kind: from }), b = f.send('category', { name: 'Destination', kind: to });
  const p = f.send('topic', { categoryId: a.categoryId, title: 'Original source', body: 'CRLF\r\n' }), r = f.send('reply', { parentId: null, body: 'Root' }, p.topicId), child = f.send('reply', { parentId: r.replyId, body: 'Child' }, p.topicId);
  f.send('edit-topic', { body: 'Edited\r\n' }, p.topicId); if (from === 'question') f.send('answer', { replyId: r.replyId }, p.topicId);
  const before = f.db.detail(scope, p.topicId!, 1), h = f.db.history(scope, admin, p.topicId!, null, 1), clear = from === 'question' && to !== 'question';
  f.send('move-topic', { categoryId: b.categoryId, clearAnswer: clear }, p.topicId);
  const after = f.db.detail(scope, p.topicId!, 1); assert.deepEqual(after.topic, { ...before.topic, categoryId: b.categoryId, answerId: clear ? null : before.topic.answerId }); assert.deepEqual(after.replies, before.replies); assert.equal(after.replies.items[1].id, child.replyId); assert.deepEqual(after.acceptedAnswer, clear ? null : before.acceptedAnswer); assert.deepEqual(f.db.history(scope, admin, p.topicId!, null, 1).versions, h.versions);
});

test('clearAnswer is exact state confirmation, not permission to discard unrelated relationships', t => {
  const f = setup(t), general = f.send('category', { name: 'General', kind: 'conversation' }), question = f.send('category', { name: 'More questions', kind: 'question' });
  const revision = f.db.revision(scope); assert.throws(() => f.send('move-topic', { categoryId: general.categoryId, clearAnswer: true }, f.topicId), code('DISCUSSIONS_ANSWER_CONFIRMATION_REQUIRED')); assert.equal(f.db.revision(scope), revision);
  const r = f.send('reply', { parentId: null, body: 'answer' }, f.topicId); f.send('answer', { replyId: r.replyId }, f.topicId);
  for (const [categoryId, clearAnswer] of [[general.categoryId, false], [question.categoryId, true]] as const) assert.throws(() => f.send('move-topic', { categoryId, clearAnswer }, f.topicId), code('DISCUSSIONS_ANSWER_CONFIRMATION_REQUIRED'));
  f.send('move-topic', { categoryId: general.categoryId, clearAnswer: true }, f.topicId); f.send('move-topic', { categoryId: question.categoryId, clearAnswer: false }, f.topicId); assert.equal(f.db.detail(scope, f.topicId, 1).acceptedAnswer, null);
});

test('admin moves hidden locked closed topic out of archived source without exposing or unlocking it; archived target rejects', t => {
  const f = setup(t), c = f.send('category', { name: 'Target', kind: 'question' });
  for (const field of ['pinned', 'locked', 'closed', 'hidden']) f.send('moderate-topic', { field, value: true }, f.topicId);
  f.send('archive', {}, f.categoryId); f.send('archive', {}, c.categoryId); const before = f.db.detail(scope, f.topicId, 1, true);
  assert.throws(() => f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId), code('DISCUSSION_CATEGORY_ARCHIVED')); assert.deepEqual(f.db.detail(scope, f.topicId, 1, true), before);
  f.send('restore', {}, c.categoryId); f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId);
  assert.deepEqual(f.db.detail(scope, f.topicId, 1, true).topic.moderation, before.topic.moderation); assert.equal(f.db.catalog(scope, 1).topics.total, 0);
  f.send('moderate-topic', { field: 'hidden', value: false }, f.topicId); assert.throws(() => f.send('reply', { parentId: null, body: 'still read-only' }, f.topicId), code('DISCUSSION_READ_ONLY'));
});

test('moving into announcement applies current category author permissions and moving back restores read-author edit', t => {
  const f = setup(t), c = f.send('category', { name: 'News', kind: 'announcement' });
  f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId); assert.throws(() => f.send('edit-topic', { body: 'denied' }, f.topicId, reader), code('DISCUSSIONS_PERMISSION'));
  const r = f.send('reply', { parentId: null, body: 'reader reply' }, f.topicId, reader); f.db.change(scope, reader, discussionCommand('edit-reply', { revision: f.db.revision(scope), body: 'own reply edit' }, f.topicId, r.replyId));
  f.send('move-topic', { categoryId: f.categoryId, clearAnswer: false }, f.topicId); f.send('edit-topic', { body: 'read author edit' }, f.topicId, reader);
});

test('reader including original author cannot rename or move; stale revision and same-category have no effects', t => {
  const f = setup(t), c = f.send('category', { name: 'Other', kind: 'question' }), before = f.db.detail(scope, f.topicId, 1);
  assert.throws(() => f.send('rename-category', { name: 'denied' }, f.categoryId, reader), code('DISCUSSIONS_PERMISSION')); assert.throws(() => f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId, reader), code('DISCUSSIONS_PERMISSION'));
  assert.throws(() => f.send('move-topic', { categoryId: f.categoryId, clearAnswer: false }, f.topicId), code('DISCUSSIONS_NO_CHANGE'));
  assert.throws(() => f.send('rename-category', { revision: 0, name: 'stale' }, f.categoryId), code('DISCUSSIONS_CHANGED')); assert.deepEqual(f.db.detail(scope, f.topicId, 1), before);
});

test('cross-space category/topic IDs and recycled repo identity cannot move or rename original objects', t => {
  const f = setup(t), s = { ...scope, createdAt: '2026-11-16T00:00:01.000Z' }; f.send('settings', { enabled: true }, undefined, admin, s); const c = f.send('category', { name: 'Other scope', kind: 'question' }, undefined, admin, s);
  assert.throws(() => f.send('rename-category', { name: 'denied' }, f.categoryId, admin, s), code('NOT_FOUND')); assert.throws(() => f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId, admin, s), code('NOT_FOUND')); assert.throws(() => f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId), code('NOT_FOUND'));
  assert.equal(f.db.detail(scope, f.topicId, 1).topic.categoryId, f.categoryId);
});

test('new organization commands cannot operate on schema1 connection', t => {
  const f = setup(t, ':memory:', false); assert.throws(() => f.send('rename-category', { name: 'denied' }, f.categoryId), code('DISCUSSIONS_GOVERNANCE_DISABLED')); assert.throws(() => f.send('move-topic', { categoryId: f.categoryId, clearAnswer: false }, f.topicId), code('DISCUSSIONS_GOVERNANCE_DISABLED'));
});

test('strict rename and move parsing rejects unknown keys types unsafe text IDs and oversized names', t => {
  const f = setup(t), revision = f.db.revision(scope);
  for (const body of [{}, { name: '' }, { name: null }, { name: 'x\n' }, { name: 'x\0' }, { name: '\ud800' }, { name: 'x', kind: 'announcement' }]) assert.throws(() => discussionCommand('rename-category', { revision, ...body }, f.categoryId), code('INVALID_DISCUSSIONS_INPUT'));
  for (const name of ['x'.repeat(81), '😀'.repeat(41)]) assert.throws(() => discussionCommand('rename-category', { revision, name }, f.categoryId), code('DISCUSSIONS_LIMIT'));
  f.send('rename-category', { name: '问'.repeat(80) }, f.categoryId);
  for (const body of [{ categoryId: f.categoryId }, { categoryId: f.categoryId, clearAnswer: 'false' }, { categoryId: 'not-uuid', clearAnswer: false }, { categoryId: f.categoryId, clearAnswer: false, body: 'injected' }]) assert.throws(() => discussionCommand('move-topic', { revision, ...body }, f.topicId), code('INVALID_DISCUSSIONS_INPUT'));
});

test('two schema2 connections enforce space CAS across rename and move without adding history', t => {
  const { file, cleanup } = temporary(), f = setup(t, file), b = new IndependentDiscussions(file, origin, true); t.after(() => b.close()); t.after(cleanup); const revision = f.db.revision(scope);
  f.send('rename-category', { name: 'winner' }, f.categoryId); assert.throws(() => b.change(scope, admin, discussionCommand('move-topic', { revision, categoryId: f.categoryId, clearAnswer: false }, f.topicId)), code('DISCUSSIONS_CHANGED')); assert.equal(b.detail(scope, f.topicId, 1).category.name, 'winner'); assert.equal(b.history(scope, reader, f.topicId, null, 1).versions.total, 0);
});

test('failure after changing category but before clearing answer rolls back both and revision', t => {
  const f = setup(t), c = f.send('category', { name: 'General', kind: 'conversation' }), r = f.send('reply', { parentId: null, body: 'answer' }, f.topicId); f.send('answer', { replyId: r.replyId }, f.topicId);
  const before = f.db.detail(scope, f.topicId, 1), db = (f.db as any).db as DatabaseSync, prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => { if (sql === 'DELETE FROM discussion_answers WHERE topic=?') throw Error('simulated relation failure'); return prepare(sql); };
  try { assert.throws(() => f.send('move-topic', { categoryId: c.categoryId, clearAnswer: true }, f.topicId), /simulated relation/); } finally { db.prepare = prepare; } assert.deepEqual(f.db.detail(scope, f.topicId, 1), before);
});

test('failed revision update rolls back both category name and uniqueness key', t => {
  const f = setup(t), db = (f.db as any).db as DatabaseSync, prepare = db.prepare.bind(db), before = f.db.catalog(scope, 1);
  db.prepare = (sql: string) => { if (sql.startsWith('UPDATE discussion_spaces SET revision')) throw Error('simulated revision failure'); return prepare(sql); };
  try { assert.throws(() => f.send('rename-category', { name: 'new failed name' }, f.categoryId), /simulated revision/); } finally { db.prepare = prepare; } assert.deepEqual(f.db.catalog(scope, 1), before); f.send('category', { name: 'new failed name', kind: 'question' });
});

test('actual move COMMIT with lost acknowledgement is uncertain but category and answer transaction persists once', t => {
  const f = setup(t), c = f.send('category', { name: 'General', kind: 'conversation' }), r = f.send('reply', { parentId: null, body: 'answer' }, f.topicId); f.send('answer', { replyId: r.replyId }, f.topicId); const revision = f.db.revision(scope), db = (f.db as any).db as DatabaseSync, exec = db.exec.bind(db); let injected = false;
  db.exec = (sql: string) => { exec(sql); if (sql === 'COMMIT' && !injected) { injected = true; throw Error('lost move ack'); } };
  try { assert.throws(() => f.send('move-topic', { categoryId: c.categoryId, clearAnswer: true }, f.topicId), code('DISCUSSIONS_WRITE_UNCERTAIN')); } finally { db.exec = exec; }
  const d = f.db.detail(scope, f.topicId, 1); assert.equal(d.revision, revision + 1); assert.equal(d.topic.categoryId, c.categoryId); assert.equal(d.acceptedAnswer, null); assert.equal(d.replies.total, 1); assert.equal(d.topic.contentVersion, 1);
});
