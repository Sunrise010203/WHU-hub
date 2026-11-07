// Native probes only, called in verify-collaboration's fresh isolated Gitea; no portal feature or real project data.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

interface Branch { name: string; commit: { id: string } }
interface Tag { name: string; id: string; message: string; commit: { sha: string } }
interface Ref { ref: string; object: { type: string; sha: string } }

export async function verifyRefCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const startedAt = new Date().toISOString(), checks: Array<{ name: string; status: 'PASS' | 'FAIL' }> = [], observations: string[] = [];
  const statuses: Record<string, number[]> = {};
  const { data: version } = await adapter.request<{ version: string }>('/api/v1/version', owner);
  const repo = await service.create(owner, { name: 'isolated-b-refs', description: 'Disposable branch and tag API probes', visibility: 'private' });
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async <T>(suffix: string, method = 'GET', body?: unknown, identity = owner) => (await adapter.request<T>(root + suffix, identity, {
    method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  })).data;
  // Raw statuses stay local and contain no response body on failure; adapter otherwise hides native 403 as 404.
  const attempt = async <T>(suffix: string, body?: unknown, identity = owner, method = 'POST') => {
    const response = await fetch(adapter.config.giteaUrl + root + suffix, {
      method, redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${identity.accessToken}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    if (!response.ok) { await response.body?.cancel(); return { status: response.status, data: undefined }; }
    return { status: response.status, data: await response.json() as T };
  };
  const branch = (name: string, identity = owner) => send<Branch>(`/branches/${encodeURIComponent(name)}`, 'GET', undefined, identity);
  const tag = (name: string, identity = owner) => send<Tag>(`/tags/${encodeURIComponent(name)}`, 'GET', undefined, identity);
  const ref = async (kind: 'heads' | 'tags', name: string) => {
    const full = `refs/${kind}/${name}`, items = await send<Ref[]>(`/git/refs/${kind}/${encodeURIComponent(name)}`);
    const exact = items.filter(item => item.ref === full); assert.equal(exact.length, 1); return exact[0];
  };
  const createBranch = (name: string, sha: string) => send<Branch>('/branches', 'POST', { new_branch_name: name, old_ref_name: sha });
  const createTag = (name: string, sha: string, message = '') => send<Tag>('/tags', 'POST', { tag_name: name, target: sha, message });
  const step = async (name: string, run: () => Promise<void>) => {
    try { await run(); checks.push({ name, status: 'PASS' }); console.log(`PASS B refs: ${name}`); }
    catch (error) { checks.push({ name, status: 'FAIL' }); throw error; }
  };
  let baseline = '', advanced = '', annotatedId = '';
  try {
    await step('schema identifies fixed-ref creation fields and no documented conditional deletion parameter', async () => {
      const { data: schema } = await adapter.request<{ definitions: Record<string, { properties: Record<string, unknown> }>; paths: Record<string, { delete: { parameters: Array<{ in: string; name: string }> } }> }>('/swagger.v1.json', owner);
      const branchFields = Object.keys(schema.definitions.CreateBranchRepoOption.properties), tagFields = Object.keys(schema.definitions.CreateTagOption.properties);
      assert.ok(branchFields.includes('old_ref_name')); assert.ok(tagFields.includes('target'));
      for (const endpoint of ['/repos/{owner}/{repo}/branches/{branch}', '/repos/{owner}/{repo}/tags/{tag}']) {
        const parameters = schema.paths[endpoint].delete.parameters;
        assert.ok(parameters.every(parameter => parameter.in === 'path'));
      }
      observations.push(`CreateBranchRepoOption: ${branchFields.sort().join(', ')}; CreateTagOption: ${tagFields.sort().join(', ')}.`);
      observations.push('Branch/tag DELETE schema has path parameters only, no documented expected-SHA/CAS. No delete/rename/force-update is executed or proposed in the first portal slice; absence from schema alone is not a proof of runtime semantics.');
    });
    baseline = (await branch('main')).commit.id;
    await send('/contents/advance.txt', 'POST', { branch: 'main', message: 'Advance only the disposable main', content: Buffer.from('new main\n').toString('base64') });
    advanced = (await branch('main')).commit.id; assert.notEqual(advanced, baseline);
    await step('Unicode slash branch is created at the exact old commit after main advances', async () => {
      const created = await createBranch('feature/设计', baseline);
      assert.equal(created.name, 'feature/设计'); assert.equal(created.commit.id, baseline);
      assert.equal((await branch(created.name)).commit.id, baseline);
      assert.equal((await ref('heads', created.name)).object.sha, baseline);
      assert.equal((await branch('main')).commit.id, advanced);
    });
    await step('lightweight tag exposes the fixed target commit as both ref object and commit SHA', async () => {
      const created = await createTag('v0/baseline', baseline), stored = await tag(created.name), raw = await ref('tags', created.name);
      assert.equal(created.name, 'v0/baseline'); assert.equal(stored.id, baseline); assert.equal(stored.commit.sha, baseline);
      assert.equal(raw.object.type, 'commit'); assert.equal(raw.object.sha, baseline);
    });
    await step('annotated Unicode tag has a distinct tag object SHA and a peeled fixed commit SHA', async () => {
      const created = await createTag('v1/设计', baseline, 'Annotated tag fixture\n'), stored = await tag(created.name), raw = await ref('tags', created.name);
      assert.equal(created.name, 'v1/设计'); assert.match(stored.id, /^[a-f0-9]{40}$/); assert.notEqual(stored.id, baseline);
      assert.equal(stored.commit.sha, baseline); assert.equal(raw.object.type, 'tag'); assert.equal(raw.object.sha, stored.id);
      const object = await send<{ sha: string; object: { type: string; sha: string }; message: string }>(`/git/tags/${stored.id}`);
      assert.equal(object.sha, stored.id); assert.equal(object.object.type, 'commit'); assert.equal(object.object.sha, baseline);
      assert.equal(object.message.trim(), 'Annotated tag fixture'); annotatedId = stored.id;
      observations.push('Annotated Tag.id is a tag object SHA, not a file-reading commit SHA. Portal must expose separate objectSha/commitSha and use the peeled commit for code/PR context.');
    });
    await step('same short name can identify different branch and tag commits; explicit namespaces disambiguate', async () => {
      await createBranch('same-name', advanced); await createTag('same-name', baseline);
      assert.equal((await branch('same-name')).commit.id, advanced); assert.equal((await tag('same-name')).commit.sha, baseline);
      assert.equal((await ref('heads', 'same-name')).object.sha, advanced); assert.equal((await ref('tags', 'same-name')).object.sha, baseline);
      observations.push('Branches and tags have separate namespaces. A short name is not sufficient for a typed ref selection; never pass a tag object ID or ambiguous short ref as a commit SHA.');
    });
    await step('duplicate branch and lightweight/annotated tag creation never moves an existing ref', async () => {
      const branchResult = await attempt('/branches', { new_branch_name: 'feature/设计', old_ref_name: advanced });
      const light = await attempt('/tags', { tag_name: 'v0/baseline', target: advanced });
      const annotated = await attempt('/tags', { tag_name: 'v1/设计', target: advanced, message: 'Must not replace' });
      statuses.duplicate = [branchResult.status, light.status, annotated.status];
      assert.ok(statuses.duplicate.every(status => [405, 409, 422].includes(status)));
      assert.equal((await branch('feature/设计')).commit.id, baseline); assert.equal((await tag('v0/baseline')).commit.sha, baseline);
      assert.equal((await tag('v1/设计')).id, annotatedId); assert.equal((await tag('v1/设计')).commit.sha, baseline);
    });
    await step('simultaneous same-name branches with different targets have one winner and no overwrite', async () => {
      const targets = [baseline, advanced], results = await Promise.all(targets.map(sha => attempt<Branch>('/branches', { new_branch_name: 'race/branch', old_ref_name: sha })));
      statuses.concurrentBranch = results.map(result => result.status);
      const winners = results.map((result, index) => ({ ...result, target: targets[index] })).filter(result => result.status === 201);
      assert.equal(winners.length, 1); assert.ok(results.filter(result => result.status !== 201).every(result => [403, 409, 422, 500].includes(result.status)));
      assert.equal(winners[0].data?.commit.id, winners[0].target); assert.equal((await branch('race/branch')).commit.id, winners[0].target);
      assert.equal((await ref('heads', 'race/branch')).object.sha, winners[0].target);
    });
    await step('simultaneous same-name tags with different targets have one winner and no overwrite', async () => {
      const targets = [baseline, advanced], results = await Promise.all(targets.map(sha => attempt<Tag>('/tags', { tag_name: 'race/tag', target: sha })));
      statuses.concurrentTag = results.map(result => result.status);
      const winners = results.map((result, index) => ({ ...result, target: targets[index] })).filter(result => [200, 201].includes(result.status));
      assert.equal(winners.length, 1); assert.ok(results.filter(result => ![200, 201].includes(result.status)).every(result => [403, 405, 409, 422, 500].includes(result.status)));
      assert.equal(winners[0].data?.commit.sha, winners[0].target); assert.equal((await tag('race/tag')).commit.sha, winners[0].target);
      assert.equal((await ref('tags', 'race/tag')).object.sha, winners[0].target);
      observations.push('Concurrent native errors are reported as observed, not rewritten to conflict; each race also requires exactly one success and final ref equal to that request\'s target. No retry or cleanup.');
    });
    await step('branch and tag pagination covers a static ref set without duplicates or missing names', async () => {
      for (const kind of ['branches', 'tags']) {
        const all = await send<Array<{ name: string }>>(`/${kind}?page=1&limit=50`), names: string[] = [];
        assert.ok(all.length >= 4 && all.length < 50);
        for (let page = 1; page <= 10; page++) {
          const items = await send<Array<{ name: string }>>(`/${kind}?page=${page}&limit=2`);
          assert.ok(items.length <= 2); names.push(...items.map(item => item.name)); if (!items.length) break;
          assert.ok(page < 10, 'bounded pagination must terminate');
        }
        assert.equal(new Set(names).size, names.length); assert.deepEqual(names.sort(), all.map(item => item.name).sort());
      }
      observations.push('Pagination is verified on static fixtures only, not a consistent multi-page snapshot under concurrent ref changes. Existing portal GET branches remains its historical name-only list.');
    });
    await service.setMember(owner, repo, member.user.login, 'read');
    await step('read-only member can read private refs but cannot create branches or tags', async () => {
      assert.equal((await adapter.repo(member, repo.id)).permissions.write, false);
      assert.equal((await branch('feature/设计', member)).commit.id, baseline); assert.equal((await tag('v1/设计', member)).commit.sha, baseline);
      for (const kind of ['branches', 'tags']) assert.ok((await send<unknown[]>(`/${kind}?page=1&limit=2`, 'GET', undefined, member)).length);
      const b = await attempt('/branches', { new_branch_name: 'reader-branch', old_ref_name: baseline }, member);
      const t = await attempt('/tags', { tag_name: 'reader-tag', target: baseline }, member);
      statuses.readOnly = [b.status, t.status]; assert.deepEqual(statuses.readOnly, [403, 403]);
      assert.equal((await attempt('/branches/reader-branch', undefined, owner, 'GET')).status, 404);
      assert.equal((await attempt('/tags/reader-tag', undefined, owner, 'GET')).status, 404);
    });
    await service.setMember(owner, repo, member.user.login, 'write');
    await step('ordinary writer cannot create branch or tag names denied by native protection rules', async () => {
      assert.equal((await adapter.repo(member, repo.id)).permissions.write, true);
      await send('/branch_protections', 'POST', { rule_name: 'protected/no-create', enable_push: false, enable_force_push: false, block_admin_merge_override: true });
      const protection = await send<{ name_pattern: string; whitelist_usernames: string[] }>('/tag_protections', 'POST', { name_pattern: 'protected-tag', whitelist_usernames: [owner.user.login], whitelist_teams: [] });
      assert.equal(protection.name_pattern, 'protected-tag'); assert.deepEqual(protection.whitelist_usernames, [owner.user.login]);
      const b = await attempt('/branches', { new_branch_name: 'protected/no-create', old_ref_name: baseline }, member);
      const t = await attempt('/tags', { tag_name: 'protected-tag', target: baseline }, member);
      statuses.protectedWriter = [b.status, t.status]; assert.ok(statuses.protectedWriter.every(status => [403, 405, 409, 422, 500].includes(status)));
      assert.equal((await attempt('/branches/protected%2Fno-create', undefined, owner, 'GET')).status, 404);
      assert.equal((await attempt('/tags/protected-tag', undefined, owner, 'GET')).status, 404);
      observations.push('Protection checks use an ordinary write collaborator, not a repository owner/site admin. Administrative rule changes and every Git transport remain separate verification requirements.');
    });
    await service.setMember(owner, repo, member.user.login, null);
    await step('revocation blocks the next private branch/tag list and detail reads', async () => {
      const paths = ['/branches?limit=2', '/tags?limit=2', '/branches/feature%2F%E8%AE%BE%E8%AE%A1', '/tags/v1%2F%E8%AE%BE%E8%AE%A1'];
      statuses.revokedRead = [];
      for (const suffix of paths) {
        const result = await attempt(suffix, undefined, member, 'GET'); statuses.revokedRead.push(result.status); assert.ok([403, 404].includes(result.status));
      }
      observations.push('Revocation coverage here is native ref lists/details, not SSH/HTTPS Git, archives, raw downloads or retained fork policy. Tokens are fresh CLI PATs with existing OAuth scopes, not a new portal OAuth acceptance flow.');
    });
    assert.equal((await branch('main')).commit.id, advanced);
    return `B refs: ${checks.length} real native checks (pinned branch, lightweight/annotated tags, namespaces, duplicate/race, pagination, protection and revocation; NO new portal endpoints)`;
  } finally {
    writeFileSync(path.join(work, 'b-ref-capabilities.json'), JSON.stringify({ startedAt, finishedAt: new Date().toISOString(), giteaVersion: version.version, isolated: true,
      scope: 'Native API probes only; fresh CLI PATs with existing OAuth scopes, no new portal endpoints/UI, no model/Runner/project execution', baseline, advanced, annotatedId, checks, statuses, observations }, null, 2));
  }
}
