import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { IndependentDiscussions, discussionCommand, type DiscussionActor, type DiscussionCommand } from './independent-discussions';

const origin = 'http://127.0.0.1:3980', scope = { repoId: 10, createdAt: '2026-11-16T00:00:00.000Z' }, space = JSON.stringify([scope.repoId, scope.createdAt]);
const owner: DiscussionActor = { id: 1, login: 'owner', write: true, admin: true }, reader: DiscussionActor = { id: 2, login: 'reader', write: false, admin: false }, peer = { ...reader, id: 3, login: 'peer' };
const code = (c: string) => (e: any) => e.code === c;
function setup(t: { after(f: () => void): void }, db = new IndependentDiscussions(':memory:', origin, true, false, true, true)) {
  t.after(() => db.close());
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, actor = owner, s = scope, reply?: string) => db.change(s, actor, discussionCommand(action, { revision: db.revision(s), ...body }, target, reply));
  send('settings', { enabled: true }); const c = send('category', { name: 'Questions', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' }, undefined, reader);
  return { db, send, sql: (db as any).db as DatabaseSync, topicId: p.topicId!, categoryId: c.categoryId!, inbox: (actor = reader, page = 1, unread = false) => db.inbox(scope, actor, page, unread) };
}
const dump = (sql: DatabaseSync) => Object.fromEntries(sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => [String(r.name), sql.prepare('SELECT * FROM ' + r.name + ' ORDER BY rowid').all()]));

test('durable fanout excludes self, preserves exact topic history and preference changes do not notify', t => {
  const f = setup(t), before = f.db.detail(scope, f.topicId, 1); f.send('subscription', { subscribed: true }, f.topicId, reader); f.send('subscription', { subscribed: true }, f.topicId, owner);
  assert.deepEqual(f.db.detail(scope, f.topicId, 1).topic, before.topic); assert.equal(f.inbox().notifications.total, 0);
  const reply = f.send('reply', { parentId: null, body: 'SECRET-REPLY' }, f.topicId); const inbox = f.inbox(); assert.equal(inbox.notifications.total, 1); assert.equal(f.inbox(owner).notifications.total, 0);
  const event = inbox.notifications.items[0]; assert.equal(event.topicId, f.topicId); assert.equal(event.replyId, reply.replyId); assert.equal(event.actorId, owner.id); assert.equal(event.eventRevision, reply.revision); assert.equal(event.action, 'reply'); assert.equal(event.read, false); assert.doesNotMatch(JSON.stringify(inbox), /PRIVATE|SECRET|login|body|title|email/);
  f.send('notification-read', { read: true }, event.id, reader); assert.equal(f.inbox().unreadTotal, 0); assert.equal(f.inbox().notifications.total, 1); assert.equal(f.inbox(reader, 1, true).notifications.total, 0);
  f.send('notification-read', { read: false }, event.id, reader); assert.equal(f.inbox().unreadTotal, 1); assert.equal(f.inbox(owner).notifications.total, 0);
});

test('no implicit watcher, no backfill and unsubscribe retains prior rows while later resubscribe starts from current activity', t => {
  const f = setup(t); f.send('reply', { parentId: null, body: 'Before subscription' }, f.topicId); assert.equal(f.inbox().notifications.total, 0);
  f.send('subscription', { subscribed: true }, f.topicId, reader); assert.equal(f.inbox().notifications.total, 0); f.send('edit-topic', { body: 'Author self edit' }, f.topicId, reader); assert.equal(f.inbox().notifications.total, 0);
  f.send('reply', { parentId: null, body: 'Delivered' }, f.topicId); const prior = f.inbox().notifications;
  f.send('subscription', { subscribed: false }, f.topicId, reader); f.send('reply', { parentId: null, body: 'Not delivered' }, f.topicId); assert.deepEqual(f.inbox().notifications, prior);
  f.send('subscription', { subscribed: true }, f.topicId, reader); assert.deepEqual(f.inbox().notifications, prior); f.send('reply', { parentId: null, body: 'Delivered after resubscribe' }, f.topicId); assert.equal(f.inbox().notifications.total, 2);
});

