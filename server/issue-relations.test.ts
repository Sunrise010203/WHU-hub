import test from 'node:test';
import assert from 'node:assert/strict';
import type { Repository } from '../shared/contracts';
import { missing, PortalError, type Identity } from './domain';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { openRelationSession, relationHash } from './issue-relations';

function fixture() {
  const identity: Identity = { user: { id: 4, login: 'writer', name: 'Writer' }, accessToken: 'PRIVATE-TOKEN', oauthScopes: [...OAUTH_SCOPES] };
  const repo = (id: number): Repository => ({ id, ownerId: 1, ownerType: 'individual', owner: 'owner', name: id === 10 ? 'source' : 'peer' + id, createdAt: '2026-11-21T00:00:00Z', description: '', visibility: 'private', language: '', updatedAt: '2026-11-21T00:00:00Z', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: id === 10, admin: false }, archived: false, issuesEnabled: true, pullsEnabled: true });
  const repos = new Map([10, 20, 30].map(id => [id, repo(id)]));
  const node = (id: number, repoId: number) => ({ id, repository_id: repoId, owner: 'owner', repository: repos.get(repoId)!.name, number: id, kind: 'issue', title: 'PRIVATE-TITLE-' + id, state: 'open' });
  const context: any = { capability: 'issue-relations-guarded-v1', issue: node(1, 10), target: { ...node(2, 20), kind: 'pull' }, relations: [{ type: 'related', source: node(1, 10), target: node(3, 30) }], children: { open: 0, closed: 0, total: 0 }, repository_archived: false, target_repository_archived: false, revision: 'a'.repeat(64), complete: true };
  const calls: string[] = [], accesses: number[] = [], denied = new Set<number>();
  const state = { current: identity, detached: undefined as Identity | undefined, hook: undefined as undefined | ((event: 'access' | 'native', count: number, id: number) => void) };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:9999', portalOrigin: 'http://127.0.0.1:4180', clientId: 'fixture', clientSecret: 'fixture' }, async (url, init) => {
    assert.equal(init?.method || 'GET', 'GET'); calls.push(String(url)); state.hook?.('native', calls.length, 10);
    return Response.json(context, { headers: { 'X-Gitea-Issue-Relations': 'guarded-v1', 'Cache-Control': 'no-store, private' } });
  });
  const access = async (id: number) => {
    accesses.push(id); state.hook?.('access', accesses.length, id); if (denied.has(id)) throw missing();
    return { identity: state.detached || state.current, repo: structuredClone(repos.get(id)!) };
  };
  const edit = { kind: 'issue' as const, number: 1, targetId: 2, type: 'related' as const, operation: 'add' as const };
  return { identity, repos, context, calls, accesses, denied, state, adapter, access, edit, open: () => openRelationSession(adapter, 10, access) };
}
const denied = (fn: () => Promise<unknown>) => assert.rejects(fn, e => e instanceof PortalError && !/PRIVATE|peer|owner/.test(e.message));

test('relation read observes complete native context three times and independently checks every endpoint repository without writes', async () => {
  const f = fixture(), session = await f.open(), result = await session.observe([f.edit]);
  assert.deepEqual(result.contexts, [f.context]); assert.match(result.binding, /^[a-f0-9]{64}$/); assert.equal(f.calls.length, 3);
  for (const id of [10, 20, 30]) assert.ok(f.accesses.filter(x => x === id).length >= 3);
});

test('relation read rejects actual source candidate and existing relation repository revocation or disabled Issue/PR unit', async () => {
  for (const id of [10, 20, 30]) for (const mode of ['denied', 'unit', 'read']) {
    const f = fixture(), session = await f.open();
    if (mode === 'denied') f.denied.add(id); if (mode === 'read') f.repos.get(id)!.permissions.read = false;
    if (mode === 'unit') { if (id === 20) f.repos.get(id)!.pullsEnabled = false; else f.repos.get(id)!.issuesEnabled = false; }
    await denied(() => session.observe([f.edit]));
  }
});

for (const detached of [false, true]) for (const field of ['token', 'actor', 'login', 'grant', 'origin']) test(`relation read binds ${detached ? 'fresh detached' : 'fixed'} ${field} before and after upstream requests`, async () => {
  for (const after of [false, true]) {
    const f = fixture(), session = await f.open(); if (detached) f.state.detached = structuredClone(f.identity);
    const change = () => { const i = detached ? f.state.detached! : f.identity; if (field === 'token') i.accessToken = 'PRIVATE-ROTATED'; if (field === 'actor') i.user.id++; if (field === 'login') i.user.login = 'other'; if (field === 'grant') i.oauthScopes = [...OAUTH_SCOPES, 'write:organization']; if (field === 'origin') f.adapter.config.giteaUrl = 'http://127.0.0.1:9998'; };
    if (after) f.state.hook = event => { if (event === 'native') change(); }; else change();
    await denied(() => session.observe([f.edit])); if (!after) assert.equal(f.calls.length, 0);
  }
});

test('relation read detects later native graph changes and earlier repository changes in the final observation', async () => {
  for (const type of ['title', 'revision', 'owner', 'created', 'permission']) {
    const f = fixture(), session = await f.open(); f.state.hook = (event, count) => {
      if (event !== 'native' || count !== 3) return;
      if (type === 'title') f.context.target.title = 'PRIVATE-CHANGED';
      if (type === 'revision') f.context.revision = 'b'.repeat(64);
      if (type === 'owner') f.repos.get(20)!.ownerId = f.repos.get(20)!.ownerId! + 1;
      if (type === 'created') f.repos.get(30)!.createdAt = '2026-11-22T00:00:00Z';
      if (type === 'permission') f.repos.get(30)!.permissions.write = true;
    }; await denied(() => session.observe([f.edit]));
  }
});

test('relation read binds token and current authorization into proof, while explicit archived/disabled policy remains readable', async () => {
  const f = fixture(), a = await (await f.open()).observe([f.edit]); f.identity.accessToken = 'PRIVATE-NEW';
  const b = await (await f.open()).observe([f.edit]); assert.notEqual(a.binding, b.binding);
  f.repos.get(10)!.archived = true; f.context.repository_archived = true;
  assert.equal((await (await f.open()).observe([f.edit])).contexts[0].repository_archived, true);
  f.context.repository_archived = false; await denied(async () => (await f.open()).observe([f.edit]));
});

test('relation read rejects native/portal repository path aliases and cross-context endpoint identity disagreement', async () => {
  const f = fixture(); f.repos.get(20)!.name = 'renamed'; await denied(async () => (await f.open()).observe([f.edit]));
  const g = fixture(); let n = 0; g.state.hook = event => { if (event === 'native' && ++n % 2 === 0) { g.context.target.title = 'PRIVATE-OTHER'; g.context.revision = relationHash(g.context); } };
  await denied(async () => (await g.open()).observe([g.edit, { ...g.edit, operation: 'remove' }]));
});

test('typed relation write authorization differentiates candidate read from write and checks archive even for duplicates', async () => {
  for (const type of ['parent', 'related'] as const) {
    const f = fixture(), session = await f.open(), edits = [{ ...f.edit, type }], observed = await session.observe(edits);
    await denied(() => session.writable(observed.contexts, edits));
  }
  const f = fixture(), session = await f.open(), edits = [{ ...f.edit, type: 'duplicate' as const }], observed = await session.observe(edits);
  await session.writable(observed.contexts, edits);
  const archived = fixture(); archived.repos.get(20)!.archived = true; archived.context.target_repository_archived = true;
  const s = await archived.open(), read = await s.observe(edits); await denied(() => s.writable(read.contexts, edits));
});
