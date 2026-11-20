import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import { IndependentDiscussions, discussionCommand, type DiscussionCommand, type DiscussionActor } from './independent-discussions';
import { independentDiscussionRoutes } from './independent-discussion-routes';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { PortalError, type Identity } from './domain';
import type { Repository } from '../shared/contracts';
import { issueEditingFixture } from './issue-editing.test-fixture';

const scope = { repoId: 10, createdAt: '2026-11-16T00:00:00.000Z' }, origin = 'http://127.0.0.1:3980';
const owner: DiscussionActor = { id: 1, login: 'owner', write: true, admin: true }, reader: DiscussionActor = { id: 2, login: 'reader', write: false, admin: false }, peer = { ...reader, id: 3, login: 'peer' };
const code = (value: string) => (e: any) => e.code === value;
const dump = (sql: DatabaseSync) => Object.fromEntries(sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => [String(r.name), sql.prepare('SELECT * FROM ' + r.name + ' ORDER BY rowid').all()]));
function setup(t: { after(f: () => void): void }, db = new IndependentDiscussions(':memory:', origin, true, false, false, true)) {
  t.after(() => db.close());
  const send = (action: DiscussionCommand['action'], body: Record<string, unknown>, target?: string, actor = owner, reply?: string) => db.change(scope, actor, discussionCommand(action, { revision: db.revision(scope), ...body }, target, reply));
  send('settings', { enabled: true }); const c = send('category', { name: 'Question', kind: 'question' }), p = send('topic', { categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  send('subscription', { subscribed: true }, p.topicId, reader); send('subscription', { subscribed: true }, p.topicId, peer);
  const root = send('reply', { body: 'PRIVATE-ROOT', parentId: null }, p.topicId), child = send('reply', { body: 'PRIVATE-CHILD', parentId: root.replyId }, p.topicId);
  return { db, send, topicId: p.topicId!, categoryId: c.categoryId!, rootId: root.replyId!, childId: child.replyId!, sql: (db as any).db as DatabaseSync, inbox: (actor = reader, page = 1) => db.inbox(scope, actor, page) };
}

test('selected own read and unread notification copies delete atomically without content subscription or peer changes', t => {
  const f = setup(t), ids = f.inbox().notifications.items.map(n => n.id), content = f.db.detail(scope, f.topicId, 1), peerBefore = f.inbox(peer).notifications;
  f.send('notification-read', { read: true }, ids[0], reader); const before = f.db.revision(scope);
  const result = f.send('notification-delete', { notificationIds: ids }, undefined, reader);
  assert.deepEqual(result, { revision: before + 1, deletedNotificationIds: ids }); assert.equal(f.inbox().notifications.total, 0); assert.equal(f.inbox().unreadTotal, 0);
  assert.deepEqual(f.inbox(peer).notifications, peerBefore); assert.deepEqual(f.db.detail(scope, f.topicId, 1).topic, content.topic); assert.equal(f.db.subscription(scope, reader, f.topicId).subscribed, true);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications').get()!.n, 2); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_history').get()!.n, 0);
  assert.throws(() => f.send('notification-delete', { notificationIds: ids }, undefined, reader), code('NOT_FOUND'));
});

async function httpFixture(t: { after(f: () => Promise<void>): void }) {
  const app = Fastify(), adapter = new GiteaAdapter({ giteaUrl: origin, clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' });
  let identity: Identity = { user: { id: 2, login: 'reader', name: 'Reader' }, accessToken: 'unit-token', oauthScopes: [...OAUTH_SCOPES] };
  const repo: Repository = { id: 10, ownerId: 1, owner: 'owner', name: 'repo', createdAt: scope.createdAt, description: '', visibility: 'private', archived: false, language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: true, admin: true } };
  const state = { reads: 0, current: 0, before: undefined as undefined | (() => void | Promise<void>), after: undefined as undefined | (() => void), onCurrent: undefined as undefined | (() => void) }, audits: any[] = [];
  independentDiscussionRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED: 'true' }, current: async () => { state.current++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; await state.before?.(); return { identity, repo: structuredClone(repo) }; }, audit: (...v) => { audits.push(v); state.after?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e.code ?? 'INTERNAL' } })); t.after(() => app.close());
  const call = (method: 'GET' | 'POST', suffix = '', body?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/discussions' + suffix, ...(body === undefined ? {} : { payload: body }) });
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'PRIVATE', kind: 'question' }), p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE', body: 'PRIVATE' });
  await ok('/topics/' + p.topicId + '/subscription', { revision: 3, subscribed: true }); identity.user.id = 1; identity.user.login = 'owner'; await ok('/topics/' + p.topicId + '/replies', { revision: 4, body: 'PRIVATE', parentId: null }); identity.user.id = 2; identity.user.login = 'reader';
  const id = (await call('GET', '/notifications')).json().notifications.items[0].id; state.reads = 0; state.current = 0;
  return { app, call, ok, repo, identity, state, audits, topicId: p.topicId, id, setIdentity: (v: Identity) => { identity = v; } };
}