test('every supported topic activity records one event per other subscriber; catalog and private moderation never fan out', t => {
  const f = setup(t); f.send('subscription', { subscribed: true }, f.topicId, peer);
  const root = f.send('reply', { parentId: null, body: 'Answer' }, f.topicId), child = f.send('reply', { parentId: root.replyId, body: 'Child' }, f.topicId, reader);
  f.send('edit-topic', { body: 'EDIT' }, f.topicId, reader); f.send('restore-topic', { version: 1 }, f.topicId, reader);
  f.send('edit-reply', { body: 'EDIT-ANSWER' }, f.topicId, owner, scope, root.replyId); f.send('restore-reply', { version: 1 }, f.topicId, owner, scope, root.replyId);
  f.send('answer', { replyId: root.replyId }, f.topicId, reader); f.send('answer', { replyId: null }, f.topicId, reader);
  const c = f.send('category', { name: 'Other', kind: 'question' }); f.send('move-topic', { categoryId: c.categoryId, clearAnswer: false }, f.topicId);
  const tag = f.send('tag-create', { name: 'TAG-PRIVATE', color: '123456' }); f.send('topic-tags', { tagIds: [tag.tagId] }, f.topicId, reader);
  for (const field of ['pinned', 'locked', 'closed']) { f.send('moderate-topic', { field, value: true }, f.topicId); f.send('moderate-topic', { field, value: false }, f.topicId); }
  const rows = f.inbox(peer); assert.equal(rows.notifications.total, 16); assert.deepEqual(new Set(rows.notifications.items.map(n => n.action)), new Set(['reply', 'edit-topic', 'restore-topic', 'edit-reply', 'restore-reply', 'answer', 'move-topic', 'topic-tags', 'moderate-topic']));
  const stored = f.sql.prepare('SELECT count(*) n FROM discussion_notifications').get()!.n;
  f.send('moderate-reply', { hidden: true }, f.topicId, owner, scope, child.replyId); f.send('moderate-reply', { hidden: false }, f.topicId, owner, scope, child.replyId);
  f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId); f.send('moderate-topic', { field: 'pinned', value: true }, f.topicId); f.send('moderate-topic', { field: 'hidden', value: false }, f.topicId);
  f.send('tag-edit', { name: 'RENAMED', color: 'abcdef' }, tag.tagId); f.send('rename-category', { name: 'Renamed category' }, c.categoryId);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications').get()!.n, stored);
});

test('true 21-event pagination descending revision, unread filtering and counts use exactly the same current visible set even for admin', t => {
  const f = setup(t); f.send('subscription', { subscribed: true }, f.topicId, reader);
  const root = f.send('reply', { body: 'Root', parentId: null }, f.topicId), child = f.send('reply', { body: 'Child', parentId: root.replyId }, f.topicId);
  for (let i = 0; i < 19; i++) f.send('reply', { body: 'Extra' + i, parentId: null }, f.topicId);
  const first = f.inbox(), second = f.inbox(reader, 2); assert.equal(first.notifications.total, 21); assert.equal(first.notifications.items.length, 20); assert.equal(second.notifications.items.length, 1); assert.equal(f.inbox(reader, 3).notifications.items.length, 0);
  const events = [...first.notifications.items, ...second.notifications.items]; assert.equal(new Set(events.map(e => e.id)).size, 21); assert.ok(events.every((e, i) => i === 0 || events[i - 1].eventRevision > e.eventRevision));
  f.send('notification-read', { read: true }, events[0].id, reader); assert.equal(f.inbox().unreadTotal, 20); assert.equal(f.inbox(reader, 1, true).notifications.total, 20);
  f.send('moderate-reply', { hidden: true }, f.topicId, owner, scope, root.replyId); assert.equal(f.inbox().notifications.total, 19); assert.equal(f.inbox().unreadTotal, 18);
  for (const target of [root.replyId, child.replyId]) assert.ok(!f.inbox().notifications.items.some(e => e.replyId === target));
  const adminReader = { ...reader, admin: true }; assert.equal(f.inbox(adminReader).notifications.total, 19);
  f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId); assert.equal(f.inbox(adminReader).notifications.total, 0); assert.equal(f.inbox(adminReader).unreadTotal, 0); assert.throws(() => f.send('notification-read', { read: true }, events[1].id, adminReader), code('NOT_FOUND')); assert.throws(() => f.db.subscription(scope, adminReader, f.topicId), code('NOT_FOUND'));
  f.send('moderate-topic', { field: 'hidden', value: false }, f.topicId); assert.equal(f.inbox().notifications.total, 19);
  f.send('moderate-reply', { hidden: false }, f.topicId, owner, scope, root.replyId); assert.equal(f.inbox().notifications.total, 21); assert.equal(f.inbox().unreadTotal, 20);
});

