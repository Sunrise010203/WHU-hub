// All writes prepare fresh disposable fixtures. Comparison phases are GET-only and never open PRs.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Repository } from '../shared/contracts';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { inspectSyncComparison, type SyncComparisonObservation } from './fork-sync-probe';

export async function verifyForkSyncCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, unknown> = {}, cases: Array<Record<string, unknown>> = [];
  const candidates: Array<Record<string, unknown>> = [], reasons: string[] = [];
  let decision = 'NOT_COMPLETED', phase = 'fixture-setup', probeCompleted = false;
  const traffic: Array<{ phase: string; method: string; path: string }> = [];
  const rootOf = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async (root: string, suffix: string, actor: Identity, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
    traffic.push({ phase, method, path: root + suffix });
    return adapter.request<any>(root + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  };
  // Exact upstream HTTP status is recorded separately from the portal's deliberate 403/404 hiding.
  const attempt = async (root: string, suffix: string, actor: Identity) => {
    traffic.push({ phase, method: 'GET', path: root + suffix });
    const r = await fetch(adapter.config.giteaUrl + root + suffix, { headers: { Authorization: `Bearer ${actor.accessToken}`, Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    // Disposable small-graph probe only, with the same 4MiB bound as the product adapter.
    let size = 0; const chunks: Uint8Array[] = [], reader = r.body?.getReader();
    if (reader) for (;;) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('Probe response exceeds 4MiB'); } chunks.push(chunk.value); }
    let data: unknown; try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); } catch { data = undefined; }
    return { status: r.status, data };
  };
  const compare = async (repo: Repository, base: string, head: string, expected: string[]): Promise<SyncComparisonObservation> => {
    const r = await attempt(rootOf(repo), `/compare/${encodeURIComponent(base + '..' + head)}?verification=false&files=false`, contributor);
    return inspectSyncComparison(r.status, r.data, expected);
  };
  const step = async (label: string, run: () => Promise<void>) => { await run(); checks.push(label); console.log(`PASS B Fork sync probe: ${label}`); };
  const commit = async (repo: Repository, sha: string) => { const r = (await send(rootOf(repo), `/git/commits/${sha}?stat=false&verification=false&files=false`, contributor)).data; assert.equal(r.sha, sha); return r; };
  const refs = async (repo: Repository) => {
    const raw = (await send(rootOf(repo), '/git/refs', contributor)).data; assert.ok(Array.isArray(raw));
    return raw.map((r: any) => { assert.equal(typeof r.ref, 'string'); assert.match(r.object?.sha, /^[a-f0-9]{40}$/); return { ref: r.ref, sha: r.object.sha }; }).sort((a: any, b: any) => a.ref.localeCompare(b.ref));
  };
  const noPulls = async (repo: Repository) => { const raw = (await send(rootOf(repo), '/pulls?state=all&limit=20', contributor)).data; assert.deepEqual(raw, []); };
  const add = async (repo: Repository, branch: string, name: string, actor: Identity) => {
    const r = (await send(rootOf(repo), `/contents/${name}`, actor, { branch, message: 'Disposable sync graph fixture', content: Buffer.from('fixture-only\n').toString('base64') })).data;
    assert.match(r.commit?.sha, /^[a-f0-9]{40}$/); return r.commit.sha as string;
  };
  try {
    observations.version = (await send('', '/api/v1/version', owner)).data.version;
    await step('current schema declares JSON commit comparisons, not ahead/behind or merge-base fields', async () => {
      const schema = (await send('', '/swagger.v1.json', owner)).data;
      assert.ok(schema.paths['/repos/{owner}/{repo}/compare/{basehead}'].get);
      assert.deepEqual(Object.keys(schema.definitions.Compare.properties).sort(), ['commits', 'total_commits']);
      writeFileSync(path.join(work, 'fork-sync-schema.json'), JSON.stringify({ declarationOnly: true, compare: schema.paths['/repos/{owner}/{repo}/compare/{basehead}'], result: schema.definitions.Compare }, null, 2));
    });
    const upstream = await service.create(owner, { name: 'isolated-sync-upstream', description: 'Disposable no-PR sync capability', visibility: 'private' }), root = rootOf(upstream);
    await service.setMember(owner, upstream, contributor.user.login, 'read');
    const baseline = (await send(root, '/branches/main', owner)).data.commit.id as string; assert.match(baseline, /^[a-f0-9]{40}$/);
    await send(root, '/branches', owner, { new_branch_name: 'baseline', old_ref_name: baseline });
    const accepted = (await send(root, '/forks', contributor, { name: 'isolated-sync-source' })).data;
    const fork = await adapter.repo(contributor, accepted.id), source = rootOf(fork);
    for (let i = 0; i < 40; i++) {
      const r = await attempt(source, '/branches/main', contributor);
      if (r.status === 200) { assert.equal((r.data as any).commit.id, baseline); break; }
      if (i === 39) throw new Error('Disposable Fork never became ready'); await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.equal(fork.parentId, upstream.id); assert.equal(fork.ownerId, contributor.user.id); assert.equal(fork.fork, true); assert.equal(fork.visibility, upstream.visibility);
    assert.equal((await adapter.repo(contributor, upstream.id)).permissions.write, false);
    observations.identities = { upstreamRepoId: upstream.id, forkRepoId: fork.id, upstreamOwnerId: upstream.ownerId, forkOwnerId: fork.ownerId, contributorHasUpstreamWrite: false };
    await step('private source requires its own read grant; parent ownership alone is not authorization', async () => {
      assert.equal((await attempt('', `/api/v1/repositories/${fork.id}`, owner)).status, 404);
      await service.setMember(contributor, fork, owner.user.login, 'read'); assert.equal((await adapter.repo(owner, fork.id)).permissions.write, false);
    });
    await send(source, '/branches', contributor, { new_branch_name: 'topic', old_ref_name: baseline });
    const upstreamHead = await add(upstream, 'main', 'upstream-only.txt', owner), forkHead = await add(fork, 'topic', 'fork-only.txt', contributor);
    await commit(upstream, upstreamHead); await commit(fork, forkHead);
    const before = { upstream: await refs(upstream), fork: await refs(fork) }; await noPulls(upstream); await noPulls(fork);
    observations.graph = { baseline, upstreamHead, forkHead, branches: { upstream: { baseline, main: upstreamHead }, fork: { main: baseline, topic: forkHead } }, pullCount: 0 };
    phase = 'read-only-matrix';
    const graphCases = [
      { name: 'identical', upstreamBranch: 'baseline', forkBranch: 'main', u: baseline, f: baseline, upstreamOnly: [] as string[], forkOnly: [] as string[] },
      { name: 'fork-behind', upstreamBranch: 'main', forkBranch: 'main', u: upstreamHead, f: baseline, upstreamOnly: [upstreamHead], forkOnly: [] as string[] },
      { name: 'fork-ahead', upstreamBranch: 'baseline', forkBranch: 'topic', u: baseline, f: forkHead, upstreamOnly: [] as string[], forkOnly: [forkHead] },
      { name: 'both-have-unique-commits', upstreamBranch: 'main', forkBranch: 'topic', u: upstreamHead, f: forkHead, upstreamOnly: [upstreamHead], forkOnly: [forkHead] }
    ];
    for (const c of graphCases) {
      const carriers = [];
      for (const carrier of [upstream, fork]) carriers.push({ repoId: carrier.id, upstreamOnly: await compare(carrier, c.f, c.u, c.upstreamOnly), forkOnly: await compare(carrier, c.u, c.f, c.forkOnly) });
      cases.push({ name: c.name, upstreamBranch: c.upstreamBranch, forkBranch: c.forkBranch, upstreamSha: c.u, forkSha: c.f, expected: { upstreamOnly: c.upstreamOnly, forkOnly: c.forkOnly }, carriers });
    }
    checks.push('four no-PR graph cases observed in both fixed-SHA comparison carriers'); console.log('PASS B Fork sync probe: four no-PR graph cases recorded (observation, NOT capability GO)');
    const objectAvailabilityBeforeCandidates = {
      forkHeadInUpstream: (await attempt(root, `/git/commits/${forkHead}?stat=false&verification=false&files=false`, contributor)).status,
      upstreamHeadInFork: (await attempt(source, `/git/commits/${upstreamHead}?stat=false&verification=false&files=false`, contributor)).status
    };
    observations.objectAvailabilityBeforeCandidates = objectAvailabilityBeforeCandidates;
    phase = 'read-only-qualified-candidates';
    for (const carrier of [upstream, fork]) {
      candidates.push({ repoId: carrier.id, syntax: 'owner:fullSHA (NOT schema-confirmed)', upstreamOnly: await compare(carrier, `${fork.owner}:${forkHead}`, `${upstream.owner}:${upstreamHead}`, [upstreamHead]), forkOnly: await compare(carrier, `${upstream.owner}:${upstreamHead}`, `${fork.owner}:${forkHead}`, [forkHead]) });
      candidates.push({ repoId: carrier.id, syntax: 'local-fullSHA..other-owner:fullSHA (NOT schema-confirmed)', upstreamOnly: await compare(carrier, forkHead, `${upstream.owner}:${upstreamHead}`, [upstreamHead]), forkOnly: await compare(carrier, upstreamHead, `${fork.owner}:${forkHead}`, [forkHead]) });
    }
    observations.qualifiedCandidates = candidates;
    const objectAvailabilityAfterCandidates = {
      forkHeadInUpstream: (await attempt(root, `/git/commits/${forkHead}?stat=false&verification=false&files=false`, contributor)).status,
      upstreamHeadInFork: (await attempt(source, `/git/commits/${upstreamHead}?stat=false&verification=false&files=false`, contributor)).status
    };
    observations.objectAvailabilityAfterCandidates = objectAvailabilityAfterCandidates;
    await step('comparison probes leave visible refs and empty PR collections unchanged', async () => {
      assert.deepEqual(await refs(upstream), before.upstream); assert.deepEqual(await refs(fork), before.fork); await noPulls(upstream); await noPulls(fork);
      assert.ok(traffic.filter(x => x.phase.startsWith('read-only-')).every(x => x.method === 'GET'));
      observations.refsBeforeAndAfter = before; observations.readPhaseNativeMethods = ['GET'];
    });
    phase = 'fixture-source-revoke'; await service.setMember(contributor, fork, owner.user.login, null);
    phase = 'read-only-import-retention';
    await step('source revocation is distinguished from retained objects now readable through upstream', async () => {
      const sourceStatus = (await attempt('', `/api/v1/repositories/${fork.id}`, owner)).status;
      assert.equal(sourceStatus, 404);
      const importedCommit = await attempt(root, `/git/commits/${forkHead}?stat=false&verification=false&files=false`, owner);
      const importedFile = await attempt(root, `/contents/fork-only.txt?ref=${forkHead}`, owner);
      observations.sourceRevocationRetention = { upstreamOwnerSourceStatus: sourceStatus, importedForkCommitViaUpstreamStatus: importedCommit.status, importedForkFileViaUpstreamStatus: importedFile.status, forkCommitSha: importedCommit.status === 200 ? (importedCommit.data as any)?.sha : undefined };
    });
    phase = 'fixture-advance';
    const blob = (await send(source, `/contents/fork-only.txt?ref=${forkHead}`, contributor)).data.sha;
    const removed = (await send(source, '/contents/fork-only.txt', contributor, { branch: 'topic', sha: blob, message: 'Restore initial tree without restoring initial history' }, 'DELETE')).data;
    const restoredHead = removed.commit.sha as string; assert.match(restoredHead, /^[a-f0-9]{40}$/);
    await add(upstream, 'main', 'later-upstream.txt', owner);
    phase = 'read-only-fixed-and-tree';
    await step('fixed local comparisons retain original commit sets after both branches move', async () => {
      const u = await compare(upstream, baseline, upstreamHead, [upstreamHead]), f = await compare(fork, baseline, forkHead, [forkHead]);
      observations.fixedLocalAfterMoves = { upstream: u, fork: f }; assert.ok(u.matchesExpected && f.matchesExpected);
    });
    await step('matching trees do not imply matching commits or an empty commit set', async () => {
      const initial = await commit(fork, baseline), restored = await commit(fork, restoredHead);
      assert.match(initial.commit?.tree?.sha, /^[a-f0-9]{40}$/); assert.match(restored.commit?.tree?.sha, /^[a-f0-9]{40}$/);
      assert.equal(restored.commit.tree.sha, initial.commit.tree.sha); assert.notEqual(restoredHead, baseline);
      const comparison = await compare(fork, baseline, restoredHead, [forkHead, restoredHead]);
      observations.sameTreeDifferentHistory = { baseline, restoredHead, treeSha: initial.commit.tree.sha, comparison }; assert.equal(comparison.matchesExpected, true);
    });
    await step('missing objects and revocation are recorded as errors, never invented zero commits', async () => {
      const missing = await compare(upstream, baseline, '0'.repeat(40), []); assert.equal(missing.valid, false);
      phase = 'fixture-revoke'; await service.setMember(owner, upstream, contributor.user.login, null);
      phase = 'read-only-revoked'; const revoked = await compare(upstream, baseline, upstreamHead, []); assert.equal(revoked.status, 404); assert.equal(revoked.valid, false);
      assert.equal((await adapter.repo(contributor, fork.id)).id, fork.id); observations.rejections = { missing, revoked };
    });
    const divergent = cases.find(c => c.name === 'both-have-unique-commits')!;
    const directWorks = (divergent.carriers as Array<{ upstreamOnly: SyncComparisonObservation; forkOnly: SyncComparisonObservation }>).some(c => c.upstreamOnly.matchesExpected && c.forkOnly.matchesExpected);
    const qualifiedWorks = candidates.some(c => (c.upstreamOnly as SyncComparisonObservation).matchesExpected && (c.forkOnly as SyncComparisonObservation).matchesExpected);
    const objectsImported = objectAvailabilityBeforeCandidates.forkHeadInUpstream === 404 && objectAvailabilityAfterCandidates.forkHeadInUpstream === 200 || objectAvailabilityBeforeCandidates.upstreamHeadInFork === 404 && objectAvailabilityAfterCandidates.upstreamHeadInFork === 200;
    if (!directWorks && !qualifiedWorks) reasons.push('Ordinary no-PR direct Fork with unique commits on both sides cannot provide the required two fixed-SHA commit sets, in either repository or the focused owner:SHA candidates.');
    if (objectsImported) reasons.push('Qualified comparison GETs made foreign private commit objects addressable in the other repository without any PR/ref creation. This is not a side-effect-free read-only preview; source revocation cannot remove the imported copy. C review/new design required before implementation.');
    decision = objectsImported || !directWorks && !qualifiedWorks ? 'NO_GO' : 'INCOMPLETE';
    if (decision === 'INCOMPLETE') reasons.push('Small graph candidate observed; exact repository-ID binding, merge graph, large-set completeness and unrelated-history gates still need execution before GO.');
    observations.requiredDivergentCase = { directWorks, qualifiedWorks, objectsImported };
    observations.deferred = ['exact cross-repository ID binding beyond the observed syntax', 'large-set completeness beyond display limits', 'merge graph and unrelated rewritten history', 'product service/route/flag', 'real OAuth sync preview and complete integration'];
    console.log(`B Fork sync capability decision: ${decision}; no product endpoint or flag implemented.`);
    probeCompleted = true;
    return `B Fork sync: ${checks.length} native observation checks; decision=${decision}; NOT portal/OAuth acceptance`;
  } finally {
    writeFileSync(path.join(work, 'b-fork-sync-capabilities.json'), JSON.stringify({ clientDate: '2026-11-06', timestamp: new Date().toISOString(), isolated: true, probeCompleted, decision, checks, cases, reasons, observations, nativeProbeOnly: true, productImplemented: false, newModelRunnerOrProjectExecution: false, scope: 'FORK_SYNC_NATIVE_GATE_ONLY; negative capability observations are NOT feature acceptance' }, null, 2));
  }
}
