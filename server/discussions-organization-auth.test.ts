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
  independentDiscussionRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: 'true' }, current: async () => { state.current++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; state.before?.(); return { identity, repo: structuredClone(repo) }; }, audit: (...v) => { audits.push(v); state.after?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e.code ?? 'INTERNAL' } })); t.after(() => app.close());
  const call = async (method: 'GET' | 'POST', suffix = '', body?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/discussions' + suffix, ...(body === undefined ? {} : { payload: body }) });
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'PRIVATE-CATEGORY', kind: 'question' }); const p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  const target = await ok('/categories', { revision: 3, name: 'PRIVATE-TARGET', kind: 'question' }); state.reads = 0; state.current = 0;
  return { app, call, ok, repo, identity, state, audits, topicId: p.topicId, categoryId: c.categoryId, targetId: target.categoryId, setIdentity: (v: Identity) => { identity = v; } };
}

const changes = [
  ['token', (f: any) => { f.identity.accessToken = 'changed'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['actor', (f: any) => { f.identity.user.id = 99; }], ['replacement identity', (f: any) => { f.setIdentity(structuredClone(f.identity)); }],
  ['admin downgrade', (f: any) => { f.repo.permissions.admin = false; }], ['repo binding', (f: any) => { f.repo.createdAt = '2026-11-16T00:00:01Z'; }],
] as const;
function target(f: Awaited<ReturnType<typeof fixture>>, action: 'rename' | 'move') { return action === 'rename' ? { suffix: '/categories/' + f.categoryId + '/name', body: { revision: 4, name: 'PRIVATE-NEW-NAME' } } : { suffix: '/topics/' + f.topicId + '/category', body: { revision: 4, categoryId: f.targetId, clearAnswer: false } }; }
function restore(f: Awaited<ReturnType<typeof fixture>>) { f.identity.accessToken = 'unit-token'; f.identity.oauthScopes = [...OAUTH_SCOPES]; f.identity.user.id = 2; f.repo.permissions.admin = true; f.repo.createdAt = '2026-11-16T00:00:00Z'; f.setIdentity(f.identity); }

for (const action of ['rename', 'move'] as const) for (const [name, change] of changes) test(action + ' precommit ' + name + ' mismatch rejects before metadata history or audit mutation', async t => {
  const f = await fixture(t), request = target(f, action); f.state.before = () => { if (f.state.reads === 2) change(f); };
  const r = await f.call('POST', request.suffix, request.body); assert.ok([403, 409].includes(r.statusCode), r.body); assert.equal(f.audits.length, 4); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|categoryId/);
  f.state.before = undefined; restore(f); const d = (await f.call('GET', '/topics/' + f.topicId)).json(); assert.equal(d.revision, 4); assert.equal(d.category.name, 'PRIVATE-CATEGORY'); assert.equal(d.topic.categoryId, f.categoryId);
});

for (const action of ['rename', 'move'] as const) for (const [name, change] of [...changes, ['audit failure', () => { throw Error('audit unavailable'); }] as const]) test(action + ' postcommit ' + name + ' returns unknown without compensation or metadata leakage', async t => {
  const f = await fixture(t), request = target(f, action); f.state.after = () => change(f);
  const r = await f.call('POST', request.suffix, request.body); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|categoryId/);
  f.state.after = undefined; restore(f); const d = (await f.call('GET', '/topics/' + f.topicId)).json(); assert.equal(d.revision, 5); assert.equal(action === 'rename' ? d.category.name : d.topic.categoryId, action === 'rename' ? 'PRIVATE-NEW-NAME' : f.targetId); assert.equal((await f.call('GET', '/topics/' + f.topicId + '/history')).json().versions.total, 0);
});

test('organization audits only IDs revision action and explicit answer-clearing choice', async t => {
  const f = await fixture(t); await f.ok('/categories/' + f.categoryId + '/name', { revision: 4, name: 'PRIVATE-NEW-NAME' }); await f.ok('/topics/' + f.topicId + '/category', { revision: 5, categoryId: f.targetId, clearAnswer: false });
  assert.deepEqual(JSON.parse(f.audits.at(-1)[3]), { revision: 6, topicId: f.topicId, categoryId: f.targetId, action: 'move-topic', clearAnswer: false }); assert.ok(f.audits.every(row => !/PRIVATE|unit-token|email|oauthScopes|"body"|"title"|"name"/.test(row[3])));
});