test('recipient isolation, cross-space IDs, no-op and stale CAS do not mutate another inbox or content history', t => {
  const f = setup(t); f.send('subscription', { subscribed: true }, f.topicId, reader); f.send('reply', { body: 'Event', parentId: null }, f.topicId); const event = f.inbox().notifications.items[0], before = dump(f.sql);
  assert.throws(() => f.send('notification-read', { read: true }, event.id, owner), code('NOT_FOUND')); assert.throws(() => f.send('notification-read', { read: true }, randomUUID(), reader), code('NOT_FOUND'));
  assert.throws(() => f.send('subscription', { subscribed: true }, f.topicId, reader), code('DISCUSSIONS_NO_CHANGE')); assert.throws(() => f.send('notification-read', { read: false }, event.id, reader), code('DISCUSSIONS_NO_CHANGE'));
  assert.throws(() => f.send('notification-read', { revision: 0, read: true }, event.id, reader), code('DISCUSSIONS_CHANGED')); assert.deepEqual(dump(f.sql), before);
  const foreign = { ...scope, repoId: 11 }; f.send('settings', { enabled: true }, undefined, owner, foreign);
  assert.equal(f.db.inbox(foreign, reader, 1).notifications.total, 0); assert.throws(() => f.send('notification-read', { read: true }, event.id, reader, foreign), code('NOT_FOUND')); assert.throws(() => f.send('subscription', { subscribed: true }, f.topicId, reader, foreign), code('NOT_FOUND'));
});

test('subscription preferences work on visible locked closed archived-category topics without unlocking or modifying them', t => {
  const f = setup(t); f.send('moderate-topic', { field: 'locked', value: true }, f.topicId); f.send('moderate-topic', { field: 'closed', value: true }, f.topicId); f.send('archive', {}, f.categoryId);
  const before = f.db.detail(scope, f.topicId, 1); f.send('subscription', { subscribed: true }, f.topicId, reader); assert.deepEqual(f.db.detail(scope, f.topicId, 1).topic, before.topic); f.send('subscription', { subscribed: false }, f.topicId, reader);
});

for (const point of ['INSERT INTO discussion_notifications', 'UPDATE discussion_spaces SET revision=revision+1']) test(point + ' failure rolls back new reply and all recipients plus revision', t => {
  const f = setup(t); f.send('subscription', { subscribed: true }, f.topicId, reader); f.send('subscription', { subscribed: true }, f.topicId, peer); const before = dump(f.sql), prepare = f.sql.prepare.bind(f.sql); let inserts = 0;
  f.sql.prepare = ((query: string) => { const statement = prepare(query); if (query.startsWith(point)) { const run = statement.run.bind(statement); statement.run = ((...args: any[]) => { if (point.startsWith('UPDATE') || ++inserts === 2) throw Error('injected'); return run(...args); }) as any; } return statement; }) as any;
  assert.throws(() => f.send('reply', { body: 'Must roll back', parentId: null }, f.topicId), /injected/); f.sql.prepare = prepare; assert.deepEqual(dump(f.sql), before);
});

test('fanout failure rolls back replaced original history and topic edit, never a committed edit without its notifications', t => {
  const f = setup(t); f.send('subscription', { subscribed: true }, f.topicId, peer); const before = dump(f.sql), prepare = f.sql.prepare.bind(f.sql);
  f.sql.prepare = ((query: string) => { if (query.startsWith('INSERT INTO discussion_notifications')) throw Error('injected'); return prepare(query); }) as any;
  assert.throws(() => f.send('edit-topic', { body: 'Should not stick' }, f.topicId, reader), /injected/); f.sql.prepare = prepare; assert.deepEqual(dump(f.sql), before);
});

