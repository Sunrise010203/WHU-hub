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
  independentDiscussionRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true' }, current: async () => { state.current++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; state.before?.(); return { identity, repo: structuredClone(repo) }; }, audit: (...v) => { audits.push(v); state.after?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e.code ?? 'INTERNAL' } })); t.after(() => app.close());
  const call = async (method: 'GET' | 'POST', suffix = '', body?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/discussions' + suffix, ...(body === undefined ? {} : { payload: body }) });
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'PRIVATE-CATEGORY', kind: 'question' }); const p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  state.reads = 0; state.current = 0;
  return { app, call, ok, repo, identity, state, audits, topicId: p.topicId, setIdentity: (v: Identity) => { identity = v; } };
}

for (const [name, change] of [
  ['token', (f: any) => { f.identity.accessToken = 'changed'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['actor', (f: any) => { f.identity.user.id = 99; }], ['replacement identity', (f: any) => { f.setIdentity(structuredClone(f.identity)); }],
] as const) test('governance precommit ' + name + ' binding rejects with no edit history or audit event', async t => {
  const f = await fixture(t); f.state.before = () => { if (f.state.reads === 2) change(f); };
  const r = await f.call('POST', '/topics/' + f.topicId + '/content', { revision: 3, body: 'MUST-NOT-WRITE' }); assert.ok([403, 409].includes(r.statusCode), r.body); assert.equal(f.audits.length, 3); assert.doesNotMatch(r.body, /PRIVATE|MUST-NOT|history/);
});

for (const [name, change] of [
  ['token', (f: any) => { f.identity.accessToken = 'changed'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['repository admin', (f: any) => { f.repo.permissions.admin = false; }], ['replacement identity', (f: any) => { f.setIdentity(structuredClone(f.identity)); }],
  ['audit failure', () => { throw Error('audit unavailable'); }],
] as const) test('governance postcommit ' + name + ' failure returns unknown without leaking history and preserves edited version', async t => {
  const f = await fixture(t); f.state.after = () => change(f);
  const r = await f.call('POST', '/topics/' + f.topicId + '/content', { revision: 3, body: 'COMMITTED-PRIVATE-EDIT' }); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|history|revision|topicId/);
  f.state.after = undefined; f.identity.accessToken = 'unit-token'; f.identity.oauthScopes = [...OAUTH_SCOPES]; f.setIdentity(f.identity);
  const d = await f.call('GET', '/topics/' + f.topicId), h = await f.call('GET', '/topics/' + f.topicId + '/history'); assert.equal(d.statusCode, 200, d.body); assert.equal(d.json().topic.body, 'COMMITTED-PRIVATE-EDIT'); assert.equal(h.json().versions.total, 1); assert.equal(h.json().versions.items[0].body, 'PRIVATE-BODY');
});

test('admin history and hidden explicit reads revalidate post-await identity and do not leak previous versions', async t => {
  const f = await fixture(t); await f.ok('/topics/' + f.topicId + '/content', { revision: 3, body: 'PRIVATE-NEW' }); f.state.current = 0; f.state.reads = 0;
  f.state.onCurrent = () => { if (f.state.current === 3) f.identity.accessToken = 'changed-after-native-repo'; };
  const r = await f.call('GET', '/topics/' + f.topicId + '/history'); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /PRIVATE|versions|replacedBy|topicId/);
});

test('governance audits state and target IDs, never edited or historical content', async t => {
  const f = await fixture(t); await f.ok('/topics/' + f.topicId + '/content', { revision: 3, body: 'PRIVATE-NEW' }); await f.ok('/topics/' + f.topicId + '/moderation', { revision: 4, field: 'hidden', value: true });
  const last = f.audits.at(-1); assert.equal(last[0], 'discussions.moderate-topic'); assert.equal(last[1], 10); assert.equal(last[2], 2); assert.deepEqual(JSON.parse(last[3]), { revision: 5, topicId: f.topicId, action: 'moderate-topic', field: 'hidden', value: true });
  assert.ok(f.audits.every(row => !/PRIVATE|unit-token|email|oauthScopes|"body"|"title"/.test(row[3])));
});

