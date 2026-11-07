// Runs only inside verify-collaboration's new isolated Gitea, never against existing projects.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import { PortalError, type Identity } from '../server/domain';

interface Content { sha: string; content: string }
interface Branch { name: string; commit: { id: string } }
interface Changed { commit: { sha: string } }
interface NativeRepo { id: number; private: boolean; fork: boolean; parent: { id: number }; owner: { login: string }; name: string }
interface NativePull { number: number; base: { repo: { id: number } }; head: { sha: string; repo: { id: number } } }

export async function verifyRepositoryCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, work: string) {
  const checks: Array<{ name: string; status: 'PASS' | 'FAIL' }> = [];
  const observations: string[] = [];
  const startedAt = new Date().toISOString();
  const { data: version } = await adapter.request<{ version: string }>('/api/v1/version', owner);
  const repo = await service.create(owner, { name: 'isolated-b-capabilities', description: 'Disposable B-role API probes; no existing data', visibility: 'private' });
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const encode = (value: string) => Buffer.from(value).toString('base64');
  const filePath = (name: string) => name.split('/').map(encodeURIComponent).join('/');
  const send = async <T>(suffix: string, method = 'GET', body?: unknown, identity = owner, prefix = root): Promise<T> => (await adapter.request<T>(prefix + suffix, identity, {
    method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  })).data;
  const head = (branch: string, identity = owner, prefix = root) => send<Branch>(`/branches/${encodeURIComponent(branch)}`, 'GET', undefined, identity, prefix).then(result => result.commit.id);
  const content = (name: string, ref: string) => send<Content>(`/contents/${filePath(name)}?${new URLSearchParams({ ref })}`);
  // Preserve upstream HTTP status without including response bodies or credentials in the report.
  const attempt = async (suffix: string, method: string, body: unknown, identity = owner) => {
    const response = await fetch(adapter.config.giteaUrl + root + suffix, {
      method, redirect: 'manual', signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${identity.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const status = response.status; await response.body?.cancel(); return status;
  };
  const step = async (name: string, run: () => Promise<void>) => {
    try { await run(); checks.push({ name, status: 'PASS' }); console.log(`PASS B: ${name}`); }
    catch (error) { checks.push({ name, status: 'FAIL' }); throw error; }
  };
  const absent = (name: string, commit: string) => assert.rejects(adapter.file(owner, repo.id, commit, name), (error: unknown) => error instanceof PortalError && error.status === 404);
  try {
    const { data: schema } = await adapter.request<{ definitions: Record<string, { properties: Record<string, unknown> }> }>('/swagger.v1.json', owner);
    const changeFields = Object.keys(schema.definitions.ChangeFilesOptions.properties);
    assert.ok(!changeFields.includes('expected_head_sha'));
    observations.push(`ChangeFilesOptions fields: ${changeFields.sort().join(', ')}. No documented whole-branch expected-head precondition.`);
    await send('/contents', 'POST', { branch: 'main', message: 'Seed disposable API fixtures', files: [
      { operation: 'create', path: 'keep.txt', content: encode('original\n') },
      { operation: 'create', path: 'remove.txt', content: encode('delete fixture\n') }
    ] });
    const baseline = await head('main');
    await step('branch creation uses pinned commit, not moving main; duplicate branch is rejected', async () => {
      await send('/contents/unrelated.txt', 'POST', { branch: 'main', message: 'Move main after snapshot', content: encode('new upstream commit\n') });
      assert.notEqual(await head('main'), baseline);
      await send('/branches', 'POST', { new_branch_name: 'b-edit', old_ref_name: baseline });
      assert.equal(await head('b-edit'), baseline);
      assert.equal(await attempt('/branches', 'POST', { new_branch_name: 'b-edit', old_ref_name: baseline }), 409);
      assert.equal(await head('b-edit'), baseline);
    });
    await step('create/update/delete including Unicode paths are one real atomic commit', async () => {
      const keep = await content('keep.txt', baseline), remove = await content('remove.txt', baseline);
      const changed = await send<Changed>('/contents', 'POST', { branch: 'b-edit', force_push: false, message: 'Atomic Unicode fixture', files: [
        { operation: 'update', path: 'keep.txt', sha: keep.sha, content: encode('updated\n') },
        { operation: 'delete', path: 'remove.txt', sha: remove.sha },
        { operation: 'create', path: 'docs/设计 说明.md', content: encode('# Unicode fixture\n') }
      ] });
      assert.equal(await head('b-edit'), changed.commit.sha);
      const commit = await send<{ parents: Array<{ sha: string }> }>(`/git/commits/${changed.commit.sha}`);
      assert.equal(commit.parents.length, 1); assert.equal(commit.parents[0].sha, baseline);
      assert.equal((await adapter.file(owner, repo.id, changed.commit.sha, 'keep.txt')).content, 'updated\n');
      assert.equal((await adapter.file(owner, repo.id, changed.commit.sha, 'docs/设计 说明.md')).content, '# Unicode fixture\n');
      await absent('remove.txt', changed.commit.sha);
      assert.equal((await adapter.file(owner, repo.id, baseline, 'keep.txt')).content, 'original\n');
    });
    await step('invalid operation rolls back the entire multi-file request', async () => {
      const before = await head('b-edit');
      const status = await attempt('/contents', 'POST', { branch: 'b-edit', message: 'Must not partially apply', files: [
        { operation: 'create', path: 'must-not-exist.txt', content: encode('must roll back\n') },
        { operation: 'update', path: 'keep.txt', sha: '0'.repeat(40), content: encode('invalid stale blob\n') }
      ] });
      assert.equal(status, 422); assert.equal(await head('b-edit'), before);
      await absent('must-not-exist.txt', before);
    });
    await step('simultaneous edits to the same blob accept exactly one writer', async () => {
      const before = await head('b-edit'), original = await content('keep.txt', before);
      const statuses = await Promise.all(['writer one\n', 'writer two\n'].map(value => attempt('/contents', 'POST', {
        branch: 'b-edit', force_push: false, message: 'Concurrent fixture', files: [{ operation: 'update', path: 'keep.txt', sha: original.sha, content: encode(value) }]
      })));
      observations.push(`Concurrent same-blob upstream HTTP statuses: ${statuses.sort().join(', ')}.`);
      console.log(`B concurrent HTTP statuses: ${statuses.join(', ')}`);
      assert.equal(statuses.filter(status => status === 201).length, 1);
      assert.equal(statuses.filter(status => [403, 409, 422].includes(status)).length, 1);
      const after = await head('b-edit'), commit = await send<{ parents: Array<{ sha: string }> }>(`/git/commits/${after}`);
      assert.equal(commit.parents[0].sha, before);
      assert.ok(['writer one\n', 'writer two\n'].includes((await adapter.file(owner, repo.id, after, 'keep.txt')).content!));
      observations.push('The losing concurrent writer may receive native 403, not just 409/422. Existing GiteaAdapter hides 403 as NOT_FOUND; do not infer a precise conflict or permission cause from that mapping.');
    });
    await step('a previously valid but now stale blob is rejected without changing branch head', async () => {
      const original = await content('keep.txt', baseline), before = await head('b-edit');
      const status = await attempt('/contents', 'POST', { branch: 'b-edit', message: 'Old valid blob must be rejected', files: [
        { operation: 'update', path: 'keep.txt', sha: original.sha, content: encode('must not overwrite\n') }
      ] });
      observations.push(`Sequential stale-blob upstream HTTP status: ${status}.`);
      assert.ok([403, 409, 422].includes(status)); assert.equal(await head('b-edit'), before);
    });
    await step('blob SHA does NOT enforce whole-branch expected-head concurrency', async () => {
      const staleHead = await head('b-edit'), unchangedBlob = await content('keep.txt', staleHead);
      await send('/contents/another-file.txt', 'POST', { branch: 'b-edit', message: 'Another writer changes a different file', content: encode('parallel addition\n') });
      const advancedHead = await head('b-edit'); assert.notEqual(advancedHead, staleHead);
      const changed = await send<Changed>('/contents', 'POST', { branch: 'b-edit', message: 'Old blob remains valid on newer head', files: [
        { operation: 'update', path: 'keep.txt', sha: unchangedBlob.sha, content: encode('accepted despite branch movement\n') }
      ] });
      const commit = await send<{ parents: Array<{ sha: string }> }>(`/git/commits/${changed.commit.sha}`);
      assert.equal(commit.parents[0].sha, advancedHead);
      assert.equal((await adapter.file(owner, repo.id, changed.commit.sha, 'another-file.txt')).content, 'parallel addition\n');
      observations.push('A matching old blob SHA is accepted after another file advances the branch. Do not promise atomic whole-head compare-and-swap with contents API; use a fresh pinned branch for the first web-write slice.');
    });
    await service.setMember(owner, repo, contributor.user.login, 'read');
    await step('read-only member cannot create branches or commit files through native API', async () => {
      assert.equal((await adapter.repo(contributor, repo.id)).permissions.write, false);
      const before = await head('main');
      const write = await attempt('/contents', 'POST', { branch: 'main', message: 'Read-only forbidden', files: [
        { operation: 'create', path: 'readonly-must-not-exist.txt', content: encode('forbidden\n') }
      ] }, contributor);
      const branch = await attempt('/branches', 'POST', { new_branch_name: 'readonly-forbidden', old_ref_name: before }, contributor);
      assert.equal(write, 403); assert.equal(branch, 403); assert.equal(await head('main'), before);
      await absent('readonly-must-not-exist.txt', before);
      observations.push(`Read-only native write/branch HTTP statuses: ${write}/${branch}.`);
    });
    await step('protected main refuses owner writes through single- and multi-file APIs', async () => {
      await send('/branch_protections', 'POST', { rule_name: 'main', enable_push: false, enable_force_push: false, block_admin_merge_override: true });
      const before = await head('main');
      const single = await attempt('/contents/protected-single.txt', 'POST', { branch: 'main', message: 'Protection fixture', content: encode('forbidden\n') });
      const batch = await attempt('/contents', 'POST', { branch: 'main', message: 'Protection fixture', files: [
        { operation: 'create', path: 'protected-batch.txt', content: encode('forbidden\n') }
      ] });
      assert.equal(single, 403); assert.equal(batch, 403); assert.equal(await head('main'), before);
      await absent('protected-single.txt', before); await absent('protected-batch.txt', before);
    });
    let fork: NativeRepo, forkRoot: string, pull: NativePull;
    await step('private fork retains parent relation and read-only upstream access can open cross-fork PR', async () => {
      fork = await send<NativeRepo>('/forks', 'POST', { name: 'isolated-b-fork' }, contributor);
      assert.equal(fork.private, true); assert.equal(fork.fork, true); assert.equal(fork.parent.id, repo.id);
      forkRoot = `/api/v1/repos/${encodeURIComponent(fork.owner.login)}/${encodeURIComponent(fork.name)}`;
      let ready = false;
      for (let i = 0; i < 40; i++) {
        try { await head('main', contributor, forkRoot); ready = true; break; }
        catch (error) { if (!(error instanceof PortalError && [404, 409, 422].includes(error.status))) throw error; await new Promise(resolve => setTimeout(resolve, 250)); }
      }
      assert.ok(ready, 'fork should be initialized within 10 seconds');
      await send('/branches', 'POST', { new_branch_name: 'contribution', old_ref_name: await head('main', contributor, forkRoot) }, contributor, forkRoot);
      const written = await send<Changed>('/contents/review.txt', 'POST', { branch: 'contribution', message: 'Cross-fork review fixture', content: encode('line review fixture\n') }, contributor, forkRoot);
      pull = await send<NativePull>('/pulls', 'POST', { base: 'main', head: `${contributor.user.login}:contribution`, title: 'Cross-fork native capability', body: 'Native probe only; portal cross-fork support is not implemented' }, contributor);
      assert.equal(pull.base.repo.id, repo.id); assert.equal(pull.head.repo.id, fork.id); assert.equal(pull.head.sha, written.commit.sha);
      observations.push('Native read-only upstream collaborator can create a cross-fork PR. Current portal requires upstream write for PR creation and exposes branch-name head only; integration needs an explicit cross-fork contract, not weakening validRef.');
    });
    await step('line review records path, line and commit on a real cross-fork PR', async () => {
      const review = await send<{ id: number; commit_id: string }>(`/pulls/${pull!.number}/reviews`, 'POST', {
        event: 'COMMENT', body: 'Native line review probe', commit_id: pull!.head.sha,
        comments: [{ path: 'review.txt', new_position: 1, old_position: 0, body: 'Check this exact added line' }]
      });
      assert.equal(review.commit_id, pull!.head.sha);
      const comments = await send<Array<{ path: string; position: number; commit_id: string; body: string }>>(`/pulls/${pull!.number}/reviews/${review.id}/comments`);
      assert.equal(comments.length, 1); assert.equal(comments[0].path, 'review.txt'); assert.equal(comments[0].position, 1);
      assert.equal(comments[0].commit_id, pull!.head.sha); assert.equal(comments[0].body, 'Check this exact added line');
    });
    await step('removing collaborator denies the next upstream read', async () => {
      await service.setMember(owner, repo, contributor.user.login, null);
      await assert.rejects(adapter.repo(contributor, repo.id), (error: unknown) => error instanceof PortalError && error.status === 404);
      observations.push('Revocation probe covers upstream reads only; fork retention/deletion policy and all Git/download channels require separate tests.');
    });
    return `B foundation: ${checks.length} real native API probes (pinned branch, atomic files, concurrency limits, permissions, protection, private fork, cross-fork PR, line review)`;
  } finally {
    writeFileSync(path.join(work, 'b-capabilities.json'), JSON.stringify({ startedAt, finishedAt: new Date().toISOString(), giteaVersion: version.version, isolated: true, scope: 'native Gitea API only; no new portal endpoints, no model, no Runner', checks, observations }, null, 2));
  }
}