test('notification cleanup HTTP route returns only selected IDs and one revision with ID-only audit', async t => {
  const f = await httpFixture(t); f.repo.permissions.admin = false; f.repo.permissions.write = false;
  const r = await f.call('POST', '/notifications/delete', { revision: 5, notificationIds: [f.id] }); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { revision: 6, deletedNotificationIds: [f.id] });
  assert.deepEqual(JSON.parse(f.audits.at(-1)[3]), { revision: 6, deletedNotificationIds: [f.id], action: 'notification-delete' }); assert.equal((await f.call('GET', '/notifications')).json().notifications.total, 0);
  assert.ok(f.audits.every(row => !/PRIVATE|unit-token|oauthScopes|"body"|"title"|"login"/.test(row[3])));
});

test('cleanup strictly rejects empty duplicate malformed excessive or ambiguous input without changing any rows', async t => {
  const f = await httpFixture(t), before = (await f.call('GET', '/notifications')).json();
  const bodies = [null, [], {}, { revision: 5 }, { revision: '5', notificationIds: [f.id] }, { revision: -1, notificationIds: [f.id] }, { revision: Number.MAX_SAFE_INTEGER, notificationIds: [f.id] }, { revision: 5, notificationIds: [] }, { revision: 5, notificationIds: f.id }, { revision: 5, notificationIds: [f.id, f.id] }, { revision: 5, notificationIds: [null] }, { revision: 5, notificationIds: ['not-an-id'] }, { revision: 5, notificationIds: Array.from({ length: 101 }, () => randomUUID()) }, { revision: 5, notificationIds: [f.id], recipient: 2 }, { revision: 5, notificationIds: [f.id], before: '2030' }];
  for (const body of bodies) assert.equal((await f.call('POST', '/notifications/delete', body)).statusCode, 400, JSON.stringify(body));
  assert.equal((await f.call('POST', '/notifications/delete?actorId=2', { revision: 5, notificationIds: [f.id] })).statusCode, 400);
  assert.equal((await f.call('GET', '/notifications/delete')).statusCode, 404); assert.deepEqual((await f.call('GET', '/notifications')).json(), before); assert.equal(f.audits.length, 5);
});

test('mixed missing and cross-space selection prevalidates every row before DELETE even for admin', t => {
  const f = setup(t), ids = f.inbox().notifications.items.map(n => n.id), before = dump(f.sql); let deletes = 0; const prepare = f.sql.prepare.bind(f.sql);
  f.sql.prepare = ((q: string) => { if (q.startsWith('DELETE FROM discussion_notifications')) deletes++; return prepare(q); }) as any;
  assert.throws(() => f.send('notification-delete', { notificationIds: [ids[0], randomUUID()] }, undefined, reader), code('NOT_FOUND'));
  assert.throws(() => f.send('notification-delete', { notificationIds: ids }, undefined, owner), code('NOT_FOUND'));
  assert.equal(deletes, 0); f.sql.prepare = prepare; assert.deepEqual(dump(f.sql), before);
  const foreign = { ...scope, repoId: 11 }; f.db.change(foreign, owner, discussionCommand('settings', { revision: 0, enabled: true })); const all = dump(f.sql);
  assert.throws(() => f.db.change(foreign, reader, discussionCommand('notification-delete', { revision: 1, notificationIds: ids })), code('NOT_FOUND')); assert.deepEqual(dump(f.sql), all);
});

