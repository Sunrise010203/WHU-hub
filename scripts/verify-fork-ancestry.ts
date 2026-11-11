// Fresh fictional fixtures only. The observation phase never compares or moves objects across repositories.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Repository } from '../shared/contracts';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyForkAncestry(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, unknown> = {};
  const root = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async (repo: Repository, suffix: string, actor = contributor, body?: unknown) => (await adapter.request<any>(root(repo) + suffix, actor, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).data;
  const status = async (repo: Repository, suffix: string, actor = contributor) => {
    const r = await fetch(adapter.config.giteaUrl + root(repo) + suffix, { headers: { Authorization: `Bearer ${actor.accessToken}` }, redirect: 'error', signal: AbortSignal.timeout(10000) }); await r.body?.cancel(); return r.status;
  };
  const step = async (label: string, run: () => Promise<void>) => { await run(); checks.push(label); console.log('PASS ancestry native: ' + label); };
  try {
    const upstream = await service.create(owner, { name: 'ancestry-native-upstream', description: 'Disposable own-repository parent reads', visibility: 'private' });
    await service.setMember(owner, upstream, contributor.user.login, 'read');
    const base = (await send(upstream, '/branches/main', owner)).commit.id;
    const accepted = await send(upstream, '/forks', contributor, { name: 'ancestry-native-fork' });
    const fork = await adapter.repo(contributor, accepted.id);
    for (let i = 0; i < 40; i++) {
      if (await status(fork, '/branches/main') === 200) break;
      if (i === 39) throw Error('Fresh ancestry Fork not ready'); await new Promise(resolve => setTimeout(resolve, 250));
    }
    await service.setMember(contributor, fork, owner.user.login, 'read');
    const add = async (repo: Repository, actor: Identity, name: string) => (await send(repo, '/contents/' + name, actor, { branch: 'main', message: 'Disposable ancestry fixture', content: Buffer.from('fictional\n').toString('base64') })).commit.sha as string;
    const u = await add(upstream, owner, 'upstream-only.txt'), f = await add(fork, contributor, 'fork-only.txt');
    const refs = async () => ({ upstream: await send(upstream, '/git/refs'), fork: await send(fork, '/git/refs') });
    // Native ref JSON has stable fields on this fixture; no source contents are written to the report.
    const before = await refs();
    const foreign = async (actor = contributor) => ({ forkCommitInUpstream: await status(upstream, '/git/commits/' + f, actor), forkFileInUpstream: await status(upstream, '/contents/fork-only.txt?ref=' + f, actor), upstreamCommitInFork: await status(fork, '/git/commits/' + u, actor), upstreamFileInFork: await status(fork, '/contents/upstream-only.txt?ref=' + u, actor) });
    const unavailable = { forkCommitInUpstream: 404, forkFileInUpstream: 404, upstreamCommitInFork: 404, upstreamFileInFork: 404 };
    await step('unique no-PR objects and files are not addressable in the other repository', async () => { assert.deepEqual(await foreign(), unavailable); });
    const walk = async (repo: Repository, sha: string, graph = new Map<string, string[]>()) => {
      if (graph.has(sha)) return graph; assert.ok(graph.size < 128);
      const value = await send(repo, '/git/commits/' + sha + '?stat=false&verification=false&files=false');
      assert.equal(value.sha, sha); assert.ok(Array.isArray(value.parents));
      const parents = value.parents.map((p: any) => { assert.match(p.sha, /^[a-f0-9]{40}$/); return p.sha as string; });
      graph.set(sha, parents); for (const parent of parents) await walk(repo, parent, graph); return graph;
    };
    await step('own-repository fixed-SHA parent closure is complete for all four preview inputs', async () => {
      const ug = await walk(upstream, u), fg = await walk(fork, f);
      assert.deepEqual(ug.get(u), [base]); assert.deepEqual(fg.get(f), [base]); assert.deepEqual(ug.get(base), []); assert.deepEqual(fg.get(base), []);
      assert.equal((await walk(upstream, base)).size, 1); assert.equal((await walk(fork, base)).size, 1);
      observations.graph = { upstreamRepoId: upstream.id, forkRepoId: fork.id, base, upstreamHead: u, forkHead: f, upstreamCommits: ug.size, forkCommits: fg.size };
    });
    await step('parent reads leave foreign reachability, refs and empty PR collections unchanged', async () => {
      assert.deepEqual(await foreign(), unavailable); assert.deepEqual(await refs(), before);
      assert.deepEqual(await send(upstream, '/pulls?state=all'), []); assert.deepEqual(await send(fork, '/pulls?state=all'), []);
    });
    await service.setMember(contributor, fork, owner.user.login, null);
    await step('source revocation does not leave private Fork commit or file readable through upstream', async () => {
      assert.equal(await status(fork, '', owner), 404); assert.equal(await status(upstream, '/git/commits/' + f, owner), 404); assert.equal(await status(upstream, '/contents/fork-only.txt?ref=' + f, owner), 404);
    });
    observations.foreignBeforeAndAfter = unavailable;
    return `Fork ancestry: ${checks.length} native checks; own-parent reads GO, NOT synchronization write acceptance`;
  } finally {
    writeFileSync(path.join(work, 'fork-ancestry-native-report.json'), JSON.stringify({ isolated: true, checks, decision: checks.length === 4 ? 'GO_BOUNDED_OWN_PARENT_READS' : 'INCOMPLETE', observations, portalOAuth: false, syncWrites: false }, null, 2));
  }
}
