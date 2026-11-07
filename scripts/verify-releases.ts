import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyReleases(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, password: string, work: string) {
  const checks: string[] = [], ids: Record<string, number> = {}; let completed = false;
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  try {
    const writer = await context.newPage(); await writer.goto(portal + '/auth/login');
    await writer.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(member.user.login);
    await writer.getByLabel(/^(密码|Password)$/).fill(password); await writer.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const authorize = writer.getByRole('button', { name: /授权|Authorize/ }); await Promise.race([writer.waitForURL(portal + '/'), authorize.waitFor()]); if (new URL(writer.url()).origin !== portal) await authorize.click(); await writer.waitForURL(portal + '/');
    const ownerMe = await (await page.request.get(portal + '/api/portal/v1/me')).json(), memberMe = await (await writer.request.get(portal + '/api/portal/v1/me')).json(); assert.equal(memberMe.user.id, member.user.id);
    const repo = await service.create(owner, { name: 'isolated-oauth-releases', description: 'Disposable Release OAuth contract', visibility: 'private' }); ids.repoId = repo.id;
    await service.setMember(owner, repo, member.user.login, 'write');
    const nativeRoot = `/api/v1/repos/${repo.owner}/${repo.name}`, url = `${portal}/api/portal/v1/repos/${repo.id}/releases`;
    const native = (suffix: string, method = 'GET', data?: unknown) => adapter.request<any>(nativeRoot + suffix, owner, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) });
    const call = async (actor: Page, method: string, suffix = '', data?: unknown, status = 200) => {
      const me = actor === page ? ownerMe : memberMe;
      const r = await actor.request.fetch(url + suffix, { method, headers: { Origin: portal, 'X-CSRF-Token': me.csrfToken }, ...(data === undefined ? {} : { data }) });
      assert.equal(r.status(), status, `${method} ${suffix}: ${await r.text()}`); assert.equal(r.headers()['cache-control'], 'no-store, private');
      return method === 'HEAD' ? undefined : r.json();
    };
    const sha = (await native('/branches/main')).data.commit.id;
    await native('/branches', 'POST', { new_branch_name: 'v1/设计', old_ref_name: sha });
    await native('/tags', 'POST', { tag_name: 'v1/设计', target: sha }); await native('/tags', 'POST', { tag_name: 'v2/附注', target: sha, message: 'Annotated OAuth fixture\n' });
    const tag = (await native('/tags/' + encodeURIComponent('v2/附注'))).data; assert.notEqual(tag.id, sha);
    assert.deepEqual(await call(writer, 'GET'), { items: [], page: 1, hasMore: false });
    const input = { tagName: 'v1/设计', tagObjectSha: sha, commitSha: sha, name: 'OAuth draft', body: 'PRIVATE-RELEASE-OAUTH\n\t说明\n', prerelease: false };
    const created = await call(writer, 'POST', '', input, 201); ids.draftId = created.id; assert.equal(created.draft, true); assert.equal(created.author.id, member.user.id); assert.deepEqual(created.tag, { name: input.tagName, objectSha: sha, commitSha: sha });
    assert.equal(created.body, input.body); assert.equal(created.assets, undefined); assert.equal(created.html_url, undefined);
    assert.deepEqual(await call(writer, 'GET', '/' + created.id), created); assert.equal((await call(writer, 'GET', '?view=drafts')).items[0].id, created.id);
    assert.equal((await call(writer, 'GET')).items.length, 0); assert.equal((await native('/releases/' + created.id)).data.draft, true);
    checks.push('three portal endpoints use actual writer OAuth; draft saved and read back without URLs/assets or published-list leakage');
    const annotated = await call(page, 'POST', '', { ...input, tagName: tag.name, tagObjectSha: tag.id, name: 'Annotated owner draft', prerelease: true }, 201); ids.annotatedId = annotated.id;
    assert.equal(annotated.tag.objectSha, tag.id); assert.equal(annotated.tag.commitSha, sha); assert.equal(annotated.prerelease, true); assert.equal(annotated.author.id, owner.user.id);
    const duplicate = await call(page, 'POST', '', { ...input, name: 'must not replace original', body: 'duplicate' }, 409); assert.equal(duplicate.error.code, 'RELEASE_CONFLICT');
    assert.deepEqual(await call(writer, 'GET', '/' + created.id), created);
    checks.push('true owner OAuth supports annotated tags and duplicate409 never replaces another writer draft');
    await native('/tags', 'POST', { tag_name: 'published-fixture', target: sha }); const published = (await native('/releases', 'POST', { tag_name: 'published-fixture', name: 'Published fixture', body: 'Published test text', draft: false, prerelease: false })).data; ids.publishedId = published.id;
    await service.setMember(owner, repo, member.user.login, 'read');
    assert.equal((await call(writer, 'GET')).items[0].id, published.id); assert.equal((await call(writer, 'GET', '/' + published.id)).id, published.id);
    await call(writer, 'GET', '?view=drafts', undefined, 403); const hidden = await call(writer, 'GET', '/' + created.id, undefined, 404); assert.ok(!JSON.stringify(hidden).includes(input.body));
    await call(writer, 'POST', '', input, 403); checks.push('actual read-only OAuth sees published releases only and cannot list/read/create private drafts');
    await service.setMember(owner, repo, member.user.login, 'write');
    for (const suffix of ['', '/' + created.id]) { await call(writer, 'GET', suffix, { unexpected: true }, 400); await call(writer, 'HEAD', suffix, { unexpected: true }, 400); }
    for (const suffix of ['?view=all', '?page=01', '?view=drafts&view=published', '/' + created.id + '?x=1']) await call(writer, 'GET', suffix, undefined, 400);
    await call(writer, 'POST', '?draft=false', input, 400); await call(writer, 'POST', '', { ...input, draft: false }, 400);
    for (const key of ['name', 'body']) {
      const rejected = await call(writer, 'POST', '', { ...input, [key]: 'C1 fixture\u0085' }, 400); assert.equal(rejected.error.code, 'INVALID_RELEASE_REQUEST');
    }
    const noCsrf = await writer.request.post(url, { headers: { Origin: portal }, data: input }); assert.equal(noCsrf.status(), 403);
    const anonymous = await browser.newContext(); try { assert.equal((await anonymous.request.get(url)).status(), 401); } finally { await anonymous.close(); }
    const other = await service.create(owner, { name: 'isolated-oauth-release-other', description: '', visibility: 'private' });
    assert.equal((await page.request.get(`${portal}/api/portal/v1/repos/${other.id}/releases/${created.id}`)).status(), 404);
    checks.push('real HTTP GET/HEAD bodies, C1 name/body controls, duplicate/unknown queries, native passthrough, anonymous, CSRF and cross-repo ID refused');
    await native('', 'PATCH', { archived: true }); assert.equal((await call(writer, 'GET', '/' + created.id)).draft, true); await call(writer, 'POST', '', input, 409); await native('', 'PATCH', { archived: false });
    await native('', 'PATCH', { has_releases: false }); for (const [method, suffix, data] of [['GET', '', undefined], ['GET', '/' + created.id, undefined], ['POST', '', input]] as const) await call(writer, method, suffix, data, 422);
    await native('', 'PATCH', { has_releases: true }); checks.push('archive blocks writes while retaining reads; native disabled-unit bypass is stopped on all three portal routes');
    await native('/tags', 'POST', { tag_name: 'stale-fixture', target: sha }); await call(writer, 'POST', '', { ...input, tagName: 'stale-fixture', tagObjectSha: 'f'.repeat(40) }, 409);
    await native('/tags/stale-fixture', 'DELETE'); await call(writer, 'POST', '', { ...input, tagName: 'stale-fixture' }, 409);
    const before = (await native('/releases?draft=true&limit=20')).data.map((r: any) => r.id).sort(); assert.deepEqual(before, [created.id, annotated.id].sort());
    // Native may refuse deleting a tag already used by a Release. Seed an orphan draft through the
    // observed native missing-tag behavior instead; never weaken the product's existing-tag guard.
    const orphan = (await native('/releases', 'POST', { tag_name: 'historical-missing-fixture', name: 'Native orphan fixture', body: '', draft: true, prerelease: false })).data; ids.orphanId = orphan.id;
    await call(writer, 'GET', '/' + orphan.id, undefined, 409); await call(writer, 'GET', '?view=drafts', undefined, 409);
    checks.push('stale/missing tags prevent creation; historical missing-tag releases fail explicitly without partial draft pages');
    await service.setMember(owner, repo, member.user.login, null);
    for (const [method, suffix, data] of [['GET', '', undefined], ['GET', '/' + annotated.id, undefined], ['POST', '', input]] as const) {
      const result = await call(writer, method, suffix, data, 404); assert.ok(!JSON.stringify(result).includes(input.body));
    }
    checks.push('revoked true OAuth identity is denied every next Release operation without private data');
    completed = true; return `B Release foundation: ${checks.length} real OAuth groups covering three endpoints`;
  } finally {
    await context.close(); writeFileSync(path.join(work, 'portal-releases-report.json'), JSON.stringify({ completed, realOAuth: true, realGitea: true, checks, ids, endpointCount: 3, productionEnabled: false, frontendImplemented: false, publishingImplemented: false, modelOrRunnerUsed: false }, null, 2));
  }
}