for (const hidden of ['topic', 'root', 'child'] as const) test('cleanup rejects complete selection when current ' + hidden + ' is hidden even for recipient admin', t => {
  const f = setup(t), ids = f.inbox().notifications.items.map(n => n.id);
  if (hidden === 'topic') f.send('moderate-topic', { field: 'hidden', value: true }, f.topicId);
  else f.send('moderate-reply', { hidden: true }, f.topicId, owner, hidden === 'root' ? f.rootId : f.childId);
  const before = dump(f.sql); assert.throws(() => f.send('notification-delete', { notificationIds: ids }, undefined, { ...reader, admin: true }), code('NOT_FOUND')); assert.deepEqual(dump(f.sql), before);
});

test('selected cleanup works on visible locked closed archived-category topics without changing topic state', t => {
  const f = setup(t), ids = f.inbox().notifications.items.map(n => n.id);
  f.send('moderate-topic', { field: 'locked', value: true }, f.topicId); f.send('moderate-topic', { field: 'closed', value: true }, f.topicId); f.send('archive', {}, f.categoryId);
  const detail = f.db.detail(scope, f.topicId, 1), history = f.db.history(scope, owner, f.topicId, null, 1); f.send('notification-delete', { notificationIds: ids }, undefined, reader);
  assert.deepEqual(f.db.detail(scope, f.topicId, 1).topic, detail.topic); assert.deepEqual(f.db.history(scope, owner, f.topicId, null, 1).versions, history.versions); assert.equal(f.inbox().notifications.total, 2);
});

test('exactly100 selected notifications across actual pages delete once and later fanout still delivers', t => {
  const f = setup(t); for (let i = 0; i < 98; i++) f.send('reply', { body: 'More ' + i, parentId: null }, f.topicId);
  const ids = Array.from({ length: 5 }, (_, i) => f.inbox(reader, i + 1).notifications.items).flat().map(n => n.id), revision = f.db.revision(scope); assert.equal(ids.length, 100);
  const result = f.send('notification-delete', { notificationIds: ids }, undefined, reader); assert.equal(result.revision, revision + 1); assert.deepEqual(result.deletedNotificationIds, ids); assert.equal(f.inbox().notifications.total, 0); assert.equal(f.inbox(peer).notifications.total, 100);
  f.send('edit-topic', { body: 'After deletion' }, f.topicId); assert.equal(f.inbox().notifications.total, 1); assert.equal(f.inbox(peer).notifications.total, 101);
});

