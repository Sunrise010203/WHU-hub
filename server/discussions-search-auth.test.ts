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
  independentDiscussionRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' }, current: async () => { state.current++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; state.before?.(); return { identity, repo: structuredClone(repo) }; }, audit: (...v) => { audits.push(v); state.after?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e.code ?? 'INTERNAL' } })); t.after(() => app.close());
  const call = async (method: 'GET' | 'POST', suffix = '', body?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/discussions' + suffix, ...(body === undefined ? {} : { payload: body }) });
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'PRIVATE-CATEGORY', kind: 'question' }); const p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  state.reads = 0; state.current = 0;
  return { app, call, ok, repo, identity, state, audits, topicId: p.topicId, setIdentity: (v: Identity) => { identity = v; } };
}

const changes = [
  ['token', (f: any) => { f.identity.accessToken = 'changed'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['actor', (f: any) => { f.identity.user.id = 99; }], ['replacement identity', (f: any) => { f.setIdentity(structuredClone(f.identity)); }],
  ['admin downgrade', (f: any) => { f.repo.permissions.admin = false; }], ['repo binding', (f: any) => { f.repo.createdAt = '2026-11-16T00:00:01Z'; }],
] as const;
for (const suffix of ['/search?q=PRIVATE', '/moderation/search?q=PRIVATE']) for (const phase of ['before snapshot', 'after snapshot'] as const) for (const [name, change] of changes) test(suffix.split('?')[0] + ' ' + phase + ' ' + name + ' mismatch returns no loaded summaries totals or query text', async t => {
  const f = await fixture(t); f.state.before = () => { if (f.state.reads === (phase === 'before snapshot' ? 2 : 3)) change(f); };
  const r = await f.call('GET', suffix); assert.ok([403, 409].includes(r.statusCode), r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|topics|total|revision|contentVersion/); assert.equal(f.audits.length, 3);
});

test('search verifies post-await current identity after final native repository check instead of trusting an earlier mutable reference', async t => {
  const f = await fixture(t); f.state.onCurrent = () => { if (f.state.current === 3) f.identity.accessToken = 'changed-after-native'; };
  const r = await f.call('GET', '/search?q=PRIVATE'); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /PRIVATE|total|topics/);
});

test('successful read search has zero audit and revision growth for both normal and explicit moderator scope', async t => {
  const f = await fixture(t); for (const suffix of ['/search?q=PRIVATE', '/moderation/search?q=PRIVATE']) { const r = await f.call('GET', suffix); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().topics.total, 1); assert.equal(r.json().revision, 3); assert.doesNotMatch(r.body, /PRIVATE-BODY/); }
  assert.equal(f.audits.length, 3);
});
