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
  independentDiscussionRoutes(app, adapter, { env: { NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED: 'true' }, current: async () => { state.current++; state.onCurrent?.(); return identity; }, access: async () => { state.reads++; await state.before?.(); return { identity, repo: structuredClone(repo) }; }, audit: (...v) => { audits.push(v); state.after?.(); } });
  app.setErrorHandler((e: any, _r, reply) => reply.code(e instanceof PortalError ? e.status : 500).send({ error: { code: e.code ?? 'INTERNAL' } })); t.after(() => app.close());
  const call = async (method: 'GET' | 'POST', suffix = '', body?: any) => app.inject({ method, url: '/api/portal/v1/repos/10/discussions' + suffix, ...(body === undefined ? {} : { payload: body }) });
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'PRIVATE-CATEGORY', kind: 'question' }), p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  const r = await ok('/topics/' + p.topicId + '/replies', { revision: 3, parentId: null, body: 'PRIVATE-REPLY' }), complaint = await ok('/topics/' + p.topicId + '/reports', { revision: 4, reason: 'abuse', detail: 'PRIVATE-REPORT' });
  state.reads = 0; state.current = 0;
  return { app, call, ok, repo, identity, state, audits, topicId: p.topicId, replyId: r.replyId, reportId: complaint.reportId, setIdentity: (v: Identity) => { identity = v; } };
}
const changes = [
  ['token', (f: any) => { f.identity.accessToken = 'changed'; }], ['grant', (f: any) => { f.identity.oauthScopes = ['all']; }],
  ['actor', (f: any) => { f.identity.user.id = 99; }], ['replacement identity', (f: any) => { f.setIdentity(structuredClone(f.identity)); }],
  ['admin downgrade', (f: any) => { f.repo.permissions.admin = false; }], ['repo binding', (f: any) => { f.repo.createdAt = '2026-11-16T00:00:01Z'; }],
] as const;
type Fixture = Awaited<ReturnType<typeof fixture>>;
function request(f: Fixture, action: 'create' | 'state') { return action === 'create' ? { suffix: '/topics/' + f.topicId + '/replies/' + f.replyId + '/reports', body: { revision: 5, reason: 'spam', detail: 'PRIVATE-NEW' } } : { suffix: '/moderation/reports/' + f.reportId + '/state', body: { revision: 5, status: 'resolved', note: 'PRIVATE-NOTE' } }; }
function restore(f: Fixture) { f.identity.accessToken = 'unit-token'; f.identity.oauthScopes = [...OAUTH_SCOPES]; f.identity.user.id = 2; f.repo.permissions.admin = true; f.repo.createdAt = '2026-11-16T00:00:00Z'; f.setIdentity(f.identity); }

for (const action of ['create', 'state'] as const) for (const [name, change] of changes) test(action + ' precommit ' + name + ' mismatch leaves report status events and revision unchanged', async t => {
  const f = await fixture(t), before = (await f.call('GET', '/moderation/reports/' + f.reportId)).json(); f.state.reads = 0; f.state.before = () => { if (f.state.reads === 2) change(f); }; const r = request(f, action);
  const result = await f.call('POST', r.suffix, r.body); assert.ok([403, 409].includes(result.statusCode), result.body); assert.deepEqual(Object.keys(result.json()), ['error']); assert.equal(f.audits.length, 5); assert.doesNotMatch(result.body, /PRIVATE|reportId|reporterId|revision/);
  f.state.before = undefined; restore(f); assert.deepEqual((await f.call('GET', '/moderation/reports/' + f.reportId)).json(), before); assert.equal((await f.call('GET', '/reports')).json().reports.total, 1);
});

