import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter } from './gitea';
import { mergeForkPull } from './fork-merge';
import { PortalError } from './domain';

function fixture() {
  const a = 'a'.repeat(40), b = 'b'.repeat(40), actor = { user: { id: 1, login: 'alice', name: 'Alice' } };
  const target: any = { id: 10, ownerId: 1, owner: 'alice', name: 'project', visibility: 'private', archived: false, empty: false, fork: false, pullsEnabled: true, permissions: { read: true, write: true } }, source: any = { ...target, id: 20, ownerId: 2, owner: 'bob', name: 'fork', fork: true, parentId: 10, permissions: { read: true, write: false } };
  const pull: any = { number: 7, title: 'Fork PR', body: '', user: { id: 2, login: 'bob' }, state: 'open', merged: false, mergeable: true, base: { ref: 'main', sha: a, repo: { id: 10 } }, head: { ref: 'topic', sha: b, repo: { id: 20 } } };
  const input = { headRepoId: 20, baseSha: a, headSha: b, baseBranch: 'main', headBranch: 'topic', method: 'merge', confirm: true }, writes: any[] = [];
  const state = { rejected: false, uncertain: false }, adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url, init) => {
    const p = new URL(String(url)).pathname, m = init?.method || 'GET';
    if (p.endsWith('/merge')) { writes.push(JSON.parse(String(init?.body))); if (state.rejected) return new Response(null, { status: 409 }); pull.state = 'closed'; pull.merged = true; if (state.uncertain) throw Error('lost response'); return new Response(null, { status: 200 }); }
    if (m !== 'GET') throw Error('Unexpected write');
    if (p.endsWith('/pulls/7')) return Response.json(pull);
    if (p.includes('/branches/')) return Response.json(p.includes('/alice/') ? { name: 'main', commit: { id: a } } : { name: 'topic', commit: { id: b } });
    if (p.includes('/git/commits/')) return Response.json({ sha: p.split('/').at(-1) });
    throw Error('Unexpected read ' + p);
  });
  const access = async (id: number) => { const repo = id === 10 ? target : source; if (!repo.permissions.read) throw new PortalError(404, 'NOT_FOUND', 'revoked'); return { identity: actor, repo }; };
  const run = (guard: () => Promise<void> = async () => {}) => mergeForkPull(adapter, 10, 7, input, access, guard);
  return { run, state, target, source, pull, input, writes, actor };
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
