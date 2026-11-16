import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { IndependentDiscussions, discussionCommand, type DiscussionActor, type DiscussionCommand } from './independent-discussions';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-11-16T00:00:00.000Z' };
const admin: DiscussionActor = { id: 1, login: 'owner', write: true, admin: true }, reader: DiscussionActor = { id: 2, login: 'reader', write: false, admin: false };
const code = (expected: string) => (e: any) => e.code === expected;
function setup(t: { after(f: () => void): void }, file = ':memory:') {
  const db = new IndependentDiscussions(file, origin); t.after(() => db.close());
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, actor = admin, s = scope) => db.change(s, actor, discussionCommand(action, { revision: db.revision(s), ...body }, target));
  send('settings', { enabled: true }); const c = send('category', { name: 'Q&A', kind: 'question' });
  const p = send('topic', { categoryId: c.categoryId, title: 'Question', body: 'PRIVATE-BODY\r\n' }, undefined, reader);
  return { db, send, categoryId: c.categoryId!, topicId: p.topicId! };
}
function temporary(t: { after(f: () => void): void }) {
  const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussions-store-test-'));
  return { file: path.join(dir, 'discussions.sqlite'), cleanup: () => { if (path.dirname(path.resolve(dir)) !== base) throw Error('Unsafe cleanup path'); rmSync(dir, { recursive: true }); } };
}

test('normalized local relationships persist across reopen and independent connection CAS prevents lost updates', t => {
  const { file, cleanup } = temporary(t), f = setup(t, file), b = new IndependentDiscussions(file, origin); t.after(() => b.close()); t.after(cleanup);
  const r = f.send('reply', { body: 'Answer', parentId: null }, f.topicId, reader); f.send('answer', { replyId: r.replyId }, f.topicId, reader);
  const stale = discussionCommand('reply', { revision: 5, body: 'stale', parentId: null }, f.topicId);
  f.send('reply', { body: 'Winner', parentId: null }, f.topicId, reader);
  assert.throws(() => b.change(scope, reader, stale), code('DISCUSSIONS_CHANGED')); assert.equal(b.detail(scope, f.topicId, 1).replies.total, 2);
  const reopened = new IndependentDiscussions(file, origin); try { const d = reopened.detail(scope, f.topicId, 1); assert.equal(d.revision, 6); assert.equal(d.acceptedAnswer!.body, 'Answer'); assert.equal(d.topic.body, 'PRIVATE-BODY\r\n'); } finally { reopened.close(); }
  const sql = new DatabaseSync(file, { readOnly: true }); try { assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), []); assert.equal(sql.prepare('SELECT count(*) n FROM discussion_topics').get()!.n, 1); assert.equal(sql.prepare('SELECT count(*) n FROM discussion_answers').get()!.n, 1); assert.doesNotMatch(JSON.stringify(sql.prepare('SELECT * FROM discussion_topics').all()), /accessToken|oauthScopes|email/); } finally { sql.close(); }
});

test('question author or current admin can accept top-level answer; unrelated reader cannot', t => {
  const f = setup(t), r = f.send('reply', { body: 'answer', parentId: null }, f.topicId, admin), before = f.db.revision(scope);
  assert.throws(() => f.send('answer', { replyId: r.replyId }, f.topicId, { ...reader, id: 3, login: 'other' }), code('DISCUSSIONS_PERMISSION')); assert.equal(f.db.revision(scope), before);
  f.send('answer', { replyId: r.replyId }, f.topicId, reader); assert.equal(f.db.detail(scope, f.topicId, 1).acceptedAnswer!.id, r.replyId);
  f.send('answer', { replyId: null }, f.topicId, admin); assert.equal(f.db.detail(scope, f.topicId, 1).acceptedAnswer, null);
});

test('reply parent and accepted answer must belong to same topic and answer cannot be nested', t => {
  const f = setup(t), other = f.send('topic', { categoryId: f.categoryId, title: 'Other', body: 'Other' });
  const r = f.send('reply', { body: 'answer', parentId: null }, f.topicId), nested = f.send('reply', { body: 'follow-up', parentId: r.replyId }, f.topicId);
  const before = f.db.revision(scope);
  for (const [action, body, target, expected] of [
    ['reply', { body: 'x', parentId: nested.replyId }, f.topicId, 'INVALID_DISCUSSIONS_INPUT'],
    ['reply', { body: 'x', parentId: r.replyId }, other.topicId!, 'NOT_FOUND'],
    ['answer', { replyId: r.replyId }, other.topicId!, 'NOT_FOUND'],
    ['answer', { replyId: nested.replyId }, f.topicId, 'INVALID_DISCUSSIONS_INPUT'],
  ] as const) assert.throws(() => f.send(action, body, target), code(expected));
  assert.equal(f.db.revision(scope), before); assert.equal(f.db.detail(scope, other.topicId!, 1).replies.total, 0);
});

