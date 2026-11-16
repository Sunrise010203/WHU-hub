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
  const state = { reads: 0, current: 0, before: undefined as undefined | (() => void), after: undefined as undefined | (() => void), onCurrent: undefined as undefined | (() => void) }, audits: any[] = [];
  independentDiscussionRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED: 'true' }, current: async () => { state.current++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; state.before?.(); return { identity, repo: structuredClone(repo) }; }, audit: (...v) => { audits.push(v); state.after?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e.code ?? 'INTERNAL' } })); t.after(() => app.close());
  const call = async (method: 'GET' | 'POST', suffix = '', body?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/discussions' + suffix, ...(body === undefined ? {} : { payload: body }) });
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'PRIVATE-CATEGORY', kind: 'question' }); const p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  await ok('/topics/' + p.topicId + '/content', { revision: 3, body: 'PRIVATE-EDITED' });
  const r = await ok('/topics/' + p.topicId + '/replies', { revision: 4, body: 'PRIVATE-ANSWER', parentId: null });
  await ok('/topics/' + p.topicId + '/replies/' + r.replyId + '/content', { revision: 5, body: 'PRIVATE-EDITED-ANSWER' }); state.reads = 0; state.current = 0;
  return { app, call, ok, repo, identity, state, audits, topicId: p.topicId, categoryId: c.categoryId, replyId: r.replyId, setIdentity: (v: Identity) => { identity = v; } };
}

const changes = [
  ['token', (f: any) => { f.identity.accessToken = 'changed'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['actor', (f: any) => { f.identity.user.id = 99; }], ['replacement identity', (f: any) => { f.setIdentity(structuredClone(f.identity)); }],
  ['admin downgrade', (f: any) => { f.repo.permissions.admin = false; }], ['repo binding', (f: any) => { f.repo.createdAt = '2026-11-16T00:00:01Z'; }],
] as const;
function target(f: Awaited<ReturnType<typeof fixture>>, kind: 'topic' | 'reply') { return '/topics/' + f.topicId + (kind === 'reply' ? '/replies/' + f.replyId : '') + '/history/restore'; }
function restore(f: Awaited<ReturnType<typeof fixture>>) { f.identity.accessToken = 'unit-token'; f.identity.oauthScopes = [...OAUTH_SCOPES]; f.identity.user.id = 2; f.repo.permissions.admin = true; f.repo.createdAt = '2026-11-16T00:00:00Z'; f.setIdentity(f.identity); }

for (const kind of ['topic', 'reply'] as const) for (const [name, change] of changes) test(kind + ' precommit ' + name + ' mismatch saves neither new current nor prior history nor audit', async t => {
  const f = await fixture(t); f.state.before = () => { if (f.state.reads === 2) change(f); };
  const r = await f.call('POST', target(f, kind), { revision: 6, version: 1 }); assert.ok([403, 409].includes(r.statusCode), r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.equal(f.audits.length, 6); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|replyId/);
  f.state.before = undefined; restore(f); const h = (await f.call('GET', target(f, kind).replace('/restore', ''))).json(); assert.equal(h.revision, 6); assert.equal(h.currentVersion, 2); assert.equal(h.versions.total, 1);
});

for (const kind of ['topic', 'reply'] as const) for (const [name, change] of [...changes, ['audit failure', () => { throw Error('audit unavailable'); }] as const]) test(kind + ' postcommit ' + name + ' returns unknown without rollback retry or content leakage', async t => {
  const f = await fixture(t); f.state.after = () => change(f);
  const r = await f.call('POST', target(f, kind), { revision: 6, version: 1 }); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|replyId/);
  f.state.after = undefined; restore(f); const h = (await f.call('GET', target(f, kind).replace('/restore', ''))).json(); assert.equal(h.revision, 7); assert.equal(h.currentVersion, 3); assert.equal(h.versions.total, 2); assert.equal(h.versions.items[0].body, kind === 'topic' ? 'PRIVATE-EDITED' : 'PRIVATE-EDITED-ANSWER');
});

for (const kind of ['topic', 'reply'] as const) for (const current of [2, 3]) test(kind + ' restore rechecks mutable current identity after native authorization await ' + current, async t => {
  const f = await fixture(t); f.state.onCurrent = () => { if (f.state.current === current) f.identity.accessToken = 'changed-after-native'; };
  const r = await f.call('POST', target(f, kind), { revision: 6, version: 1 }); assert.equal(r.statusCode, current === 2 ? 409 : 503, r.body); assert.equal(f.audits.length, current === 2 ? 6 : 7); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|replyId/);
});

test('restoration audit records IDs revision action and selected version, never historical or replaced text', async t => {
  const f = await fixture(t); await f.ok(target(f, 'topic'), { revision: 6, version: 1 }); await f.ok(target(f, 'reply'), { revision: 7, version: 1 });
  assert.deepEqual(JSON.parse(f.audits.at(-2)[3]), { revision: 7, topicId: f.topicId, action: 'restore-topic', version: 1 }); assert.deepEqual(JSON.parse(f.audits.at(-1)[3]), { revision: 8, topicId: f.topicId, replyId: f.replyId, action: 'restore-reply', version: 1 }); assert.ok(f.audits.every(row => !/PRIVATE|unit-token|email|oauthScopes|"body"|"title"/.test(row[3])));
});
