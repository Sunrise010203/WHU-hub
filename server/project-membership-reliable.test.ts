import test from 'node:test';
import assert from 'node:assert/strict';
import type { Repository } from '../shared/contracts';
import type { NativeMembershipContext } from '../shared/project-membership';
import { PortalError, type Identity } from './domain';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { openMembershipSession } from './project-membership-reliable';

function fixture() {
  const identity: Identity = { user: { id: 4, login: 'writer', name: 'Writer' }, accessToken: 'PRIVATE-TOKEN', oauthScopes: [...OAUTH_SCOPES] };
  const repo: Repository = { id: 1, ownerId: 2, ownerType: 'organization', owner: 'owner', name: 'source', createdAt: '2026-11-22T00:00:00Z', description: '', visibility: 'private', language: '', updatedAt: '2026-11-22T00:00:00Z', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: false, admin: false }, archived: false, projectsEnabled: true, issuesEnabled: true, pullsEnabled: true };
  const issue = (id: number) => ({ issue: { id, repository_id: 1, owner: 'owner', repository: 'source', number: id, kind: id === 4 ? 'pull' as const : 'issue' as const, title: 'PRIVATE-TITLE', state: 'open' as const }, content_sha256: 'b'.repeat(64), updated_unix: 0 });
  const context: NativeMembershipContext = { capability: 'project-membership-guarded-v1', projects_write: true, repository_id: 1, owner: 'owner', repository: 'source', repository_archived: false, project_id: 2, exists: true, project: { id: 2, repository_id: 1, creator_id: 0, title: 'PRIVATE-PROJECT', description: '', is_closed: false, template_type: 0, card_type: 0, created_unix: 0, updated_unix: 0, closed_date_unix: 0 }, columns: [], members: [{ id: 1, issue_id: 3, project_id: 2, stored_column_id: 0, unassigned: true, column_id: null, sorting: '0' }], other_memberships: [], issues: [issue(3)], target_id: 0, revision: 'a'.repeat(64), complete: true };
  const state = { detached: undefined as Identity | undefined, denied: false, accessCount: 0, header: true, hook: undefined as undefined | ((event: 'access' | 'native', count: number) => void) };
  const calls: string[] = [];
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:9999', portalOrigin: 'http://127.0.0.1:4180', clientId: 'fixture', clientSecret: 'fixture' }, async (url, init) => {
    assert.equal(init?.method || 'GET', 'GET'); calls.push(String(url)); state.hook?.('native', calls.length);
    const target = Number(new URL(String(url)).searchParams.get('target_id')), value = structuredClone(context); value.target_id = target;
    if (target > 0 && !value.issues.some(n => n.issue.id === target)) value.issues.push(issue(target));
    value.issues.sort((a, b) => a.issue.id - b.issue.id);
    return Response.json(value, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', ...(state.header ? { 'X-Gitea-Project-Membership-Access': 'unit-v1' } : {}), 'Cache-Control': 'no-store, private' } });
  });
  const access = async (id: number) => {
    assert.equal(id, 1); state.accessCount++; state.hook?.('access', state.accessCount);
    if (state.denied) throw new PortalError(404, 'NOT_FOUND', '资源不可访问。');
    return { identity: state.detached || identity, repo: structuredClone(repo) };
  };
  return { identity, repo, context, calls, state, adapter, open: () => openMembershipSession(adapter, 1, 2, access) };
}
const denied = (fn: () => Promise<unknown>) => assert.rejects(fn, e => e instanceof PortalError && !/PRIVATE|owner|source/.test(e.message));

test('membership session observes complete native Issue PR and project selection three times without writes', async () => {
  const f = fixture(), session = await f.open(), read = await session.observe([0, 3, 4]);
  assert.deepEqual(read.contexts.map(c => c.target_id), [0, 3, 4]); assert.equal(f.calls.length, 9); assert.match(read.binding, /^[a-f0-9]{64}$/);
  assert.ok(f.state.accessCount >= 20); assert.ok(f.calls.every(p => p.includes('/projects/2/membership/reliable?target_id=')));
  await session.writable(read.contexts, 'attach');
});

test('membership write uses proven Projects unit write, never Code push', async () => {
  for (const codeWrite of [false, true]) for (const projectsWrite of [false, true]) {
    const f = fixture(); f.repo.permissions.write = codeWrite; f.context.projects_write = projectsWrite;
    const session = await f.open(), read = await session.observe([4]);
    if (projectsWrite) await session.writable(read.contexts, 'attach'); else await denied(() => session.writable(read.contexts, 'attach'));
    assert.equal(f.calls.length, 6);
  }
});

test('membership session pins current token actor grant and origin before and after native observations', async () => {
  for (const detached of [false, true]) for (const field of ['token', 'actor', 'login', 'grants', 'origin']) for (const after of [false, true]) {
    const f = fixture(), session = await f.open(); if (detached) f.state.detached = structuredClone(f.identity);
    const change = () => { const i = f.state.detached || f.identity; if (field === 'token') i.accessToken = 'PRIVATE-ROTATED'; if (field === 'actor') i.user.id++; if (field === 'login') i.user.login = 'other'; if (field === 'grants') i.oauthScopes = ['write:user']; if (field === 'origin') f.adapter.config.giteaUrl = 'http://127.0.0.1:9998'; };
    if (after) f.state.hook = event => { if (event === 'native') change(); }; else change();
    await denied(() => session.observe([4])); if (!after) assert.equal(f.calls.length, 0);
  }
});