test('category topic reply and answer cannot cross repository or recycled creation identity', t => {
  const f = setup(t), r = f.send('reply', { body: 'answer', parentId: null }, f.topicId);
  for (const s of [{ ...scope, repoId: 11 }, { ...scope, createdAt: '2026-11-16T00:00:01.000Z' }]) {
    f.send('settings', { enabled: true }, undefined, admin, s);
    assert.throws(() => f.db.detail(s, f.topicId, 1), code('NOT_FOUND'));
    assert.throws(() => f.send('topic', { categoryId: f.categoryId, title: 'x', body: 'x' }, undefined, admin, s), code('NOT_FOUND'));
    assert.throws(() => f.send('reply', { parentId: r.replyId, body: 'x' }, f.topicId, admin, s), code('NOT_FOUND'));
    assert.throws(() => f.send('answer', { replyId: r.replyId }, f.topicId, admin, s), code('NOT_FOUND'));
    assert.equal(f.db.revision(s), 1);
  }
});

test('only questions accept answers and duplicate category names fail without revision growth', t => {
  const f = setup(t), c = f.send('category', { name: 'Conversation', kind: 'conversation' }), p = f.send('topic', { categoryId: c.categoryId, title: 'x', body: 'x' }), r = f.send('reply', { parentId: null, body: 'x' }, p.topicId), before = f.db.revision(scope);
  assert.throws(() => f.send('answer', { replyId: r.replyId }, p.topicId), code('INVALID_DISCUSSIONS_INPUT'));
  assert.throws(() => f.send('category', { name: 'conversation', kind: 'question' }), code('DISCUSSIONS_CHANGED')); assert.equal(f.db.revision(scope), before);
});

test('paginated catalog has metadata only and accepted answer remains explicit when outside reply page', t => {
  const f = setup(t); for (let i = 0; i < 22; i++) f.send('topic', { categoryId: f.categoryId, title: 'topic-' + i, body: 'PRIVATE-' + i });
  const ids: string[] = []; for (let i = 0; i < 23; i++) ids.push(f.send('reply', { parentId: null, body: 'reply-' + i }, f.topicId).replyId!);
  f.send('answer', { replyId: ids[0] }, f.topicId);
  const first = f.db.catalog(scope, 1), second = f.db.catalog(scope, 2); assert.equal(first.topics.total, 23); assert.equal(first.topics.items.length, 20); assert.equal(second.topics.items.length, 3); assert.equal(new Set([...first.topics.items, ...second.topics.items].map(r => r.id)).size, 23); assert.doesNotMatch(JSON.stringify(first), /PRIVATE|"body"/);
  const d = f.db.detail(scope, f.topicId, 2); assert.equal(d.replies.total, 23); assert.deepEqual(d.replies.items.map(r => r.id), ids.slice(20)); assert.equal(d.acceptedAnswer!.id, ids[0]); assert.equal(d.acceptedAnswer!.body, 'reply-0');
  assert.equal(f.db.detail(scope, f.topicId, 3).replies.items.length, 0);
});

test('category and per-topic reply capacities reject whole operation while retaining complete data', t => {
  const f = setup(t); for (let i = 1; i < 20; i++) f.send('category', { name: 'category' + i, kind: 'conversation' }); const before = f.db.revision(scope);
  assert.throws(() => f.send('category', { name: 'too-many', kind: 'conversation' }), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), before); assert.equal(f.db.catalog(scope, 1).categories.length, 20);
  for (let i = 0; i < 100; i++) f.send('reply', { body: 'reply' + i, parentId: null }, f.topicId); const revision = f.db.revision(scope);
  assert.throws(() => f.send('reply', { body: 'too-many', parentId: null }, f.topicId), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), revision); assert.equal(f.db.detail(scope, f.topicId, 1).replies.total, 100);
});

