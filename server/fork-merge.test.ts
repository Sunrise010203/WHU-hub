import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { mergeForkPull } from './fork-merge';
import { PortalError } from './domain';

function fixture() {
  const a = 'a'.repeat(40), b = 'b'.repeat(40), merged = 'c'.repeat(40), actor = { user: { id: 1, login: 'alice', name: 'Alice' }, accessToken: 'fake-merge-oauth', oauthScopes: [...OAUTH_SCOPES] };
  const target: any = { id: 10, ownerId: 1, ownerType: 'individual', owner: 'alice', name: 'project', createdAt: '2026-11-01T00:00:00Z', visibility: 'private', archived: false, empty: false, fork: false, pullsEnabled: true, permissions: { read: true, write: true } }, source: any = { ...target, id: 20, ownerId: 2, owner: 'bob', name: 'fork', fork: true, parentId: 10, permissions: { read: true, write: false } };
  const pull: any = { id: 70, number: 7, title: 'Fork PR', body: '', user: { id: 2, login: 'bob' }, state: 'open', merged: false, mergeable: true, merge_commit_sha: null, base: { ref: 'main', sha: a, repo: { id: 10 } }, head: { ref: 'topic', sha: b, repo: { id: 20 } } };
  const input = { headRepoId: 20, baseSha: a, headSha: b, baseBranch: 'main', headBranch: 'topic', method: 'merge', confirm: true }, writes: any[] = [];
  const repos = new Map([[10, target], [20, source]]), calls: string[] = [];
  const state = { rejected: false, uncertain: false, readback409: false, afterMerge: undefined as undefined | (() => void), parents: [{ sha: a }, { sha: b }] }, adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url, init) => {
    calls.push(String(url));
    const p = new URL(String(url)).pathname, m = init?.method || 'GET';
    if (p.endsWith('/merge')) { writes.push(JSON.parse(String(init?.body))); if (state.rejected) return new Response(null, { status: 409 }); pull.state = 'closed'; pull.merged = true; pull.merge_commit_sha = merged; state.afterMerge?.(); if (state.uncertain) throw Error('lost response'); return new Response(null, { status: 200 }); }
    if (m !== 'GET') throw Error('Unexpected write');
    if (p.endsWith('/pulls/7')) return pull.merged && state.readback409 ? new Response(null, { status: 409 }) : Response.json(pull);
    if (p.includes('/branches/')) return Response.json(p.includes('/alice/') ? { name: 'main', commit: { id: pull.merged ? merged : a } } : { name: 'topic', commit: { id: b } });
    if (p.includes('/git/commits/')) { const sha = p.split('/').at(-1); return Response.json({ sha, ...(sha === merged ? { parents: state.parents } : {}) }); }
    throw Error('Unexpected read ' + p);
  });
  const access = async (id: number) => { const repo = repos.get(id); if (!repo?.permissions.read) throw new PortalError(404, 'NOT_FOUND', 'revoked'); return { identity: actor, repo }; };
  const run = (guard: () => Promise<void> = async () => {}, audit?: () => void) => mergeForkPull(adapter, 10, 7, input, access, guard, audit);
  return { run, state, target, source, pull, input, writes, actor, repos, adapter, calls };
}
test('dedicated Fork merge preserves dual identities, native head CAS and no force/queue/delete', async () => { const f = fixture(); assert.equal((await f.run()).merged, true); assert.deepEqual(f.writes, [{ do: 'merge', head_commit_id: f.input.headSha, force_merge: false, merge_when_checks_succeed: false, delete_branch_after_merge: false }]); });
test('stale head/base/branches and unrelated or unreadable Forks never dispatch', async () => {
  for (const change of [(f: ReturnType<typeof fixture>) => { f.pull.head.sha = 'c'.repeat(40); }, (f: ReturnType<typeof fixture>) => { f.pull.base.sha = 'c'.repeat(40); }, (f: ReturnType<typeof fixture>) => { f.source.parentId = 99; }, (f: ReturnType<typeof fixture>) => { f.source.permissions.read = false; }, (f: ReturnType<typeof fixture>) => { f.target.permissions.write = false; }, (f: ReturnType<typeof fixture>) => { f.target.archived = true; }, (f: ReturnType<typeof fixture>) => { f.source.visibility = 'campus'; }, (f: ReturnType<typeof fixture>) => { f.pull.head.ref = 'other'; }]) { const f = fixture(); change(f); await assert.rejects(f.run()); assert.equal(f.writes.length, 0); }
});
test('required check refusal and revocation after checks are not bypassed', async () => {
  const f = fixture(); await assert.rejects(f.run(async () => { throw new PortalError(409, 'CHECKS_REQUIRED', 'no'); })); assert.equal(f.writes.length, 0);
  const g = fixture(); await assert.rejects(g.run(async () => { g.source.permissions.read = false; })); assert.equal(g.writes.length, 0);
});
test('native head/protection409 is rejected, network result is uncertain; neither retries', async () => { const f = fixture(); f.state.rejected = true; await assert.rejects(f.run(), (e: any) => e.code === 'FORK_MERGE_REJECTED'); assert.equal(f.writes.length, 1); const g = fixture(); g.state.uncertain = true; await assert.rejects(g.run(), (e: any) => e.code === 'FORK_MERGE_UNCERTAIN'); assert.equal(g.writes.length, 1); });
test('confirmation, unsupported method, unknown fields and same-repo identities fail validation', async () => { for (const value of [{ confirm: false }, { method: 'rebase' }, { force_merge: true }, { headRepoId: 10 }, { baseSha: 'main' }]) { const f = fixture(); Object.assign(f.input, value); await assert.rejects(f.run()); assert.equal(f.writes.length, 0); } });

