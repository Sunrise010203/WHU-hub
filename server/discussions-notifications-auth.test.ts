import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { PortalError, type Identity } from './domain';
import { independentDiscussionRoutes } from './independent-discussion-routes';
import type { Repository } from '../shared/contracts';

async function fixture(t: { after(f: () => Promise<void>): void }) {
  const app = Fastify(), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' });
  let identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'unit-token', oauthScopes: [...OAUTH_SCOPES] };
  const repo: Repository = { id: 10, ownerId: 1, owner: 'owner', name: 'target', createdAt: '2026-11-16T00:00:00Z', description: '', visibility: 'private', archived: false, language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: true, admin: true } };
  const state = { reads: 0, current: 0, before: undefined as undefined | (() => void | Promise<void>), after: undefined as undefined | (() => void), onCurrent: undefined as undefined | (() => void) }, audits: any[] = [];
  independentDiscussionRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED: 'true' }, current: async () => { state.current++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; await state.before?.(); return { identity, repo: structuredClone(repo) }; }, audit: (...v) => { audits.push(v); state.after?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e.code ?? 'INTERNAL' } })); t.after(() => app.close());
  const call = async (method: 'GET' | 'POST', suffix = '', body?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/discussions' + suffix, ...(body === undefined ? {} : { payload: body }) });
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'PRIVATE-CATEGORY', kind: 'question' }); const p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  await ok('/topics/' + p.topicId + '/subscription', { revision: 3, subscribed: true });
  identity.user.id = 1; identity.user.login = 'owner'; await ok('/topics/' + p.topicId + '/replies', { revision: 4, body: 'PRIVATE-EVENT', parentId: null }); identity.user.id = 2; identity.user.login = 'member';
  const inbox = (await call('GET', '/notifications')).json(); state.reads = 0; state.current = 0;
  return { app, call, ok, repo, identity, state, audits, topicId: p.topicId, notificationId: inbox.notifications.items[0].id, setIdentity: (v: Identity) => { identity = v; } };
}