test('membership session rejects current repository revocation disabled units and repository identity changes', async () => {
  for (const mode of ['denied', 'read', 'projects', 'issues', 'pulls', 'owner', 'created', 'name', 'permission']) {
    const f = fixture(), session = await f.open();
    if (mode === 'denied') f.state.denied = true; if (mode === 'read') f.repo.permissions.read = false;
    if (mode === 'projects') f.repo.projectsEnabled = false; if (mode === 'issues') f.repo.issuesEnabled = false; if (mode === 'pulls') f.repo.pullsEnabled = false;
    if (mode === 'owner') f.repo.ownerId = 99; if (mode === 'created') f.repo.createdAt = '2026-11-21T00:00:00Z'; if (mode === 'name') f.repo.name = 'renamed'; if (mode === 'permission') f.repo.permissions.write = true;
    await denied(() => session.observe([4])); assert.equal(f.calls.length, 0);
  }
});

test('membership observations refuse changing native content permission rank and other-project membership', async () => {
  for (const field of ['revision', 'proof', 'title', 'sorting', 'other', 'archive']) {
    const f = fixture(), session = await f.open(); f.state.hook = (event, count) => {
      if (event !== 'native' || count !== 3) return;
      if (field === 'revision') f.context.revision = 'c'.repeat(64); if (field === 'proof') f.context.projects_write = false;
      if (field === 'title') f.context.issues[0].issue.title = 'PRIVATE-CHANGED'; if (field === 'sorting') f.context.members[0].sorting = '9223372036854775807';
      if (field === 'other') f.context.other_memberships = [{ ...f.context.members[0], id: 2, project_id: 9 }]; if (field === 'archive') f.context.repository_archived = true;
    }; await denied(() => session.observe([4]));
  }
});

test('membership multi-target observation refuses inconsistent overlapping native issue content', async () => {
  const f = fixture(), session = await f.open(); f.state.hook = (event, count) => { if (event === 'native') f.context.issues[0].content_sha256 = (count % 2 ? 'b' : 'c').repeat(64); };
  await denied(() => session.observe([3, 4]));
});

test('membership write policy keeps archive closed and missing distinct from unit write proof', async () => {
  for (const state of ['archive', 'closed', 'missing']) {
    const f = fixture(); if (state === 'archive') { f.repo.archived = true; f.context.repository_archived = true; }
    if (state === 'closed') f.context.project!.is_closed = true;
    if (state === 'missing') { f.context.exists = false; f.context.project = null; f.context.members = []; f.context.issues = []; }
    const session = await f.open(), read = await session.observe([0]); await denied(() => session.writable(read.contexts, 'attach'));
    if (state === 'closed') await session.writable(read.contexts, 'delete-project'); else await denied(() => session.writable(read.contexts, 'delete-project'));
  }
});

test('membership selection bounds reject duplicate invalid and over-20 targets before upstream IO, and never fall back', async () => {
  for (const targets of [[], [-1], [1.1], [Number.MAX_SAFE_INTEGER + 1], [3, 3], Array.from({ length: 21 }, (_, i) => i)]) {
    const f = fixture(), session = await f.open(); await denied(() => session.observe(targets)); assert.equal(f.calls.length, 0);
  }
  const f = fixture(); f.state.header = false; const session = await f.open(); await denied(() => session.observe([4])); assert.equal(f.calls.length, 1);
});

test('membership proof binds changed credentials but omits credential material from returned proof', async () => {
  const f = fixture(), a = await (await f.open()).observe([4]); f.identity.accessToken = 'PRIVATE-NEW';
  const b = await (await f.open()).observe([4]); assert.notEqual(a.binding, b.binding); assert.ok(!JSON.stringify(b).includes('PRIVATE-TOKEN'));
});

test('membership write re-observes current unit proof and refuses native or actor changes after preview', async () => {
  for (const mode of ['unit', 'content', 'token', 'denied']) {
    const f = fixture(), s = await f.open(), before = await s.observe([4]);
    if (mode === 'unit') f.context.projects_write = false; if (mode === 'content') f.context.issues[0].content_sha256 = 'c'.repeat(64);
    if (mode === 'token') f.identity.accessToken = 'PRIVATE-ROTATED'; if (mode === 'denied') f.state.denied = true;
    await denied(() => s.writable(before.contexts, 'detach'));
  }
});

test('membership selection is pinned across upstream awaits rather than following caller array mutations', async () => {
  const f = fixture(), targets = [4], s = await f.open();
  f.state.hook = event => { if (event === 'native') targets[0] = 3; };
  const read = await s.observe(targets); assert.equal(read.contexts[0].target_id, 4); assert.ok(f.calls.every(p => p.endsWith('target_id=4')));
});