test('merge supports original and intermediate Fork targets along current readable native parent IDs', async () => {
  for (const intermediate of [false, true]) {
    const f = fixture(); f.source.parentId = 30; f.repos.set(30, { ...structuredClone(f.source), id: 30, owner: 'middle', name: 'middle', parentId: 10 });
    if (intermediate) { f.target.fork = true; f.target.parentId = 99; f.repos.get(30).parentId = 10; }
    assert.equal((await f.run()).merged, true); assert.equal(f.writes.length, 1);
  }
});

test('guard-time incarnation token grant origin and intermediate authority changes never dispatch', async () => {
  for (const indirect of [false, true]) for (const change of ['incarnation', 'token', 'grant', 'origin', 'middle', 'pr-id']) {
    const f = fixture(); const middle = { ...structuredClone(f.source), id: 30, owner: 'middle', name: 'middle', parentId: 10 }; if (indirect) { f.source.parentId = 30; f.repos.set(30, middle); } let guarded = false;
    await assert.rejects(f.run(async () => { guarded = true; if (change === 'incarnation') f.source.createdAt = '2026-11-02T00:00:00Z'; if (change === 'token') f.actor.accessToken += '-changed'; if (change === 'grant') f.actor.oauthScopes.push('write:user'); if (change === 'origin') f.adapter.config.giteaUrl = 'http://untrusted.invalid'; if (change === 'middle') (indirect ? middle : f.source).permissions.read = false; if (change === 'pr-id') f.pull.id++; }));
    assert.equal(guarded, true); assert.equal(f.writes.length, 0, change); assert.ok(f.calls.every(url => !url.includes('untrusted.invalid')));
  }
});

test('applied merge followed by lost intermediate access or completed audit failure is unknown, once only', async () => {
  for (const afterAudit of [false, true]) {
    const f = fixture(); f.source.parentId = 30; const middle = { ...structuredClone(f.source), id: 30, owner: 'middle', name: 'middle', parentId: 10 }; f.repos.set(30, middle);
    const revoke = () => { middle.permissions.read = false; }; if (!afterAudit) f.state.afterMerge = revoke;
    await assert.rejects(f.run(async () => {}, afterAudit ? revoke : undefined), (e: any) => e.code === 'FORK_MERGE_UNCERTAIN'); assert.equal(f.writes.length, 1); assert.equal(f.pull.merged, true);
  }
});

test('post-merge409 or missing wrong merge commit and parents are not definite native rejection or success', async () => {
  for (const change of ['readback409', 'id', 'sha', 'parent', 'single-parent', 'array-first-parent']) {
    const f = fixture(); f.state.afterMerge = () => { if (change === 'readback409') f.state.readback409 = true; if (change === 'id') f.pull.id++; if (change === 'sha') f.pull.merge_commit_sha = null; if (change === 'parent') f.state.parents[1].sha = 'd'.repeat(40); if (change === 'single-parent') f.state.parents.pop(); if (change === 'array-first-parent') (f.state.parents[0] as any).sha = [f.input.baseSha]; };
    await assert.rejects(f.run(), (e: any) => e.code === 'FORK_MERGE_UNCERTAIN'); assert.equal(f.writes.length, 1);
  }
});

test('completed merge audit exceptions stay unknown and never trigger another native write', async () => {
  const f = fixture(); await assert.rejects(f.run(async () => {}, () => { throw Error('audit unavailable'); }), (e: any) => e.code === 'FORK_MERGE_UNCERTAIN'); assert.equal(f.pull.merged, true); assert.equal(f.writes.length, 1);
});

test('merge parent traversal accepts16 intermediate IDs but rejects17 and cycles without dispatch', async () => {
  for (const count of [16, 17]) { const f = fixture(); f.source.parentId = 30; for (let i = 0; i < count; i++) f.repos.set(30 + i, { ...structuredClone(f.source), id: 30 + i, owner: 'middle', name: 'middle-' + i, parentId: i === count - 1 ? 10 : 31 + i }); if (count === 16) assert.equal((await f.run()).merged, true); else { await assert.rejects(f.run(), (e: any) => e.status === 413); assert.equal(f.writes.length, 0); } }
  const f = fixture(); f.source.parentId = 30; f.repos.set(30, { ...structuredClone(f.source), id: 30, owner: 'middle', name: 'middle', parentId: 20 }); await assert.rejects(f.run()); assert.equal(f.writes.length, 0);
});