test('actual COMMIT followed by lost ACK retains exactly one business mutation and each recipient row with unknown outcome', t => {
  const f = setup(t); f.send('subscription', { subscribed: true }, f.topicId, reader); f.send('subscription', { subscribed: true }, f.topicId, peer); const revision = f.db.revision(scope), exec = f.sql.exec.bind(f.sql);
  f.sql.exec = (query: string) => { exec(query); if (query === 'COMMIT') throw Error('ACK lost'); };
  assert.throws(() => f.send('reply', { body: 'Committed once', parentId: null }, f.topicId), code('DISCUSSIONS_WRITE_UNCERTAIN')); f.sql.exec = exec;
  assert.equal(f.db.revision(scope), revision + 1); assert.equal(f.db.detail(scope, f.topicId, 1).replies.total, 1); assert.equal(f.inbox().notifications.total, 1); assert.equal(f.inbox(peer).notifications.total, 1); assert.equal(f.inbox().notifications.items[0].id, f.inbox(peer).notifications.items[0].id);
  const id = f.inbox().notifications.items[0].id; f.send('notification-read', { read: true }, id, reader); assert.equal(f.inbox().unreadTotal, 0); assert.equal(f.inbox(peer).unreadTotal, 1); assert.equal(f.inbox(peer).notifications.items[0].read, false);
});

test('100 active subscribers includes exact boundary and unsubscribing frees capacity without evicting prior subscriber', t => {
  const f = setup(t); for (let id = 10; id < 110; id++) f.send('subscription', { subscribed: true }, f.topicId, { ...reader, id }); const before = dump(f.sql);
  assert.throws(() => f.send('subscription', { subscribed: true }, f.topicId, reader), code('DISCUSSIONS_LIMIT')); assert.deepEqual(dump(f.sql), before);
  f.send('subscription', { subscribed: false }, f.topicId, { ...reader, id: 10 }); f.send('subscription', { subscribed: true }, f.topicId, reader); f.send('reply', { body: '100 deliveries', parentId: null }, f.topicId); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications').get()!.n, 100); assert.equal(f.inbox().notifications.total, 1);
});

test('100000 retained recipient rows is exact: overflow rolls back event business and history, no silent truncation of read rows', t => {
  const f = setup(t); f.send('subscription', { subscribed: true }, f.topicId, reader);
  f.sql.exec(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<99999) INSERT INTO discussion_notifications SELECT printf('%08x-0000-4000-8000-000000000001',x),'${space}','${f.topicId}',NULL,2,1,'reply',x,'2026-11-16T00:00:00Z',1 FROM n`);
  f.sql.prepare('UPDATE discussion_spaces SET revision=100000 WHERE id=?').run(space); f.send('reply', { body: 'Last allowed', parentId: null }, f.topicId); f.send('subscription', { subscribed: true }, f.topicId, peer); const before = f.db.detail(scope, f.topicId, 1), revision = f.db.revision(scope), history = f.db.history(scope, reader, f.topicId, null, 1);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications').get()!.n, 100000); assert.throws(() => f.send('edit-topic', { body: 'Over quota' }, f.topicId, reader), code('DISCUSSIONS_LIMIT')); assert.deepEqual(f.db.history(scope, reader, f.topicId, null, 1), history);
  assert.throws(() => f.send('reply', { body: 'Overflow', parentId: null }, f.topicId), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), revision); assert.deepEqual(f.db.detail(scope, f.topicId, 1), before); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications').get()!.n, 100000);
});

test('10000 space subscriptions counts all topics, exact boundary rejects without changing any preference', t => {
  const f = setup(t);
  f.sql.exec(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<100) INSERT INTO discussion_topics(id,space,category,title,body,author,login,created) SELECT printf('%08x-0000-4000-8000-000000000002',x),'${space}','${f.categoryId}','Fixture','Fixture',1,'owner','2026-11-16T00:00:00Z' FROM n;
    WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<9999) INSERT INTO discussion_subscriptions SELECT '${space}',printf('%08x-0000-4000-8000-000000000002',((x-1)/100)+1),1000+((x-1)%100) FROM n`);
  f.send('subscription', { subscribed: true }, f.topicId, reader); const revision = f.db.revision(scope); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_subscriptions').get()!.n, 10000);
  assert.throws(() => f.send('subscription', { subscribed: true }, f.topicId, peer), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), revision); assert.equal(f.db.subscription(scope, reader, f.topicId).subscribed, true); assert.equal(f.db.subscription(scope, peer, f.topicId).subscribed, false);
});

