// Native probes only: invoked by the fresh isolated harness, never against hosted projects.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

interface NativeRepo {
  id: number; name: string; private: boolean; fork: boolean;
  owner: { id: number; login: string }; parent?: { id: number };
}
interface Branch { name: string; commit: { id: string } }
interface Changed { commit: { sha: string } }
interface Pull {
  number: number; user: { id: number }; state: string;
  base: { ref: string; sha: string; repo: { id: number } };
  head: { ref: string; sha: string; repo: { id: number } };
}

export async function verifyForkCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, outsider: Identity, work: string) {
  const startedAt = new Date().toISOString(), checks: Array<{ name: string; status: 'PASS' | 'FAIL' }> = [];
  const observations: string[] = [], statuses: Record<string, number[]> = {}, snapshots: Record<string, string | number> = {};
  const { data: version } = await adapter.request<{ version: string }>('/api/v1/version', owner);
  const rootOf = (repo: { owner: string; name: string }) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async <T>(endpoint: string, identity: Identity, method = 'GET', body?: unknown) => (await adapter.request<T>(endpoint, identity, {
    method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  })).data;
  // Preserve raw statuses; never copy native error bodies, request headers or credentials to reports.
  const attempt = async <T>(endpoint: string, identity: Identity, method = 'GET', body?: unknown) => {
    const response = await fetch(adapter.config.giteaUrl + endpoint, {
      method, redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${identity.accessToken}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    if (!response.ok) { await response.body?.cancel(); return { status: response.status, data: undefined }; }
    return { status: response.status, data: await response.json() as T };
  };
  const step = async (name: string, run: () => Promise<void>) => {
    try { await run(); checks.push({ name, status: 'PASS' }); console.log(`PASS B forks: ${name}`); }
    catch (error) { checks.push({ name, status: 'FAIL' }); throw error; }
  };
  const head = (root: string, name: string, actor: Identity) => send<Branch>(`${root}/branches/${encodeURIComponent(name)}`, actor).then(branch => branch.commit.id);
  const addFile = (root: string, branch: string, name: string, text: string, actor: Identity) => send<Changed>(`${root}/contents/${encodeURIComponent(name)}`, actor, 'POST', {
    branch, message: 'Disposable Fork capability fixture', content: Buffer.from(text).toString('base64')
  });
  try {
    await step('schema documents accepted Fork and branch-tracking PR inputs without a creation SHA precondition', async () => {
      const schema = await send<{ definitions: Record<string, { properties: Record<string, unknown> }>; paths: Record<string, { post: { responses: Record<string, unknown> } }> }>('/swagger.v1.json', owner);
      const forkFields = Object.keys(schema.definitions.CreateForkOption.properties).sort(), pullFields = Object.keys(schema.definitions.CreatePullRequestOption.properties).sort();
      assert.deepEqual(forkFields, ['name', 'organization']); assert.ok(pullFields.includes('head') && pullFields.includes('base'));
      assert.ok(!pullFields.some(field => /sha|commit/.test(field))); assert.ok(schema.paths['/repos/{owner}/{repo}/forks'].post.responses['202']);
      observations.push(`CreateForkOption: ${forkFields.join(', ')}. CreatePullRequestOption: ${pullFields.join(', ')}. No documented fixed-SHA creation precondition; not a proof of global CAS semantics.`);
    });
    const repo = await service.create(owner, { name: 'isolated-b-fork-upstream', description: 'Disposable Fork permission probes', visibility: 'private' }), root = rootOf(repo);
    snapshots.upstreamId = repo.id;
    const seeded = await addFile(root, 'main', 'before-fork.txt', 'old private copy\n', owner), baseline = seeded.commit.sha;
    snapshots.baseSha = baseline;
    await step('unrelated identity cannot read or Fork an inaccessible private upstream', async () => {
      const read = await attempt(root, outsider), fork = await attempt(`${root}/forks`, outsider, 'POST', { name: 'forbidden-fork' });
      statuses.noAccess = [read.status, fork.status]; assert.ok(statuses.noAccess.every(status => [403, 404].includes(status)));
      assert.equal((await attempt(`/api/v1/repos/${encodeURIComponent(outsider.user.login)}/forbidden-fork`, outsider)).status, 404);
      observations.push('No-access actor uses a fresh repository-write PAT but lacks issue-write scope; this check covers repository read/Fork, not PR authorization inferred from missing issue scope.');
    });
    await service.setMember(owner, repo, contributor.user.login, 'read');
    const unrelated = await service.create(contributor, { name: 'isolated-b-fork-collision', description: 'Unrelated same-name collision fixture', visibility: 'private' }), unrelatedRoot = rootOf(unrelated);
    const unrelatedSha = await head(unrelatedRoot, 'main', contributor);
    await step('same-name non-Fork collision is rejected and never adopted or overwritten', async () => {
      const result = await attempt(`${root}/forks`, contributor, 'POST', { name: unrelated.name }); statuses.nameCollision = [result.status];
      assert.equal(result.status, 409);
      const actual = await send<NativeRepo>(`/api/v1/repositories/${unrelated.id}`, contributor);
      assert.equal(actual.id, unrelated.id); assert.equal(actual.fork, false); assert.ok(!actual.parent);
      assert.equal(await head(unrelatedRoot, 'main', contributor), unrelatedSha);
    });
    let fork!: NativeRepo, forkRoot = '';
    await step('accepted private Fork becomes readable with exact parent, owner, repo ID and baseline SHA', async () => {
      const accepted = await attempt<NativeRepo>(`${root}/forks`, contributor, 'POST', { name: 'isolated-b-fork-source' });
      statuses.forkAccepted = [accepted.status]; assert.equal(accepted.status, 202); assert.ok(accepted.data);
      fork = accepted.data; forkRoot = rootOf({ owner: fork.owner.login, name: fork.name });
      assert.equal(fork.name, 'isolated-b-fork-source'); assert.equal(fork.owner.login, contributor.user.login);
      assert.equal(fork.owner.id, contributor.user.id); assert.equal(fork.parent?.id, repo.id); assert.equal(fork.private, true); assert.equal(fork.fork, true);
      let ready = false;
      statuses.readiness = [];
      for (let i = 0; i < 40; i++) {
        const metadata = await attempt<NativeRepo>(`/api/v1/repositories/${fork.id}`, contributor), branch = await attempt<Branch>(`${forkRoot}/branches/main`, contributor);
        statuses.readiness.push(metadata.status, branch.status);
        if (metadata.status === 200 && branch.status === 200) {
          assert.equal(metadata.data?.id, fork.id); assert.equal(metadata.data?.parent?.id, repo.id);
          assert.equal(metadata.data?.name, fork.name); assert.equal(metadata.data?.owner.login, contributor.user.login);
          assert.equal(metadata.data?.owner.id, contributor.user.id); assert.equal(metadata.data?.private, true); assert.equal(metadata.data?.fork, true);
          assert.equal(branch.data?.commit.id, baseline); ready = true; snapshots.readinessPolls = i + 1; break;
        }
        assert.ok([200, 404, 409, 422].includes(metadata.status) && [200, 404, 409, 422].includes(branch.status));
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      assert.ok(ready, 'bounded read-only readiness polling must finish'); snapshots.forkId = fork.id;
      const forks = await send<NativeRepo[]>(`${root}/forks?page=1&limit=20`, contributor);
      assert.equal(forks.filter(item => item.id === fork.id && item.parent?.id === repo.id).length, 1);
      observations.push('202 is acceptance, not clone readiness. Polls verify exact ID/parent/owner/privacy and default-branch SHA; small-fixture readiness does not prove large-repository latency or timeout behavior. No POST retry.');
    });
    await step('read-only upstream contributor owns a writable Fork but cannot change upstream refs', async () => {
      assert.equal((await adapter.repo(contributor, repo.id)).permissions.write, false); assert.equal((await adapter.repo(contributor, fork.id)).permissions.write, true);
      const denied = await attempt(`${root}/branches`, contributor, 'POST', { new_branch_name: 'forbidden-upstream-write', old_ref_name: baseline });
      statuses.readOnlyWrite = [denied.status]; assert.equal(denied.status, 403);
      assert.equal((await attempt(`${root}/branches/forbidden-upstream-write`, owner)).status, 404); assert.equal(await head(root, 'main', owner), baseline);
    });
    await step('duplicate Fork is rejected without changing source ID, relation or refs', async () => {
      const duplicate = await attempt(`${root}/forks`, contributor, 'POST', { name: fork.name }); statuses.duplicateFork = [duplicate.status];
      assert.equal(duplicate.status, 409);
      const actual = await send<NativeRepo>(forkRoot, contributor); assert.equal(actual.id, fork.id); assert.equal(actual.parent?.id, repo.id);
      assert.equal(await head(forkRoot, 'main', contributor), baseline);
    });
    const branchName = 'feature/贡献';
    await send(`${forkRoot}/branches`, contributor, 'POST', { new_branch_name: branchName, old_ref_name: baseline });
    const old = await addFile(forkRoot, branchName, 'contribution.txt', 'first contribution\n', contributor);
    snapshots.headBeforeRequest = old.commit.sha;
    const moved = await addFile(forkRoot, branchName, 'before-pr.txt', 'head advances before PR creation\n', contributor);
    snapshots.headAtCreate = moved.commit.sha;
    const input = { base: 'main', head: `${contributor.user.login}:${branchName}`, title: 'Native cross-Fork capability only', body: 'No portal endpoint or production enablement', allow_maintainer_edit: false };
    let pull!: Pull;
    const verifyPull = (value: Pull, sha: string) => {
      assert.equal(value.base.repo.id, repo.id); assert.equal(value.head.repo.id, fork.id);
      assert.equal(value.base.ref, 'main'); assert.equal(value.head.ref, branchName); assert.equal(value.base.sha, baseline); assert.equal(value.head.sha, sha);
    };
    await step('read-only upstream actor creates a cross-Fork PR with verified dual repo IDs and current SHAs', async () => {
      const result = await attempt<Pull>(`${root}/pulls`, contributor, 'POST', input); statuses.pullCreate = [result.status];
      assert.equal(result.status, 201); assert.ok(result.data); pull = result.data; verifyPull(pull, moved.commit.sha);
      assert.equal(pull.user.id, contributor.user.id); assert.notEqual(pull.head.sha, old.commit.sha); snapshots.pullNumber = pull.number;
      verifyPull(await send<Pull>(`${root}/pulls/${pull.number}`, contributor), moved.commit.sha);
      observations.push('Native PR creation uses the live source branch, not a previously read SHA. Future portal expected SHAs can support pre/post validation only, not atomic global CAS; PR tracks the branch afterward.');
    });
    await step('duplicate open PR request is rejected and does not create a second PR', async () => {
      const result = await attempt(`${root}/pulls`, contributor, 'POST', input); statuses.duplicatePull = [result.status]; assert.equal(result.status, 409);
      const pulls = await send<Pull[]>(`${root}/pulls?state=all&limit=20`, owner); assert.equal(pulls.length, 1); assert.equal(pulls[0].number, pull.number);
      verifyPull(pulls[0], moved.commit.sha);
    });
    await step('owner-colon-branch cannot select a branch existing only in an unrelated repository', async () => {
      await send(`${unrelatedRoot}/branches`, contributor, 'POST', { new_branch_name: 'unrelated-only', old_ref_name: unrelatedSha });
      await addFile(unrelatedRoot, 'unrelated-only', 'unrelated.txt', 'not a Fork\n', contributor);
      const result = await attempt(`${root}/pulls`, contributor, 'POST', { ...input, head: `${contributor.user.login}:unrelated-only` }); statuses.unrelatedSource = [result.status];
      assert.ok([404, 422].includes(result.status)); assert.equal((await send<Pull[]>(`${root}/pulls?state=all&limit=20`, owner)).length, 1);
      observations.push('Native head syntax names an owner plus branch, not a repository ID. Explicit portal headRepoId must be checked against the native resolved head.repo.id; unrelated repositories are not accepted as source by assumption.');
    });
    let currentHead = '';
    await step('open PR follows later source commits while old immutable content remains addressable', async () => {
      const changed = await addFile(forkRoot, branchName, 'after-pr.txt', 'head advances after PR creation\n', contributor); currentHead = changed.commit.sha; snapshots.headAfterCreate = currentHead;
      let updated = false;
      for (let i = 0; i < 40; i++) {
        const current = await send<Pull>(`${root}/pulls/${pull.number}`, contributor);
        if (current.head.sha === currentHead) { verifyPull(current, currentHead); updated = true; break; }
        assert.equal(current.head.sha, moved.commit.sha); await new Promise(resolve => setTimeout(resolve, 250));
      }
      assert.ok(updated, 'PR head should follow the changed source branch within bounded read polling');
      assert.equal((await adapter.file(contributor, fork.id, old.commit.sha, 'contribution.txt')).content, 'first contribution\n');
      assert.equal(await head(root, 'main', owner), baseline);
    });
    await service.setMember(owner, repo, contributor.user.login, null);
    await step('revoked actor cannot read upstream repository, refs, files or PR, nor Fork or open a new PR', async () => {
      statuses.revokedUpstream = [];
      for (const suffix of ['', '/branches/main', `/contents/before-fork.txt?ref=${baseline}`, `/pulls/${pull.number}`]) {
        statuses.revokedUpstream.push((await attempt(root + suffix, contributor)).status);
      }
      statuses.revokedUpstream.push((await attempt(`${root}/forks`, contributor, 'POST', { name: 'revoked-new-fork' })).status);
      statuses.revokedUpstream.push((await attempt(`${root}/pulls`, contributor, 'POST', input)).status);
      assert.ok(statuses.revokedUpstream.every(status => [403, 404].includes(status)));
      assert.equal((await send<Pull[]>(`${root}/pulls?state=all&limit=20`, owner)).length, 1);
    });
    await step('post-revocation Fork visibility and old-copy retention are classified without assuming deletion', async () => {
      const fresh = await addFile(root, 'main', 'after-revocation.txt', 'new upstream-only private content\n', owner); snapshots.upstreamAfterRevocation = fresh.commit.sha;
      const byId = await attempt<NativeRepo>(`/api/v1/repositories/${fork.id}`, contributor), byName = await attempt<NativeRepo>(forkRoot, contributor);
      statuses.revokedForkMetadata = [byId.status, byName.status]; assert.equal(byId.status, byName.status);
      assert.ok([200, 403, 404].includes(byId.status));
      if (byId.status === 200) {
        assert.equal(byId.data?.id, fork.id); assert.equal(byId.data?.private, true); assert.equal(byId.data?.owner.id, contributor.user.id);
        assert.equal(await head(forkRoot, branchName, contributor), currentHead);
        const oldCopy = await send<{ content: string }>(`${forkRoot}/contents/before-fork.txt?ref=${baseline}`, contributor);
        assert.equal(Buffer.from(oldCopy.content, 'base64').toString('utf8'), 'old private copy\n');
        observations.push('After upstream collaborator removal, contributor still reads their private Fork and pre-revocation copied content. Upstream revocation is NOT Fork deletion or erasure of already copied data; C must approve retention policy before private Fork enablement.');
      } else {
        observations.push('After upstream revocation the Fork is not readable by its former contributor through these API lookups. This does not prove physical deletion or removal from every transport/cache.');
      }
      const upstream = await attempt(`${root}/contents/after-revocation.txt?ref=${fresh.commit.sha}`, contributor);
      const throughFork = await attempt(`${forkRoot}/contents/after-revocation.txt?ref=${fresh.commit.sha}`, contributor);
      statuses.newContentAfterRevocation = [upstream.status, throughFork.status];
      assert.ok(statuses.newContentAfterRevocation.every(status => [403, 404].includes(status)));
      assert.equal(await head(unrelatedRoot, 'main', contributor), unrelatedSha);
      observations.push('New post-revocation upstream file is denied via both tested upstream/Fork contents API paths. Only this fixture and these API paths were tested, not Git/SSH/raw/archive/search/cache channels; no force-sync, deletion or automatic merge was run.');
    });
    return `B Forks: ${checks.length} real native checks (identity/relation/privacy/readiness, collisions, dual-repo PR, live head, duplicates, unrelated source and revocation/retention; NO new portal endpoints)`;
  } finally {
    writeFileSync(path.join(work, 'b-fork-capabilities.json'), JSON.stringify({ startedAt, finishedAt: new Date().toISOString(), giteaVersion: version.version, isolated: true,
      scope: 'Native API only; fresh disposable CLI PATs, no new portal endpoints/UI, no model/Runner/project execution', checks, statuses, snapshots, observations }, null, 2));
  }
}
