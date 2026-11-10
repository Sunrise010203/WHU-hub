// Real OAuth against a fresh disposable portal; fixture setup is native, product endpoint is GET only.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { ForkPullDiff } from '../shared/contracts';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyForkDiff(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, password: string, work: string) {
  const checks: string[] = [], snapshots: Record<string, string | number> = {};
  const send = async <T>(root: string, suffix: string, actor: Identity, body?: unknown) => (await adapter.request<T>(root + suffix, actor, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).data;
  const rootOf = (repo: { owner: string; name: string }) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  try {
    const reader = await context.newPage(); await reader.goto(`${portal}/auth/login`);
    await reader.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(contributor.user.login);
    await reader.getByLabel(/^(密码|Password)$/).fill(password); await reader.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const authorize = reader.getByRole('button', { name: /授权|Authorize/ }); await Promise.race([reader.waitForURL(`${portal}/`), authorize.waitFor()]);
    if (new URL(reader.url()).origin !== portal) await authorize.click(); await reader.waitForURL(`${portal}/`);
    const me = await (await reader.request.get(`${portal}/api/portal/v1/me`)).json(); assert.equal(me.user.id, contributor.user.id);
    assert.equal((await (await page.request.get(`${portal}/api/portal/v1/me`)).json()).user.id, owner.user.id);
    const repo = await service.create(owner, { name: 'isolated-oauth-fixed-diff', description: 'Disposable dual OAuth fixed Diff', visibility: 'private' }), root = rootOf(repo);
    await service.setMember(owner, repo, contributor.user.login, 'read');
    const accepted = await send<{ id: number }>(root, '/forks', contributor, { name: 'isolated-oauth-fixed-diff-source' });
    const fork = await adapter.repo(contributor, accepted.id), source = rootOf(fork); snapshots.repoId = repo.id; snapshots.forkId = fork.id;
    const changed = await send<{ commit: { sha: string } }>(source, '/contents/contribution.txt', contributor, { branch: 'main', message: 'Disposable contribution', content: Buffer.from('PRIVATE-DIFF-SENTINEL\n').toString('base64') });
    const advanced = await send<{ commit: { sha: string } }>(root, '/contents/upstream-only.txt', owner, { branch: 'main', message: 'Independent upstream change', content: Buffer.from('UPSTREAM-ONLY-SENTINEL\n').toString('base64') });
    const base = advanced.commit.sha, head = changed.commit.sha; snapshots.baseSha = base; snapshots.headSha = head;
    const pull = await send<any>(root, '/pulls', contributor, { title: 'Fixed Diff OAuth', base: 'main', head: `${fork.owner}:main`, allow_maintainer_edit: false }); snapshots.pullNumber = pull.number;
    const pullRoot = `${portal}/api/portal/v1/repos/${repo.id}/pulls/${pull.number}`, endpoint = `${pullRoot}/fork-diff?headRepoId=${fork.id}&base=${base}&head=${head}`;
    const noSource = await page.request.get(endpoint); assert.equal(noSource.status(), 404); assert.ok(!(await noSource.text()).includes('PRIVATE-DIFF-SENTINEL'));
    checks.push('upstream owner without source access cannot read imported private Fork content');
    const read = await reader.request.get(endpoint); assert.equal(read.status(), 200, await read.text());
    const diff = await read.json() as ForkPullDiff; assert.equal(diff.baseRepoId, repo.id); assert.equal(diff.headRepoId, fork.id); assert.equal(diff.baseSha, base); assert.equal(diff.headSha, head); assert.equal(diff.comparison, 'three-dot');
    assert.equal(diff.baseBranch, 'main'); assert.equal(diff.headBranch, 'main'); assert.match(diff.text, /PRIVATE-DIFF-SENTINEL/); assert.ok(!diff.text.includes('UPSTREAM-ONLY-SENTINEL'));
    assert.equal(read.headers()['cache-control'], 'no-store, private');
    checks.push('read-only upstream OAuth reads a same-name-branch three-dot contribution with exact dual identity and versions');
    await service.setMember(contributor, fork, owner.user.login, 'read');
    const ownerRead = await page.request.get(endpoint); assert.equal(ownerRead.status(), 200, await ownerRead.text()); assert.deepEqual(await ownerRead.json(), diff);
    checks.push('explicit source read grant enables the second OAuth reviewer without automatic authorization or source write');
    await reader.goto(`${portal}/repo/${repo.id}/pulls/${pull.number}`);
    await reader.getByLabel('跨 Fork PR 文件差异', { exact: true }).filter({ hasText: 'PRIVATE-DIFF-SENTINEL' }).waitFor();
    assert.equal(await reader.getByRole('button', { name: '提交审核', exact: true }).count(), 0);
    assert.equal(await reader.getByRole('button', { name: '确认合并 PR', exact: true }).count(), 0);
    assert.equal(await reader.getByRole('button', { name: '打开 AI 协作助手', exact: true }).count(), 0);
    checks.push('real Fork PR browser detail displays the dedicated pinned diff without same-repository review, merge or AI controls');
    assert.equal((await reader.request.get(endpoint + '&head=' + head)).status(), 400);
    assert.equal((await reader.request.get(endpoint.replace(`head=${head}`, `head=${'0'.repeat(40)}`))).status(), 409);
    assert.equal((await reader.request.get(endpoint.replace(`headRepoId=${fork.id}`, 'headRepoId=999999'))).status(), 409);
    checks.push('duplicate query, stale SHA and different source ID are rejected without adoption');
    assert.equal((await reader.request.get(`${pullRoot}/diff?base=${base}&head=${head}`)).status(), 422);
    assert.equal((await reader.request.get(`${pullRoot}/reviews`)).status(), 422);
    assert.equal((await send<{ commit: { id: string } }>(root, '/branches/main', owner)).commit.id, base);
    assert.equal((await send<{ commit: { id: string } }>(source, '/branches/main', contributor)).commit.id, head);
    assert.equal((await send<any>(root, `/pulls/${pull.number}`, contributor)).merged, false);
    checks.push('independent read leaves both heads and PR state unchanged; old Diff and review paths remain unsupported');
    await service.setMember(contributor, fork, owner.user.login, null);
    const lostSource = await page.request.get(endpoint); assert.equal(lostSource.status(), 404); assert.ok(!(await lostSource.text()).includes('PRIVATE-DIFF-SENTINEL'));
    await service.setMember(owner, repo, contributor.user.login, null);
    const lostTarget = await reader.request.get(endpoint); assert.equal(lostTarget.status(), 404); assert.ok(!(await lostTarget.text()).includes('PRIVATE-DIFF-SENTINEL'));
    assert.equal((await adapter.repo(contributor, fork.id)).id, fork.id);
    checks.push('next read denies source or target revocation while retained Fork is not deleted');
    return `B portal fixed Fork Diff: ${checks.length} real OAuth checks (dual authorization, fixed three-dot content, stale identity/version, legacy refusal and revocation; GET only)`;
  } finally {
    await context.close(); writeFileSync(path.join(work, 'portal-fork-diff-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: true, realGitea: true, checks, snapshots, frontendImplemented: true, modelOrRunnerUsed: false }, null, 2));
  }
}