test('thousand-topic repository cap is enforced before insert without truncating catalog total', t => {
  const f = setup(t); for (let i = 1; i < 1000; i++) f.send('topic', { categoryId: f.categoryId, title: 't' + i, body: 'x' }); const before = f.db.revision(scope);
  assert.throws(() => f.send('topic', { categoryId: f.categoryId, title: 'last', body: 'x' }), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), before); assert.equal(f.db.catalog(scope, 50).topics.items.length, 20); assert.equal(f.db.catalog(scope, 51).topics.total, 1000); assert.equal(f.db.catalog(scope, 51).topics.items.length, 0);
});

test('malformed input is not coerced and exact UTF8 multiline boundary is preserved', t => {
  const f = setup(t), good = { revision: 3, categoryId: f.categoryId, title: 'x', body: 'x' };
  for (const body of [null, [], {}, { ...good, revision: -1 }, { ...good, revision: Number.MAX_SAFE_INTEGER }, { ...good, revision: 1.5 }, { ...good, title: '' }, { ...good, title: '\ud800' }, { ...good, body: 'x\x7f' }, { ...good, body: 'x\x01' }, { ...good, body: '  ' }, { ...good, number: 1 }]) assert.throws(() => discussionCommand('topic', body), code('INVALID_DISCUSSIONS_INPUT'));
  for (const body of [{ ...good, title: 'x'.repeat(201) }, { ...good, body: '测'.repeat(10923) }, { ...good, body: 'x'.repeat(32769) }]) assert.throws(() => discussionCommand('topic', body), code('DISCUSSIONS_LIMIT'));
  const raw = '\r\n' + 'x'.repeat(32764) + '\r\n', r = f.send('topic', { categoryId: f.categoryId, title: '测'.repeat(200), body: raw }); assert.equal(f.db.detail(scope, r.topicId!, 1).topic.body, raw);
});

test('dedicated database refuses foreign tables without changing old data or adding its own schema', t => {
  const { file, cleanup } = temporary(t); t.after(cleanup); const sql = new DatabaseSync(file); sql.exec("CREATE TABLE existing_business(value TEXT); INSERT INTO existing_business VALUES('preserve');"); sql.close();
  assert.throws(() => new IndependentDiscussions(file, origin), /dedicated database/);
  const reread = new DatabaseSync(file, { readOnly: true }); try { assert.equal(reread.prepare('SELECT value FROM existing_business').get()!.value, 'preserve'); assert.deepEqual(reread.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name), ['existing_business']); } finally { reread.close(); }
});

test('existing database origin and schema version cannot be silently reinterpreted or migrated', t => {
  const { file, cleanup } = temporary(t), f = setup(t, file), before = f.db.revision(scope); t.after(cleanup);
  assert.throws(() => new IndependentDiscussions(file, 'http://127.0.0.1:3981'), /origin or schema/);
  const sql = new DatabaseSync(file); try { sql.exec('UPDATE discussion_origin SET version=99'); assert.throws(() => new IndependentDiscussions(file, origin), /origin or schema/); sql.exec('UPDATE discussion_origin SET version=1'); } finally { sql.close(); }
  assert.equal(f.db.revision(scope), before); assert.equal(f.db.detail(scope, f.topicId, 1).topic.body, 'PRIVATE-BODY\r\n');
});

test('database error after actual COMMIT is uncertain, never reported as safe to retry', t => {
  const f = setup(t), internal = (f.db as any).db as DatabaseSync, exec = internal.exec.bind(internal); let injected = false;
  internal.exec = (sql: string) => { exec(sql); if (sql === 'COMMIT' && !injected) { injected = true; throw Error('lost commit acknowledgement'); } };
  assert.throws(() => f.send('reply', { body: 'committed-once', parentId: null }, f.topicId), code('DISCUSSIONS_WRITE_UNCERTAIN'));
  internal.exec = exec; assert.equal(f.db.revision(scope), 4); assert.equal(f.db.detail(scope, f.topicId, 1).replies.total, 1);
});

test('maximum escaped reply page stays within full response budget with every byte retained', t => {
  const f = setup(t), body = '\\'.repeat(32768); for (let i = 0; i < 21; i++) f.send('reply', { body, parentId: null }, f.topicId);
  const d = f.db.detail(scope, f.topicId, 1); assert.equal(d.replies.items.length, 20); assert.equal(d.replies.total, 21); assert.ok(d.replies.items.every(r => r.body === body)); assert.ok(Buffer.byteLength(JSON.stringify(d)) < 2 * 1024 * 1024);
});