for (const point of ['ddl', 'commit']) test('schema4 migration ' + point + ' injection distinguishes true rollback from actual committed unconfirmed schema', t => {
  const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussion-notifications-migration-')), file = path.join(dir, 'db.sqlite');
  t.after(() => { assert.equal(path.dirname(path.resolve(dir)), base); rmSync(dir, { recursive: true }); });
  const old = new IndependentDiscussions(file, origin, true, false, true), f = setup({ after: () => {} }, old), before = dump(f.sql); old.close();
  const exec = DatabaseSync.prototype.exec; DatabaseSync.prototype.exec = function(query: string) { if (point === 'ddl' && query.startsWith('CREATE TABLE discussion_subscriptions')) { exec.call(this, 'CREATE TABLE should_rollback(id INTEGER)'); throw Error('injected migration'); } exec.call(this, query); if (point === 'commit' && query === 'COMMIT') throw Error('injected committed ACK loss'); };
  try { assert.throws(() => new IndependentDiscussions(file, origin, true, true, false, true), point === 'ddl' ? /injected migration/ : /result unconfirmed/); } finally { DatabaseSync.prototype.exec = exec; }
  const sql = new DatabaseSync(file); try { const after = dump(sql); if (point === 'ddl') assert.deepEqual(after, before); else { assert.equal(after.discussion_origin[0].version, 4); for (const [table, rows] of Object.entries(before)) if (table !== 'discussion_origin') assert.deepEqual(after[table], rows); assert.equal(after.discussion_subscriptions.length, 0); assert.equal(after.discussion_notifications.length, 0); } } finally { sql.close(); }
});

for (const version of [1, 2, 3]) test('explicit schema' + version + '->4 upgrade preserves all old values, stale connections fail closed, flag-off keeps durable delivery and offline restore', t => {
  const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussion-notifications-')), file = path.join(dir, 'db.sqlite'), live: IndependentDiscussions[] = [];
  const open = (governance: boolean, upgrade: boolean, tags: boolean, notifications: boolean, target = file) => { const db = new IndependentDiscussions(target, origin, governance, upgrade, tags, notifications); live.push(db); return db; };
  const close = (db: IndependentDiscussions) => { db.close(); live.splice(live.indexOf(db), 1); };
  t.after(() => { for (const db of live) db.close(); assert.equal(path.dirname(path.resolve(dir)), base); rmSync(dir, { recursive: true }); });
  const old = open(version >= 2, false, version >= 3, false), f = setup({ after: () => {} }, old), prior = dump(f.sql); assert.throws(() => open(true, false, false, true), /offline backup/); assert.deepEqual(dump(f.sql), prior);
  const upgraded = open(true, true, false, true), sql = (upgraded as any).db as DatabaseSync, after = dump(sql);
  for (const [table, rows] of Object.entries(prior)) {
    if (table === 'discussion_origin') continue;
    for (let i = 0; i < rows.length; i++) for (const [field, value] of Object.entries(rows[i])) assert.deepEqual(after[table][i][field], value);
  }
  assert.throws(() => old.catalog(scope, 1), code(version === 1 ? 'DISCUSSIONS_GOVERNANCE_DISABLED' : 'DISCUSSIONS_SCHEMA_CHANGED'));
  assert.throws(() => old.change(scope, owner, discussionCommand('reply', { revision: upgraded.revision(scope), body: 'Stale writer must not commit', parentId: null }, f.topicId)), code(version === 1 ? 'DISCUSSIONS_GOVERNANCE_DISABLED' : 'DISCUSSIONS_SCHEMA_CHANGED'));
  upgraded.change(scope, reader, discussionCommand('subscription', { revision: upgraded.revision(scope), subscribed: true }, f.topicId)); close(old); close(upgraded);
  const off = open(true, false, false, false); assert.throws(() => off.inbox(scope, reader, 1), code('DISCUSSIONS_NOTIFICATIONS_DISABLED')); const reply = off.change(scope, owner, discussionCommand('reply', { revision: off.revision(scope), body: 'While APIs off', parentId: null }, f.topicId)); assert.ok(off.detail(scope, f.topicId, 1).topic.tags); close(off);
  const backup = path.join(dir, 'offline.sqlite'), restored = path.join(dir, 'restored.sqlite'); copyFileSync(file, backup); copyFileSync(backup, restored);
  const reopened = open(true, false, false, true, restored); assert.equal(reopened.inbox(scope, reader, 1).notifications.items[0].replyId, reply.replyId); assert.equal(reopened.inbox(scope, reader, 1).unreadTotal, 1); assert.equal(reopened.subscription(scope, reader, f.topicId).subscribed, true);
  close(reopened); const governanceOff = open(false, false, false, false, restored); assert.throws(() => governanceOff.catalog(scope, 1), code('DISCUSSIONS_GOVERNANCE_DISABLED'));
});