const changes = [
  ['token', (f: any) => { f.identity.accessToken = 'changed'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['actor', (f: any) => { f.identity.user.id = 99; }], ['replacement identity', (f: any) => { f.setIdentity(structuredClone(f.identity)); }],
  ['repo binding', (f: any) => { f.repo.createdAt = '2026-11-16T00:00:01Z'; }],
] as const;
function target(f: Awaited<ReturnType<typeof fixture>>, action: 'subscription' | 'notification-read') { return action === 'subscription' ? { suffix: '/topics/' + f.topicId + '/subscription', body: { revision: 5, subscribed: false } } : { suffix: '/notifications/' + f.notificationId + '/read', body: { revision: 5, read: true } }; }
function restore(f: Awaited<ReturnType<typeof fixture>>) { f.identity.accessToken = 'unit-token'; f.identity.oauthScopes = [...OAUTH_SCOPES]; f.identity.user.id = 2; f.repo.createdAt = '2026-11-16T00:00:00Z'; f.setIdentity(f.identity); }

for (const action of ['subscription', 'notification-read'] as const) for (const [name, change] of changes) test(action + ' precommit ' + name + ' mismatch changes neither preference inbox nor business', async t => {
  const f = await fixture(t), before = (await f.call('GET', '/notifications')).json(), sub = (await f.call('GET', '/topics/' + f.topicId + '/subscription')).json(); f.state.reads = 0; f.state.before = () => { if (f.state.reads === 2) change(f); }; const request = target(f, action);
  const r = await f.call('POST', request.suffix, request.body); assert.ok([403, 409].includes(r.statusCode), r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.equal(f.audits.length, 5); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|notificationId/);
  f.state.before = undefined; restore(f); assert.deepEqual((await f.call('GET', '/notifications')).json(), before); assert.deepEqual((await f.call('GET', '/topics/' + f.topicId + '/subscription')).json(), sub);
});

for (const action of ['subscription', 'notification-read'] as const) for (const [name, change] of [...changes, ['audit failure', () => { throw Error('audit unavailable'); }] as const]) test(action + ' postcommit ' + name + ' returns unknown while preserving exact committed recipient state', async t => {
  const f = await fixture(t), request = target(f, action); f.state.after = () => change(f); const r = await f.call('POST', request.suffix, request.body); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|notificationId/);
  f.state.after = undefined; restore(f); const inbox = (await f.call('GET', '/notifications')).json(); assert.equal(inbox.revision, 6); assert.equal(inbox.notifications.total, 1); assert.equal(inbox.notifications.items[0].read, action === 'notification-read'); assert.equal((await f.call('GET', '/topics/' + f.topicId + '/subscription')).json().subscribed, action !== 'subscription');
});

for (const action of ['subscription', 'notification-read'] as const) for (const current of [2, 3]) test(action + ' rechecks mutable identity after native await ' + current, async t => {
  const f = await fixture(t), request = target(f, action); f.state.onCurrent = () => { if (f.state.current === current) f.identity.accessToken = 'changed-after-native'; };
  const r = await f.call('POST', request.suffix, request.body); assert.equal(r.statusCode, current === 2 ? 409 : 503, r.body); assert.equal(f.audits.length, current === 2 ? 5 : 6); assert.deepEqual(Object.keys(r.json()), ['error']);
});

for (const endpoint of ['inbox', 'subscription'] as const) for (const mode of ['revoke', 'concurrent-read', 'hide-topic', 'hide-reply', 'hide-parent'] as const) test(endpoint + ' final ' + mode + ' discards loaded private status events and counts', async t => {
  const f = await fixture(t), suffix = endpoint === 'inbox' ? '/notifications' : '/topics/' + f.topicId + '/subscription'; let revision = 5;
  const root = (await f.call('GET', '/topics/' + f.topicId)).json().replies.items[0].id;
  if (mode === 'hide-parent') { f.identity.user.id = 1; f.identity.user.login = 'owner'; await f.ok('/topics/' + f.topicId + '/replies', { revision, body: 'PRIVATE-CHILD', parentId: root }); revision++; f.identity.user.id = 2; f.identity.user.login = 'member'; assert.equal((await f.call('GET', '/notifications')).json().notifications.total, 2); }
  f.state.reads = 0; f.state.before = async () => { if (f.state.reads !== 3) return; f.state.before = undefined;
    if (mode === 'revoke') throw new PortalError(404, 'NOT_FOUND', 'denied');
    if (mode === 'concurrent-read') await f.ok('/notifications/' + f.notificationId + '/read', { revision, read: true });
    else if (mode === 'hide-topic') await f.ok('/topics/' + f.topicId + '/moderation', { revision, field: 'hidden', value: true });
    else await f.ok('/topics/' + f.topicId + '/replies/' + root + '/moderation', { revision, hidden: true });
  };
  const r = await f.call('GET', suffix); assert.equal(r.statusCode, mode === 'revoke' ? 404 : 409, r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|notificationId|topicId|subscribed|unreadTotal|notifications/);
});

test('different current actors including admin cannot inspect or mark another recipient notification, audits contain IDs only', async t => {
  const f = await fixture(t); f.identity.user.id = 1; f.identity.user.login = 'owner'; assert.equal((await f.call('GET', '/notifications')).json().notifications.total, 0);
  const r = await f.call('POST', '/notifications/' + f.notificationId + '/read', { revision: 5, read: true }); assert.equal(r.statusCode, 404, r.body);
  f.identity.user.id = 2; f.identity.user.login = 'member'; await f.ok('/notifications/' + f.notificationId + '/read', { revision: 5, read: true });
  assert.deepEqual(JSON.parse(f.audits.at(-1)[3]), { revision: 6, notificationId: f.notificationId, read: true, action: 'notification-read' }); assert.ok(f.audits.every(row => !/PRIVATE|unit-token|oauthScopes|email|"body"|"title"/.test(row[3])));
});

