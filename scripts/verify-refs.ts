// Only called in a fresh isolated harness. New ref routes use actual user OAuth, not an admin proxy.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { RefCreateResult, RepositoryRef } from '../shared/contracts';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyRefs(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, memberPassword: string, work: string) {
  const repo = await service.create(owner, { name: 'isolated-portal-refs', description: 'Disposable real OAuth ref routes', visibility: 'private' });
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`, url = `${portal}/api/portal/v1/repos/${repo.id}/refs`, checks: string[] = [];
  const native = async <T>(suffix: string, body?: unknown) => (await adapter.request<T>(root + suffix, owner, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).data;
  const original = (await adapter.tree(owner, repo.id, 'main', '')).commitSha;
  await native('/branches', { new_branch_name: 'historical', old_ref_name: original });
  await native('/contents/fixture.txt', { branch: 'main', message: 'Advance disposable main before all ref requests', content: Buffer.from('ref fixture\n').toString('base64') });
  const baseline = (await adapter.tree(owner, repo.id, 'main', '')).commitSha; assert.notEqual(baseline, original);
  await native('/branch_protections', { rule_name: 'main', enable_push: false, enable_force_push: false, block_admin_merge_override: true });
  const me = await (await page.request.get(`${portal}/api/portal/v1/me`)).json(); assert.equal(me.user.id, owner.user.id);
  const headers = { Origin: portal, 'X-CSRF-Token': me.csrfToken };
  const input = (extra = {}) => ({ kind: 'branch', name: 'portal/设计', baseBranch: 'main', baseSha: baseline, ...extra });
  const post = (data: unknown) => page.request.post(url, { headers, data });
  const exact = async (kind: string, name: string) => {
    const result = await page.request.get(`${url}/resolve?${new URLSearchParams({ kind, name })}`); assert.equal(result.status(), 200, await result.text()); return await result.json() as RepositoryRef;
  };
  for (const extra of [{}, { kind: 'tag', name: 'v0/轻量' }, { kind: 'tag', name: 'v1/附注', message: 'Private annotation fixture\nline two' }]) {
    const result = await post(input(extra)); assert.equal(result.status(), 201, await result.text());
    const created = await result.json() as RefCreateResult; assert.equal(created.commitSha, baseline); assert.equal(created.baseSha, baseline);
    assert.deepEqual(await exact(created.kind, created.name), { kind: created.kind, name: created.name, commitSha: baseline, objectSha: created.objectSha });
    if ('message' in extra) {
      assert.notEqual(created.objectSha, baseline);
      const tag = await native<{ sha: string; object: { sha: string; type: string }; message: string }>(`/git/tags/${created.objectSha}`); assert.equal(tag.object.type, 'commit'); assert.equal(tag.object.sha, baseline); assert.equal(tag.message.trim(), 'Private annotation fixture\nline two');
    } else assert.equal(created.objectSha, baseline);
  }
  checks.push('real owner OAuth creates a pinned Unicode branch, lightweight tag and annotated tag with separate verified object/commit SHAs');
  assert.equal((await post(input({ name: 'same-name' }))).status(), 201);
  assert.equal((await post(input({ kind: 'tag', name: 'same-name', baseBranch: 'historical', baseSha: original }))).status(), 201);
  assert.equal((await exact('branch', 'same-name')).commitSha, baseline); assert.equal((await exact('tag', 'same-name')).commitSha, original);
  const file = await page.request.get(`${portal}/api/portal/v1/repos/${repo.id}/file?${new URLSearchParams({ commit: (await exact('tag', 'v1/附注')).commitSha, path: 'README.md' })}`); assert.equal(file.status(), 200);
  checks.push('typed exact resolution disambiguates same-name refs; annotated tag commit opens the existing pinned file endpoint');
  for (let n = 0; n < 21; n++) await native('/branches', { new_branch_name: `page-${String(n).padStart(2, '0')}`, old_ref_name: baseline });
  const first = await (await page.request.get(url + '?kind=branch&page=1')).json(), second = await (await page.request.get(url + '?kind=branch&page=2')).json();
  assert.equal(first.items.length, 20); assert.equal(first.hasMore, true); assert.equal(second.hasMore, false);
  const all = await native<Array<{ name: string }>>('/branches?limit=50&page=1'), names = [...first.items, ...second.items].map((item: RepositoryRef) => item.name);
  assert.equal(new Set(names).size, names.length); assert.deepEqual(names.sort(), all.map(item => item.name).sort());
  const old = await (await page.request.get(`${portal}/api/portal/v1/repos/${repo.id}/branches`)).json(); assert.deepEqual(old.items.sort(), names);
  checks.push('real 20-item pagination is complete on a static ref set and the historical name-only branches endpoint remains compatible');
  assert.equal((await post(input())).status(), 409);
  const stale = await post(input({ name: 'stale', baseSha: original })); assert.equal(stale.status(), 409); assert.equal((await stale.json()).error.code, 'STALE_BASE');
  assert.equal((await page.request.post(url, { headers: { ...headers, 'X-CSRF-Token': 'wrong' }, data: input({ name: 'csrf-forbidden' }) })).status(), 403);
  checks.push('duplicate, stale fixed base and invalid CSRF are rejected without changing source refs');
  const concurrentStatuses: Record<string, number[]> = {};
  for (const kind of ['branch', 'tag']) {
    const name = `race/${kind}`, requests = [input({ kind, name }), input({ kind, name, baseBranch: 'historical', baseSha: original })];
    const results = await Promise.all(requests.map(post)); concurrentStatuses[kind] = results.map(result => result.status());
    assert.equal(results.filter(result => result.status() === 201).length, 1); assert.equal(results.filter(result => [409, 503].includes(result.status())).length, 1);
    const winner = await results.find(result => result.status() === 201)!.json() as RefCreateResult;
    const target = await exact(kind, name); assert.equal(target.commitSha, winner.commitSha); assert.equal(target.objectSha, winner.objectSha);
    const raw = await native<Array<{ ref: string; object: { sha: string } }>>(`/git/refs/${kind === 'branch' ? 'heads' : 'tags'}/${encodeURIComponent(name)}`);
    assert.equal(raw.find(ref => ref.ref === `refs/${kind === 'branch' ? 'heads' : 'tags'}/${name}`)?.object.sha, winner.objectSha);
  }
  checks.push('same-name branch/tag races use different fixed targets: exactly one portal success and final native object equals that winner');
  await service.setMember(owner, repo, member.user.login, 'read');
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  try {
    const reader = await context.newPage(); await reader.goto(`${portal}/auth/login`);
    await reader.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(member.user.login);
    await reader.getByLabel(/^(密码|Password)$/).fill(memberPassword);
    await reader.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const authorize = reader.getByRole('button', { name: /授权|Authorize/ });
    // The preceding web-write probe may already have granted this application; Gitea can skip consent.
    await Promise.race([reader.waitForURL(`${portal}/`), authorize.waitFor()]);
    if (new URL(reader.url()).origin !== portal) await authorize.click();
    await reader.waitForURL(`${portal}/`);
    const me = await (await reader.request.get(`${portal}/api/portal/v1/me`)).json(); assert.equal(me.user.id, member.user.id);
    const memberPost = (data: unknown) => reader.request.post(url, { headers: { Origin: portal, 'X-CSRF-Token': me.csrfToken }, data });
    assert.equal((await reader.request.get(url + '?kind=tag')).status(), 200);
    assert.equal((await memberPost(input({ name: 'reader-forbidden' }))).status(), 403);
    assert.equal((await memberPost(input({ kind: 'tag', name: 'reader-tag-forbidden' }))).status(), 403);
    checks.push('second actual OAuth identity can read private refs as read-only but cannot create branches or tags');
    await service.setMember(owner, repo, member.user.login, 'write');
    await native('/branch_protections', { rule_name: 'blocked/branch', enable_push: false, enable_force_push: false, block_admin_merge_override: true });
    await native('/tag_protections', { name_pattern: 'blocked-tag', whitelist_usernames: [owner.user.login], whitelist_teams: [] });
    for (const extra of [{ name: 'blocked/branch' }, { kind: 'tag', name: 'blocked-tag' }]) {
      const blocked = await memberPost(input(extra)); assert.equal(blocked.status(), 503, await blocked.text()); assert.equal((await blocked.json()).error.code, 'WRITE_OUTCOME_UNKNOWN');
      const result = await page.request.get(`${url}/resolve?${new URLSearchParams({ kind: 'kind' in extra ? extra.kind! : 'branch', name: extra.name })}`); assert.equal(result.status(), 404);
    }
    checks.push('ordinary writer OAuth cannot bypass native branch/tag protection; uncertain refusal is not retried and no target ref exists');
    await service.setMember(owner, repo, member.user.login, null);
    for (const suffix of ['?kind=branch', '?kind=tag', '/resolve?kind=branch&name=same-name', '/resolve?kind=tag&name=same-name']) assert.equal((await reader.request.get(url + suffix)).status(), 404);
    assert.equal((await memberPost(input({ name: 'revoked-forbidden' }))).status(), 404);
    checks.push('removing the second OAuth identity blocks the next private typed lists, exact reads and create request');
  } finally { await context.close(); }
  const audit = await (await page.request.get(`${portal}/api/portal/v1/repos/${repo.id}/security/audit`)).json();
  assert.ok(audit.items.some((item: { event: string }) => item.event === 'ref.create.created')); assert.ok(!JSON.stringify(audit).includes('Private annotation fixture'));
  assert.equal((await adapter.tree(owner, repo.id, 'main', '')).commitSha, baseline); assert.equal((await adapter.tree(owner, repo.id, 'historical', '')).commitSha, original);
  checks.push('audit records ref metadata but no annotation text; protected main and historical source remain unchanged');
  writeFileSync(path.join(work, 'portal-refs-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: true, realGitea: true, frontendImplemented: false, modelOrRunnerUsed: false, original, baseline, concurrentStatuses, checks }, null, 2));
  return `B portal refs: ${checks.length} real OAuth checks (typed reads, pinned branch/tags, object semantics, pagination, races, protection and revocation; NO UI/delete/force)`;
}
