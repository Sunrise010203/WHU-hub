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
  independentDiscussionRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true' }, current: async () => { state.current++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; state.before?.(); return { identity, repo: structuredClone(repo) }; }, audit: (...v) => { audits.push(v); state.after?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e.code ?? 'INTERNAL' } })); t.after(() => app.close());
  const call = async (method: 'GET' | 'POST', suffix = '', body?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/discussions' + suffix, ...(body === undefined ? {} : { payload: body }) });
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'PRIVATE-CATEGORY', kind: 'question' }); const p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  state.reads = 0; state.current = 0;
  return { app, call, ok, repo, identity, state, audits, topicId: p.topicId, setIdentity: (v: Identity) => { identity = v; } };
}

for (const [name, change] of [
  ['fixed token mutation', (f: any) => { f.identity.accessToken = 'different'; }],
  ['fixed grant mutation', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['actor mutation', (f: any) => { f.identity.user.id = 99; }],
  ['independent replacement identity', (f: any) => { f.setIdentity(structuredClone(f.identity)); }],
] as const) test('precommit identity binding rejects ' + name + ' before SQLite write', async t => {
  const f = await fixture(t); f.state.before = () => { if (f.state.reads === 2) change(f); };
  const r = await f.call('POST', '/topics/' + f.topicId + '/replies', { revision: 3, body: 'NOT-WRITTEN', parentId: null }); assert.ok([403, 409].includes(r.statusCode), r.body); assert.equal(f.audits.length, 3); assert.doesNotMatch(r.body, /PRIVATE|NOT-WRITTEN/);
});

for (const [name, change] of [
  ['token', (f: any) => { f.identity.accessToken = 'different'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['admin', (f: any) => { f.repo.permissions.admin = false; }], ['repository identity', (f: any) => { f.repo.name = 'renamed'; }],
  ['audit failure', () => { throw Error('audit sink down'); }],
] as const) test('postcommit ' + name + ' failure returns uncertain with no private content or new IDs', async t => {
  const f = await fixture(t); f.state.after = () => change(f);
  const r = await f.call('POST', '/topics/' + f.topicId + '/replies', { revision: 3, body: 'COMMITTED-PRIVATE', parentId: null });
  assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|replyId/);
  f.state.after = undefined; f.identity.accessToken = 'unit-token'; f.identity.oauthScopes = [...OAUTH_SCOPES]; f.repo.name = 'target';
  const after = await f.call('GET', '/topics/' + f.topicId); assert.equal(after.statusCode, 200, after.body); assert.equal(after.json().revision, 4); assert.equal(after.json().replies.items[0].body, 'COMMITTED-PRIVATE'); assert.equal(after.json().replies.total, 1);
});

test('identity changing after repository await is caught by final current-user check', async t => {
  const f = await fixture(t); f.state.onCurrent = () => { if (f.state.current === 2) f.identity.accessToken = 'changed-after-repo'; };
  const r = await f.call('POST', '/topics/' + f.topicId + '/replies', { revision: 3, body: 'NOT-WRITTEN', parentId: null }); assert.equal(r.statusCode, 409, r.body); assert.equal(f.audits.length, 3);
});

test('audit stores action and identifiers only, not titles bodies user email or credentials', async t => {
  const f = await fixture(t); await f.ok('/topics/' + f.topicId + '/replies', { revision: 3, body: 'PRIVATE-REPLY', parentId: null });
  assert.equal(f.audits.length, 4); for (const row of f.audits) { assert.equal(row[1], 10); assert.equal(row[2], 2); const detail = JSON.parse(row[3]); assert.ok(Number.isInteger(detail.revision)); assert.doesNotMatch(row[3], /PRIVATE|unit-token|email|oauthScopes|"body"|"title"/); }
});
