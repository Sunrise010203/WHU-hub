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
  independentDiscussionRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' }, current: async () => { state.current++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; await state.before?.(); return { identity, repo: structuredClone(repo) }; }, audit: (...v) => { audits.push(v); state.after?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e.code ?? 'INTERNAL' } })); t.after(() => app.close());
  const call = async (method: 'GET' | 'POST', suffix = '', body?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/discussions' + suffix, ...(body === undefined ? {} : { payload: body }) });
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'PRIVATE-CATEGORY', kind: 'question' }); const p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  await ok('/topics/' + p.topicId + '/content', { revision: 3, body: 'PRIVATE-EDITED' });
  const a = await ok('/tags', { revision: 4, name: 'PRIVATE-A', color: '123456' }), b = await ok('/tags', { revision: 5, name: 'PRIVATE-B', color: '654321' });
  await ok('/topics/' + p.topicId + '/tags', { revision: 6, tagIds: [a.tagId] }); state.reads = 0; state.current = 0;
  return { app, call, ok, repo, identity, state, audits, topicId: p.topicId, categoryId: c.categoryId, tagId: a.tagId, otherTagId: b.tagId, setIdentity: (v: Identity) => { identity = v; } };
}

const changes = [
  ['token', (f: any) => { f.identity.accessToken = 'changed'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['actor', (f: any) => { f.identity.user.id = 99; }], ['replacement identity', (f: any) => { f.setIdentity(structuredClone(f.identity)); }],
  ['admin downgrade', (f: any) => { f.repo.permissions.admin = false; }], ['repo binding', (f: any) => { f.repo.createdAt = '2026-11-16T00:00:01Z'; }],
] as const;
type Action = 'create' | 'edit' | 'state' | 'assign';
function target(f: Awaited<ReturnType<typeof fixture>>, action: Action) { return action === 'create' ? { suffix: '/tags', body: { revision: 7, name: 'PRIVATE-NEW', color: 'abcdef' } } : action === 'edit' ? { suffix: '/tags/' + f.tagId + '/content', body: { revision: 7, name: 'PRIVATE-NEW', color: 'abcdef' } } : action === 'state' ? { suffix: '/tags/' + f.tagId + '/state', body: { revision: 7, archived: true } } : { suffix: '/topics/' + f.topicId + '/tags', body: { revision: 7, tagIds: [f.otherTagId] } }; }
function restore(f: Awaited<ReturnType<typeof fixture>>) { f.identity.accessToken = 'unit-token'; f.identity.oauthScopes = [...OAUTH_SCOPES]; f.identity.user.id = 2; f.repo.permissions.admin = true; f.repo.createdAt = '2026-11-16T00:00:00Z'; f.setIdentity(f.identity); }

for (const action of ['create', 'edit', 'state', 'assign'] as const) for (const [name, change] of changes) test(action + ' precommit ' + name + ' mismatch mutates neither tag metadata binding nor shared revision audit', async t => {
  const f = await fixture(t), before = (await f.call('GET')).json(); f.state.reads = 0; f.state.before = () => { if (f.state.reads === 2) change(f); }; const request = target(f, action);
  const r = await f.call('POST', request.suffix, request.body); assert.ok([403, 409].includes(r.statusCode), r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.equal(f.audits.length, 7); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|tagId/);
  f.state.before = undefined; restore(f); assert.deepEqual((await f.call('GET')).json(), before);
});

for (const action of ['create', 'edit', 'state', 'assign'] as const) for (const [name, change] of [...changes, ['audit failure', () => { throw Error('audit unavailable'); }] as const]) test(action + ' postcommit ' + name + ' returns unknown without rollback retry or metadata leakage', async t => {
  const f = await fixture(t), request = target(f, action); f.state.after = () => change(f);
  const r = await f.call('POST', request.suffix, request.body); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|tagId/);
  f.state.after = undefined; restore(f); const c = (await f.call('GET')).json(), d = (await f.call('GET', '/topics/' + f.topicId)).json(); assert.equal(c.revision, 8); assert.equal(d.topic.contentVersion, 2); assert.equal((await f.call('GET', '/topics/' + f.topicId + '/history')).json().versions.total, 1);
  if (action === 'create') assert.equal(c.tags.length, 3); else if (action === 'edit') assert.equal(c.tags.find((tag: any) => tag.id === f.tagId).name, 'PRIVATE-NEW'); else if (action === 'state') assert.equal(c.tags.find((tag: any) => tag.id === f.tagId).archived, true); else assert.deepEqual(d.topic.tags.map((tag: any) => tag.id), [f.otherTagId]);
});

for (const action of ['create', 'edit', 'state', 'assign'] as const) for (const current of [2, 3]) test(action + ' rechecks mutable identity after native await ' + current, async t => {
  const f = await fixture(t), request = target(f, action); f.state.onCurrent = () => { if (f.state.current === current) f.identity.accessToken = 'changed-after-native'; };
  const r = await f.call('POST', request.suffix, request.body); assert.equal(r.statusCode, current === 2 ? 409 : 503, r.body); assert.equal(f.audits.length, current === 2 ? 7 : 8); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|revision|topicId|tagId/);
});

test('taxonomy and assignment audits are ID-only with explicit choices and no tag name color title or body', async t => {
  const f = await fixture(t); const c = await f.ok('/tags', { revision: 7, name: 'PRIVATE-NEW', color: 'abcdef' }); await f.ok('/tags/' + c.tagId + '/content', { revision: 8, name: 'PRIVATE-RENAMED', color: 'ffffff' }); await f.ok('/tags/' + c.tagId + '/state', { revision: 9, archived: true }); await f.ok('/topics/' + f.topicId + '/tags', { revision: 10, tagIds: [] });
  assert.deepEqual(JSON.parse(f.audits.at(-1)[3]), { revision: 11, topicId: f.topicId, action: 'topic-tags', tagIds: [] }); assert.deepEqual(JSON.parse(f.audits.at(-2)[3]), { revision: 10, tagId: c.tagId, action: 'tag-state', archived: true }); assert.ok(f.audits.every(row => !/PRIVATE|unit-token|email|oauthScopes|"body"|"title"|"name"|"color"/.test(row[3])));
});

for (const read of ['catalog', 'detail', 'search'] as const) test(read + ' loaded tag metadata is discarded when a concurrent real HTTP rename commits during final authorization', async t => {
  const f = await fixture(t); f.state.before = async () => { if (f.state.reads === 3) { f.state.before = undefined; await f.ok('/tags/' + f.tagId + '/content', { revision: 7, name: 'PRIVATE-RENAMED', color: 'abcdef' }); } };
  const suffix = read === 'catalog' ? '' : read === 'detail' ? '/topics/' + f.topicId : '/search?tags=' + f.tagId;
  const r = await f.call('GET', suffix); assert.equal(r.statusCode, 409, r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|tags|total|topicId|revision/); f.state.before = undefined;
  assert.equal((await f.call('GET')).json().tags.find((tag: any) => tag.id === f.tagId).name, 'PRIVATE-RENAMED'); assert.equal(f.audits.length, 8);
});