for (const action of ['create', 'state'] as const) for (const [name, change] of [...changes, ['audit failure', () => { throw Error('audit unavailable'); }] as const]) test(action + ' postcommit ' + name + ' returns unknown but preserves exactly one report transition and no note in errors', async t => {
  const f = await fixture(t), r = request(f, action); f.state.after = () => change(f); const result = await f.call('POST', r.suffix, r.body);
  assert.equal(result.statusCode, 503, result.body); assert.equal(result.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(result.json()), ['error']); assert.doesNotMatch(result.body, /PRIVATE|reportId|reporterId|revision/);
  f.state.after = undefined; restore(f); const list = (await f.call('GET', '/reports')).json(); assert.equal(list.revision, 6); assert.equal(list.reports.total, action === 'create' ? 2 : 1);
  const d = (await f.call('GET', '/moderation/reports/' + f.reportId)).json(); assert.equal(d.report.status, action === 'create' ? 'pending' : 'resolved'); assert.equal(d.events.total, action === 'create' ? 1 : 2);
});

for (const action of ['create', 'state'] as const) for (const current of [2, 3]) test(action + ' rechecks mutable identity after native await ' + current, async t => {
  const f = await fixture(t), r = request(f, action); f.state.onCurrent = () => { if (f.state.current === current) f.identity.accessToken = 'changed-after-native'; };
  const result = await f.call('POST', r.suffix, r.body); assert.equal(result.statusCode, current === 2 ? 409 : 503, result.body); assert.equal(f.audits.length, current === 2 ? 5 : 6); assert.deepEqual(Object.keys(result.json()), ['error']);
});

for (const view of ['own-list', 'own-detail', 'queue', 'moderator-detail'] as const) test(view+' loaded report data is discarded if a real concurrent HTTP transition commits during final native authorization', async t => {
  const f = await fixture(t); f.state.before = async () => { if (f.state.reads === 3) { f.state.before = undefined; await f.ok('/moderation/reports/' + f.reportId + '/state', { revision: 5, status: 'resolved', note: 'PRIVATE-CONCURRENT' }); } };
  const suffix = view === 'own-list' ? '/reports' : view === 'own-detail' ? '/reports/'+f.reportId : view === 'queue' ? '/moderation/reports' : '/moderation/reports/'+f.reportId;
  const result = await f.call('GET', suffix); assert.equal(result.statusCode, 409, result.body); assert.deepEqual(Object.keys(result.json()), ['error']); assert.doesNotMatch(result.body, /PRIVATE|reports|events|total|revision/);
});

test('reporter identity and moderator notes are confined to explicit paths; audits are ID/status only', async t => {
  const f = await fixture(t); await f.ok('/moderation/reports/' + f.reportId + '/state', { revision: 5, status: 'resolved', note: 'PRIVATE-NOTE' });
  assert.ok(f.audits.every(row => !/PRIVATE|unit-token|email|oauthScopes|"detail"|"note"|"reason"/.test(row[3])));
  assert.deepEqual(JSON.parse(f.audits.at(-1)[3]), { revision: 6, reportId: f.reportId, reportStatus: 'resolved', action: 'report-state' });
  f.identity.user.id = 3; assert.equal((await f.call('GET', '/reports/'+f.reportId)).statusCode, 404); assert.equal((await f.call('GET', '/reports')).json().reports.total, 0);
  assert.equal((await f.call('GET', '/moderation/reports/'+f.reportId)).json().report.reporterId, 2);
});

test('same-revision HTTP submissions to two different targets have one commit and one409 without partial events', async t => {
  const f = await fixture(t), revision = 5, requests = [request(f, 'create'), { suffix: '/topics/'+f.topicId+'/reports', body: { revision, reason: 'other', detail: 'Synthetic' } }];
  // Close the initial complaint first to make the second target eligible at the shared new revision.
  await f.ok('/moderation/reports/'+f.reportId+'/state', { revision, status: 'resolved', note: 'Synthetic' });
  const results = await Promise.all(requests.map(r => f.call('POST', r.suffix, { ...r.body, revision: 6 }))); assert.deepEqual(results.map(r => r.statusCode).sort(), [200, 409]);
  const list = (await f.call('GET', '/reports')).json(); assert.equal(list.revision, 7); assert.equal(list.reports.total, 2);
});
