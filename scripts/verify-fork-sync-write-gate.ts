// Native-only prerequisite using disposable fixture PATs, never product OAuth acceptance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';
import { withBareGit } from '../server/git-process';
import { supportsFilteredFetch, classifyLeasePush } from '../server/git-append';
import { prepareForkSyncGit } from '../server/fork-sync-git';

export async function verifyForkSyncWriteGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, actor: Identity, work: string) {
  const checks: string[] = [], evidence: Record<string, any> = {}; let completed = false;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const remote = (r: Repository) => `${adapter.config.giteaUrl}/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}.git`;
  const native = async (r: Repository, suffix: string, identity = actor, body?: unknown) => (await adapter.request<any>(root(r) + suffix, identity, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).data;
  const head = async (r: Repository, identity = actor) => (await native(r, '/branches/main', identity)).commit.id as string;
  const status = async (r: Repository, suffix: string, identity = actor) => { const response = await fetch(adapter.config.giteaUrl + root(r) + suffix, { headers: { Authorization: 'Bearer ' + identity.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); await response.body?.cancel(); return response.status; };
  const step = async (label: string, run: () => Promise<void>) => { await run(); checks.push(label); console.log('PASS Fork sync write native: ' + label); };
  try {
    const upstream = await service.create(owner, { name: 'fork-sync-write-upstream', description: 'Disposable explicit transfer prerequisite', visibility: 'private' });
    await service.setMember(owner, upstream, actor.user.login, 'read');
    const base = await head(upstream), accepted = await native(upstream, '/forks', actor, { name: 'fork-sync-write-owned' });
    assert.ok(Number.isSafeInteger(accepted.id)); let fork = await adapter.repo(actor, accepted.id);
    for (let n = 0; n < 40 && fork.empty; n++) { await new Promise(r => setTimeout(r, 250)); fork = await adapter.repo(actor, accepted.id); }
    assert.equal(fork.parentId, upstream.id); assert.equal(fork.ownerId, actor.user.id); assert.equal(fork.visibility, 'private'); assert.equal(fork.permissions.write, true); assert.equal((await adapter.repo(actor, upstream.id)).permissions.write, false); assert.equal(await head(fork), base);
    const content = (filename: string, text: string) => ({ branch: 'main', message: 'Synthetic ' + filename, content: Buffer.from(text).toString('base64') });
    await native(upstream, '/contents/TRANSFER.txt', owner, content('TRANSFER.txt', 'PRIVATE-UPSTREAM-TRANSFER\r\n'));
    const selected = await head(upstream), refsBefore = await native(upstream, '/git/refs', owner), pullsBefore = await native(upstream, '/pulls?state=all', owner);
    evidence.context = { upstreamRepoId: upstream.id, forkRepoId: fork.id, base, selected, actorHasUpstreamWrite: false, actorOwnsFork: true };
    await step('ordinary upstream reader filtered fetches both fixed refs and fast-forwards only own private Fork with exact old-head lease', async () => {
      for (const r of [upstream, fork]) { const adv = await adapter.request<Buffer>(`/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}.git/info/refs?service=git-upload-pack`, actor, { headers: { 'Git-Protocol': 'version=2' } }, 'bytes'); assert.ok(supportsFilteredFetch(adv.data)); }
      await withBareGit({ origin: adapter.config.giteaUrl, token: actor.accessToken! }, async git => {
        for (const [r, expected] of [[upstream, selected], [fork, base]] as const) { assert.equal((await git.run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=128', '--filter=blob:none', remote(r), 'refs/heads/main'])).code, 0); assert.equal((await git.run(['rev-parse', 'FETCH_HEAD'])).out.toString().trim(), expected); }
        assert.equal((await git.run(['merge-base', '--is-ancestor', base, selected])).code, 0);
        const result = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/main:${base}`, remote(fork), `${selected}:refs/heads/main`]); assert.equal(classifyLeasePush(result.code, result.out.toString(), selected, 'refs/heads/main'), 'accepted');
      });
      assert.equal(await head(fork), selected); assert.equal(await head(upstream), selected); assert.equal((await native(fork, '/contents/TRANSFER.txt?ref=' + selected)).content, Buffer.from('PRIVATE-UPSTREAM-TRANSFER\r\n').toString('base64')); evidence.actualFastForward = true;
    });
    await native(upstream, '/contents/UPSTREAM-NEXT.txt', owner, content('UPSTREAM-NEXT.txt', 'UPSTREAM-NEXT'));
    await native(fork, '/contents/FORK-ONLY.txt', actor, content('FORK-ONLY.txt', 'PRIVATE-FORK-ONLY'));
    const upstreamNext = await head(upstream), forkConcurrent = await head(fork), refsAfterSourceAdvance = await native(upstream, '/git/refs', owner);
    await step('actual native concurrent Fork update rejects stale lease without overwrite; both divergent ancestor tests fail and no merge/reset is attempted', async () => {
      await withBareGit({ origin: adapter.config.giteaUrl, token: actor.accessToken! }, async git => {
        for (const r of [upstream, fork]) assert.equal((await git.run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=128', '--filter=blob:none', remote(r), 'refs/heads/main'])).code, 0);
        // This is a deliberately stale native-only fixture attempt, not a product plan.
        const result = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/main:${selected}`, remote(fork), `${upstreamNext}:refs/heads/main`]); assert.equal(classifyLeasePush(result.code, result.out.toString(), upstreamNext, 'refs/heads/main'), 'stale');
        assert.equal((await git.run(['merge-base', '--is-ancestor', forkConcurrent, upstreamNext])).code, 1); assert.equal((await git.run(['merge-base', '--is-ancestor', upstreamNext, forkConcurrent])).code, 1);
      });
      assert.equal(await head(fork), forkConcurrent); assert.equal(await head(upstream), upstreamNext); evidence.divergence = { upstreamNext, forkConcurrent, staleLeaseRefused: true, divergentMergeImplemented: false };
    });
    let mergedHead = '';
    await step('bounded bare merge combines real divergent native branches and publishes one normal two-parent Fork child under exact lease, never importing Fork objects into upstream', async () => {
      await withBareGit({ origin: adapter.config.giteaUrl, token: actor.accessToken! }, async git => {
        const run = async (args: string[], bytes?: Buffer) => { const r = await git.run(args, bytes); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); };
        for (const [repo, expected] of [[upstream, upstreamNext], [fork, forkConcurrent]] as const) {
          await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=128', '--filter=blob:limit=65537', remote(repo), 'refs/heads/main']); assert.equal(await run(['rev-parse', 'FETCH_HEAD']), expected);
        }
        const plan = await prepareForkSyncGit(git, upstreamNext, forkConcurrent); assert.equal(plan.state, 'merge'); assert.ok('treeSha' in plan);
        mergedHead = await run(['-c', `user.name=${actor.user.login}`, '-c', 'user.email=synthetic@example.invalid', 'commit-tree', plan.treeSha, '-p', forkConcurrent, '-p', upstreamNext], Buffer.from('Confirmed synthetic upstream sync\n'));
        assert.equal(await run(['rev-list', '--parents', '-n', '1', mergedHead]), `${mergedHead} ${forkConcurrent} ${upstreamNext}`);
        const push = await git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/main:${forkConcurrent}`, remote(fork), `${mergedHead}:refs/heads/main`]); assert.equal(classifyLeasePush(push.code, push.out.toString(), mergedHead, 'refs/heads/main'), 'accepted');
      });
      assert.equal(await head(fork), mergedHead); assert.equal(await head(upstream), upstreamNext);
      const actual = await native(fork, '/git/commits/' + mergedHead + '?stat=false&verification=false&files=false'); assert.deepEqual(actual.parents.map((p: any) => p.sha), [forkConcurrent, upstreamNext]);
      for (const [name, bytes] of [['TRANSFER.txt', 'PRIVATE-UPSTREAM-TRANSFER\r\n'], ['UPSTREAM-NEXT.txt', 'UPSTREAM-NEXT'], ['FORK-ONLY.txt', 'PRIVATE-FORK-ONLY']]) assert.equal((await native(fork, '/contents/' + name + '?ref=' + mergedHead)).content, Buffer.from(bytes).toString('base64'));
      assert.equal(await status(upstream, '/git/commits/' + mergedHead, owner), 404); assert.deepEqual(await native(upstream, '/git/refs', owner), refsAfterSourceAdvance);
      evidence.divergentMerge = { mergedHead, parents: [forkConcurrent, upstreamNext], normalChild: true, forkContentVerified: true, upstreamMergeObjectStatus: 404, boundedSmallHistoryOnly: true };
    });
    await native(upstream, '/contents/.gitattributes', owner, content('.gitattributes', '*.txt merge=union\n'));
    await native(fork, '/contents/.gitattributes', actor, content('.gitattributes', '*.txt merge=union\n'));
    await native(upstream, '/contents/CONFLICT.txt', owner, content('CONFLICT.txt', 'PRIVATE-UPSTREAM-CONFLICT\n'));
    await native(fork, '/contents/CONFLICT.txt', actor, content('CONFLICT.txt', 'PRIVATE-FORK-CONFLICT\n'));
    const conflictUpstream = await head(upstream), conflictFork = await head(fork), conflictRefs = await native(upstream, '/git/refs', owner);
    await step('real add/add conflict is not silently union-merged despite committed attributes; neither remote ref changes and no marker tree is published', async () => {
      await withBareGit({ origin: adapter.config.giteaUrl, token: actor.accessToken! }, async git => {
        for (const [repo, expected] of [[upstream, conflictUpstream], [fork, conflictFork]] as const) {
          assert.equal((await git.run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=128', '--filter=blob:limit=65537', remote(repo), 'refs/heads/main'])).code, 0); assert.equal((await git.run(['rev-parse', 'FETCH_HEAD'])).out.toString().trim(), expected);
        }
        assert.deepEqual(await prepareForkSyncGit(git, conflictUpstream, conflictFork), { state: 'conflict' }); assert.equal((await git.run(['for-each-ref'])).out.length, 0);
      });
      assert.equal(await head(upstream), conflictUpstream); assert.equal(await head(fork), conflictFork);
      assert.deepEqual(await native(upstream, '/git/refs', owner), conflictRefs); assert.deepEqual(await native(upstream, '/pulls?state=all', owner), pullsBefore);
      evidence.conflict = { conflictUpstream, conflictFork, unionAttributeIgnored: true, noPush: true, resolutionImplemented: false };
    });
    await step('Fork-only private commit stays unavailable through upstream and real upstream revocation denies new fetch; retained Fork copy visibility is recorded separately', async () => {
      assert.equal(await status(upstream, '/git/commits/' + forkConcurrent, owner), 404);
      assert.deepEqual(await native(upstream, '/git/refs', owner), conflictRefs); assert.deepEqual(await native(upstream, '/pulls?state=all', owner), pullsBefore);
      assert.equal(refsBefore.length, refsAfterSourceAdvance.length); await service.setMember(owner, upstream, actor.user.login, null); assert.equal(await status(upstream, ''), 404);
      await withBareGit({ origin: adapter.config.giteaUrl, token: actor.accessToken! }, async git => { assert.notEqual((await git.run(['fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', remote(upstream), 'refs/heads/main'])).code, 0); });
      const forkRepoStatus = await status(fork, ''), transferredFileStatus = await status(fork, '/contents/TRANSFER.txt?ref=' + selected);
      assert.ok([200, 403, 404].includes(forkRepoStatus)); assert.ok([200, 403, 404].includes(transferredFileStatus)); evidence.revokedUpstream = { upstreamStatus: 404, newFetchDenied: true, ownForkRepoStatus: forkRepoStatus, transferredFileStatus, noAutomaticErasureClaim: true }; evidence.noForkObjectImportedIntoUpstream = true;
    }); completed = true;
  } finally { writeFileSync(path.join(work, 'fork-sync-write-native.json'), JSON.stringify({ completed, checks, evidence, nativeOnly: true, realProductOAuth: false, disposableFixturePATs: true, productImplemented: false, newBusinessCount: 0, completeR01_1: false, divergentMerge: evidence.divergentMerge ? 'NATIVE_ONLY_VERIFIED' : 'NOT_VERIFIED', conflictResolution: 'NOT_VERIFIED' }, null, 2)); }
  return `Fork sync write native prerequisite: ${checks.length} groups; bounded merge/conflict detection, not R01.1 product acceptance`;
}