test('explicit selected cleanup frees exact100000 retained recipient capacity without dropping unread or other copies', t => {
  const f = setup(t), space = JSON.stringify([scope.repoId, scope.createdAt]), ids = f.inbox().notifications.items.map(n => n.id);
  f.sql.prepare(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<99996) INSERT INTO discussion_notifications(id,space,topic,recipient,actor,action,revision,created) SELECT printf('00000000-0000-4000-8000-%012x',x),?,?,2,1,'reply',1000+x,'2026-11-16T00:00:00.000Z' FROM n`).run(space, f.topicId);
  const revision = f.db.revision(scope), content = f.db.detail(scope, f.topicId, 1); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications').get()!.n, 100000);
  assert.throws(() => f.send('reply', { body: 'Must not commit', parentId: null }, f.topicId), code('DISCUSSIONS_LIMIT')); assert.equal(f.db.revision(scope), revision); assert.deepEqual(f.db.detail(scope, f.topicId, 1), content);
  f.send('notification-delete', { notificationIds: ids }, undefined, reader); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications').get()!.n, 99998);
  const delivered = f.send('reply', { body: 'Capacity recovered', parentId: null }, f.topicId); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications').get()!.n, 100000); assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications WHERE revision=?').get(delivered.revision)!.n, 2);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM discussion_notifications WHERE revision>1000').get()!.n, 99996); assert.equal(f.inbox(peer).notifications.total, 3);
});

for (const point of ['DELETE FROM discussion_notifications', 'UPDATE discussion_spaces SET revision=revision+1']) test('cleanup ' + point + ' failure rolls back every selected row and revision', t => {
  const f = setup(t), ids = f.inbox().notifications.items.map(n => n.id), before = dump(f.sql), prepare = f.sql.prepare.bind(f.sql); let calls = 0;
  f.sql.prepare = ((query: string) => { const s = prepare(query); if (query.startsWith(point)) { const run = s.run.bind(s); s.run = ((...args: any[]) => { if (point.startsWith('UPDATE') || ++calls === 2) throw Error('injected cleanup'); return run(...args); }) as any; } return s; }) as any;
  assert.throws(() => f.send('notification-delete', { notificationIds: ids }, undefined, reader), /injected cleanup/); f.sql.prepare = prepare; assert.deepEqual(dump(f.sql), before);
});

test('cleanup COMMIT ACK loss reports unknown and retains the actual deletion and other recipient copies', t => {
  const f = setup(t), ids = f.inbox().notifications.items.map(n => n.id), revision = f.db.revision(scope), exec = f.sql.exec.bind(f.sql);
  f.sql.exec = q => { exec(q); if (q === 'COMMIT') throw Error('ACK lost'); };
  assert.throws(() => f.send('notification-delete', { notificationIds: ids }, undefined, reader), code('DISCUSSIONS_WRITE_UNCERTAIN')); f.sql.exec = exec;
  assert.equal(f.db.revision(scope), revision + 1); assert.equal(f.inbox().notifications.total, 0); assert.equal(f.inbox(peer).notifications.total, 2);
});

const changes = [
  ['token', (f: any) => { f.identity.accessToken = 'changed'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }], ['actor', (f: any) => { f.identity.user.id = 99; }],
  ['identity object', (f: any) => { f.setIdentity(structuredClone(f.identity)); }], ['repo binding', (f: any) => { f.repo.createdAt = '2026-11-16T00:00:01Z'; }],
] as const;
function restore(f: Awaited<ReturnType<typeof httpFixture>>) { f.identity.accessToken = 'unit-token'; f.identity.oauthScopes = [...OAUTH_SCOPES]; f.identity.user.id = 2; f.repo.createdAt = scope.createdAt; f.setIdentity(f.identity); }
for (const [name, change] of changes) test('cleanup precommit ' + name + ' change performs no deletion', async t => {
  const f = await httpFixture(t), before = (await f.call('GET', '/notifications')).json(); f.state.reads = 0; f.state.before = () => { if (f.state.reads === 2) change(f); };
  const r = await f.call('POST', '/notifications/delete', { revision: 5, notificationIds: [f.id] }); assert.ok([403, 409].includes(r.statusCode), r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.equal(f.audits.length, 5);
  f.state.before = undefined; restore(f); assert.deepEqual((await f.call('GET', '/notifications')).json(), before);
});
for (const [name, change] of [...changes, ['audit failure', () => { throw Error('audit unavailable'); }] as const]) test('cleanup postcommit ' + name + ' change reports unknown without restoring or retrying deleted rows', async t => {
  const f = await httpFixture(t); f.state.after = () => change(f); const r = await f.call('POST', '/notifications/delete', { revision: 5, notificationIds: [f.id] });
  assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|revision|deletedNotificationIds/);
  f.state.after = undefined; restore(f); const inbox = (await f.call('GET', '/notifications')).json(); assert.equal(inbox.revision, 6); assert.equal(inbox.notifications.total, 0); assert.equal(f.audits.length, 6);
});
for (const current of [2, 3]) test('cleanup rechecks identity after native await ' + current, async t => {
  const f = await httpFixture(t); f.state.onCurrent = () => { if (f.state.current === current) f.identity.accessToken = 'after-native'; };
  const r = await f.call('POST', '/notifications/delete', { revision: 5, notificationIds: [f.id] }); assert.equal(r.statusCode, current === 2 ? 409 : 503, r.body); assert.deepEqual(Object.keys(r.json()), ['error']); f.state.onCurrent = undefined; restore(f);
  const inbox = (await f.call('GET', '/notifications')).json(); assert.equal(inbox.notifications.total, current === 2 ? 1 : 0); assert.equal(inbox.revision, current === 2 ? 5 : 6);
});

test('cleanup stale revision concurrent hide and admin impersonation do not remove any notification', async t => {
  const f = await httpFixture(t); assert.equal((await f.call('POST', '/notifications/delete', { revision: 4, notificationIds: [f.id] })).statusCode, 409);
  f.identity.user.id = 1; assert.equal((await f.call('POST', '/notifications/delete', { revision: 5, notificationIds: [f.id] })).statusCode, 404); f.identity.user.id = 2;
  f.state.reads = 0; f.state.before = async () => { if (f.state.reads !== 2) return; f.state.before = undefined; await f.ok('/topics/' + f.topicId + '/moderation', { revision: 5, field: 'hidden', value: true }); };
  const r = await f.call('POST', '/notifications/delete', { revision: 5, notificationIds: [f.id] }); assert.equal(r.statusCode, 409, r.body); await f.ok('/topics/' + f.topicId + '/moderation', { revision: 6, field: 'hidden', value: false }); assert.equal((await f.call('GET', '/notifications')).json().notifications.total, 1);
});

test('cleanup inherits feature flag authentication CSRF Origin maintenance archive and private response policy', async t => {
  const flags = { CAMPUS_DB_PATH: ':memory:', SECURITY_DB_PATH: ':memory:', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED: 'true' };
  const f = await issueEditingFixture(t, flags), body = { revision: 0, notificationIds: [randomUUID()] }, suffix = '/discussions/notifications/delete';
  f.repo.created_at = scope.createdAt;
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'bad' }]) assert.equal((await f.send('POST', suffix, body, headers)).statusCode, 403);
  f.repo.archived = true; const archived = await f.send('POST', suffix, body); assert.equal(archived.statusCode, 409); assert.equal(archived.headers['cache-control'], 'no-store, private'); assert.match(String(archived.headers.vary), /cookie/i);
  assert.equal((await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/10' + suffix, payload: body })).statusCode, 403);
  const off = await issueEditingFixture(t, { ...flags, WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED: 'false' }); assert.equal((await off.send('POST', suffix, body)).json().error.code, 'DISCUSSIONS_NOTIFICATIONS_DISABLED');
  const maintenance = await issueEditingFixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); assert.equal((await maintenance.send('POST', suffix, body)).json().error.code, 'MAINTENANCE');
  await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.send('POST', suffix, body)).statusCode, 403); assert.equal((await f.send('GET', '/discussions/notifications')).statusCode, 401);
});

test('cleanup shares CAS across real SQLite connections and survives offline backup restore and flag-off operation', t => {
  const base = path.resolve('.runtime'); mkdirSync(base, { recursive: true }); const dir = mkdtempSync(path.join(base, 'discussion-cleanup-')), file = path.join(dir, 'db.sqlite');
  const live: IndependentDiscussions[] = [], open = (target = file, enabled = true) => { const db = new IndependentDiscussions(target, origin, true, false, false, enabled); live.push(db); return db; }, close = (db: IndependentDiscussions) => { db.close(); live.splice(live.indexOf(db), 1); };
  t.after(() => { for (const db of live) db.close(); assert.equal(path.dirname(path.resolve(dir)), base); rmSync(dir, { recursive: true }); });
  const first = open(), f = setup({ after: () => {} }, first), second = open(), ids = f.inbox().notifications.items.map(n => n.id), observed = second.revision(scope);
  f.send('notification-read', { read: true }, ids[0], reader); const before = dump(f.sql);
  assert.throws(() => second.change(scope, reader, discussionCommand('notification-delete', { revision: observed, notificationIds: ids })), code('DISCUSSIONS_CHANGED')); assert.deepEqual(dump(f.sql), before);
  const result = second.change(scope, reader, discussionCommand('notification-delete', { revision: second.revision(scope), notificationIds: ids })); assert.equal(f.inbox().notifications.total, 0); assert.equal(first.revision(scope), result.revision); close(first); close(second);
  const backup = path.join(dir, 'offline.sqlite'), restored = path.join(dir, 'restored.sqlite'); copyFileSync(file, backup); copyFileSync(backup, restored);
  const off = open(restored, false); assert.throws(() => off.change(scope, peer, discussionCommand('notification-delete', { revision: result.revision, notificationIds: ids })), code('DISCUSSIONS_NOTIFICATIONS_DISABLED'));
  off.change(scope, owner, discussionCommand('edit-topic', { revision: result.revision, body: 'After restore with APIs off' }, f.topicId)); close(off);
  const reopened = open(restored); assert.equal(reopened.inbox(scope, reader, 1).notifications.total, 1); assert.equal(reopened.inbox(scope, peer, 1).notifications.total, 3); assert.ok(reopened.inbox(scope, peer, 1).notifications.items.some(n => ids.includes(n.id))); assert.ok(reopened.inbox(scope, reader, 1).notifications.items.every(n => !ids.includes(n.id)));
});