for (const point of ['INSERT INTO discussion_subscriptions', 'DELETE FROM discussion_subscriptions', 'UPDATE discussion_notifications SET is_read']) test(point + ' failure rolls back complete preference and inbox state', t => {
  const f = setup(t); f.send('subscription', { subscribed: true }, f.topicId, reader); f.send('reply', { body: 'Event', parentId: null }, f.topicId); const id = f.inbox().notifications.items[0].id, before = dump(f.sql), prepare = f.sql.prepare.bind(f.sql);
  f.sql.prepare = ((query: string) => { if (query.startsWith(point)) throw Error('injected preference failure'); return prepare(query); }) as any;
  assert.throws(() => point.startsWith('INSERT') ? f.send('subscription', { subscribed: true }, f.topicId, peer) : point.startsWith('DELETE') ? f.send('subscription', { subscribed: false }, f.topicId, reader) : f.send('notification-read', { read: true }, id, reader), /injected preference/); f.sql.prepare = prepare; assert.deepEqual(dump(f.sql), before);
});

test('actual two SQLite connections share subscription versus reply versus read-state CAS without lost deliveries', t => {
  const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussion-notifications-cas-')), file = path.join(dir, 'db.sqlite');
  const first = new IndependentDiscussions(file, origin, true, false, false, true), f = setup({ after: () => {} }, first), second = new IndependentDiscussions(file, origin, true, false, false, true);
  t.after(() => { first.close(); second.close(); assert.equal(path.dirname(path.resolve(dir)), base); rmSync(dir, { recursive: true }); });
  const observed = second.revision(scope); f.send('subscription', { subscribed: true }, f.topicId, reader);
  assert.throws(() => second.change(scope, owner, discussionCommand('reply', { revision: observed, body: 'Stale reply', parentId: null }, f.topicId)), code('DISCUSSIONS_CHANGED'));
  const reply = second.change(scope, owner, discussionCommand('reply', { revision: second.revision(scope), body: 'Fresh reply', parentId: null }, f.topicId)); assert.equal(first.inbox(scope, reader, 1).notifications.total, 1);
  const event = first.inbox(scope, reader, 1).notifications.items[0]; assert.equal(event.replyId, reply.replyId); f.send('notification-read', { read: true }, event.id, reader);
  assert.throws(() => second.change(scope, reader, discussionCommand('subscription', { revision: reply.revision, subscribed: false }, f.topicId)), code('DISCUSSIONS_CHANGED')); assert.equal(second.subscription(scope, reader, f.topicId).subscribed, true); assert.equal(second.inbox(scope, reader, 1).unreadTotal, 0);
});
