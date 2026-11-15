import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium, expect, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { releaseObservation } from '../shared/management';

export async function verifyManagementPortal(adapter: GiteaAdapter, alice: Identity, bob: Identity, passwords: Map<string, string>, work: string, ids: Record<string, any>, checks: string[]) {
  const origin = adapter.config.portalOrigin, port = new URL(origin).port;
  const native = async (url: string, actor = alice, method = 'GET', body?: unknown) => (await adapter.request<any>(url, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const oauth = await native('/api/v1/user/applications/oauth2', alice, 'POST', { name: 'Isolated management portal', redirect_uris: [origin + '/auth/callback'], confidential_client: true });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', HOST: '127.0.0.1', PORT: port, PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret,
    WEB_RELEASES_ENABLED: 'true', WEB_RELEASE_PUBLISH_ENABLED: 'true', WEB_NOTIFICATIONS_ENABLED: 'true', WEB_NOTIFICATION_WRITE_ENABLED: 'true', WEB_ORGANIZATION_READ_ENABLED: 'true', WEB_ORGANIZATION_WRITE_ENABLED: 'true', WEB_FORK_DIFF_ENABLED: 'true', WEB_FORK_REVIEWS_ENABLED: 'true', WEB_FORK_MERGE_ENABLED: 'true',
    ORGANIZATION_DB_PATH: path.join(work, 'portal-invitations.sqlite'), SECURITY_DB_PATH: path.join(work, 'portal-security.sqlite'), AGENT_ENABLED: 'false' }, staticRoot: path.resolve('dist') });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const steps: string[] = [], step = async (label: string, run: () => Promise<void>) => { await run(); steps.push(label); checks.push(label); console.log('PASS management portal: ' + label); };
  const login = async (page: Page, actor: Identity) => {
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location);
    assert.deepEqual(target.searchParams.get('scope')!.split(' '), ['write:user', 'write:repository', 'write:issue', 'write:organization', 'write:notification']);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, actor.user.id); return me;
  };
  const post = async (page: Page, csrf: string, url: string, data: unknown, status = 200) => { const r = await page.request.post(origin + '/api/portal/v1' + url, { headers: { Origin: origin, 'X-CSRF-Token': csrf }, data }); assert.equal(r.status(), status, await r.text()); return r.json(); };
  const confirm = async (page: Page, label: string) => { await page.getByRole('checkbox', { name: '我确认' + label, exact: true }).check(); await page.getByRole('button', { name: label, exact: true }).click(); };
  try {
    await app.listen({ port: Number(port), host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const ownerContext = await browser.newContext(), owner = await ownerContext.newPage(), memberContext = await browser.newContext(), member = await memberContext.newPage();
    const ownerMe = await login(owner, alice), memberMe = await login(member, bob);
    await step('real OAuth exact write scopes, CSRF and owner separation', async () => {
      assert.equal((await owner.request.post(origin + '/api/portal/v1/orgs', { data: { login: 'csrf-forbidden', name: 'No', confirm: true } })).status(), 403);
      assert.ok([403, 404].includes((await member.request.get(origin + '/api/portal/v1/orgs/' + ids.org.login + '/manage')).status()));
      assert.deepEqual(await (await owner.request.get(origin + '/api/portal/v1/write-capabilities')).json(), { releasePublish: true, notificationRead: true, organizationWrite: true, forkMerge: true });
    });
    let team: any;
    await step('portal UI private organization/team creation and invitation', async () => {
      await owner.goto(origin + '/organizations?manage=1'); await owner.locator('summary').filter({ hasText: /^创建私有组织$/ }).click();
      await owner.getByLabel('新组织账号', { exact: true }).fill('portal-management'); await owner.getByLabel('组织显示名称', { exact: true }).fill('Portal management fixture'); await confirm(owner, '创建私有组织');
      await expect(owner.getByRole('heading', { name: '组织 portal-management', exact: true })).toBeVisible();
      await owner.locator('summary').filter({ hasText: /^创建私有团队$/ }).click(); await owner.getByLabel('团队账号', { exact: true }).fill('portal-team'); await confirm(owner, '创建私有团队');
      await expect(owner.getByRole('heading', { name: 'portal-team · 只读', exact: true })).toBeVisible(); team = (await native('/api/v1/orgs/portal-management/teams')).find((t: any) => t.name === 'portal-team');
      await owner.getByText('调整团队权限', { exact: true }).click(); await owner.getByRole('combobox', { name: '团队新权限', exact: true }).selectOption('write'); await confirm(owner, '调整团队 portal-team 的权限');
      await expect(owner.getByRole('heading', { name: 'portal-team · 写入', exact: true })).toBeVisible();
      await owner.getByText('邀请现有账号加入团队', { exact: true }).click(); await owner.getByLabel('受邀账号', { exact: true }).fill(bob.user.login); await confirm(owner, `发出团队邀请 ${bob.user.login}`);
      await expect(owner.getByRole('status').filter({ hasText: '发出团队邀请' })).toBeVisible(); assert.equal((await native(`/api/v1/teams/${team.id}/members`)).some((u: any) => u.id === bob.user.id), false);
    });
    await step('recipient accepts without membership, issuer explicitly confirms joining', async () => {
      await member.goto(origin + '/organizations?manage=1'); await expect(member.getByText('portal-management / portal-team', { exact: true })).toBeVisible(); await confirm(member, '接受组织邀请');
      await expect(member.getByText(/已接受，待管理员确认加入/)).toBeVisible(); assert.equal((await native(`/api/v1/teams/${team.id}/members`)).some((u: any) => u.id === bob.user.id), false);
      await owner.getByRole('button', { name: '发出的邀请', exact: true }).click(); await expect(owner.getByText(/已接受，待管理员确认加入/)).toBeVisible(); await confirm(owner, '确认受邀成员加入');
      await expect(owner.getByText(/· 已加入/)).toBeVisible(); assert.equal((await native(`/api/v1/teams/${team.id}/members`)).some((u: any) => u.id === bob.user.id), true);
    });
    await step('real OAuth Release publication UI and no stale republish', async () => {
      const repo = await adapter.repo(alice, ids.repo), root = `/api/v1/repos/${repo.owner}/${repo.name}`, sha = (await native(root + '/branches/main')).commit.id;
      await native(root + '/tags', alice, 'POST', { tag_name: 'portal-v1', target: sha }); const draft = await post(owner, ownerMe.csrfToken, `/repos/${repo.id}/releases`, { tagName: 'portal-v1', tagObjectSha: sha, commitSha: sha, name: 'Portal release', body: 'Actual OAuth publication', prerelease: false }, 201);
      await owner.goto(origin + `/repo/${repo.id}/releases/${draft.id}`); await expect(owner.getByRole('button', { name: '正式发布此版本', exact: true })).toBeDisabled(); await confirm(owner, '正式发布此版本');
      await expect(owner.getByText('已发布', { exact: true }).first()).toBeVisible(); assert.equal((await native(root + '/releases/' + draft.id)).draft, false);
      await post(owner, ownerMe.csrfToken, `/repos/${repo.id}/releases/${draft.id}/publish`, { expected: releaseObservation(draft), confirm: true }, 409);
    });
    await step('personal notification UI writes only the explicitly selected thread', async () => {
      const repo = await adapter.repo(alice, ids.repo), root = `/api/v1/repos/${repo.owner}/${repo.name}`; await native(root + '/issues', alice, 'POST', { title: 'Portal notification fixture', body: 'Synthetic event' });
      await member.goto(origin + '/notifications'); const row = member.locator('.notification-row').filter({ hasText: 'Portal notification fixture' });
      for (let i = 0; !await row.count() && i < 20; i++) { await new Promise(r => setTimeout(r, 300)); await member.getByRole('button', { name: '刷新通知', exact: true }).click(); await member.waitForTimeout(200); }
      const notification = (await (await member.request.get(origin + '/api/portal/v1/notifications')).json()).items.find((n: any) => n.title === 'Portal notification fixture'); assert.ok(notification);
      await native(root, alice, 'PATCH', { has_issues: false });
      await post(member, memberMe.csrfToken, `/notifications/${notification.id}/read`, { expected: notification, confirm: true }, 422);
      assert.equal((await native('/api/v1/notifications/threads/' + notification.id, bob)).unread, true);
      await native(root, alice, 'PATCH', { has_issues: true });
      await expect(row).toBeVisible(); await row.getByText('标为已读', { exact: true }).click(); await confirm(member, '标记此通知为已读'); await expect(row).toHaveCount(0);
    });
    await step('cross-Fork dedicated merge UI, native approval and double current grants', async () => {
      const repo = await adapter.repo(alice, ids.repo), source = await adapter.repo(bob, ids.pull.headRepoId), root = `/api/v1/repos/${repo.owner}/${repo.name}`, forkRoot = `/api/v1/repos/${source.owner}/${source.name}`;
      await native(forkRoot + '/branches', bob, 'POST', { old_branch_name: 'main', new_branch_name: 'portal-contribution' }); await native(forkRoot + '/contents/portal.txt', bob, 'POST', { branch: 'portal-contribution', message: 'Portal Fork contribution', content: Buffer.from('portal\n').toString('base64') });
      let pull = await native(root + '/pulls', bob, 'POST', { title: 'Portal Fork merge', base: 'main', head: `${source.owner}:portal-contribution` });
      for (let i = 0; pull.mergeable !== true && i < 40; i++) { await new Promise(r => setTimeout(r, 300)); pull = await native(root + '/pulls/' + pull.number); }
      await native(root + `/pulls/${pull.number}/reviews`, alice, 'POST', { event: 'APPROVED', body: 'Independent portal fixture review', commit_id: pull.head.sha });
      const diffResponse = owner.waitForResponse(r => r.url().includes(`/pulls/${pull.number}/fork-diff?`) && r.request().method() === 'GET');
      await owner.goto(origin + `/repo/${repo.id}/pulls/${pull.number}`); const loadedDiff = await diffResponse; assert.equal(loadedDiff.status(), 200, await loadedDiff.text());
      await expect(owner.getByLabel('跨 Fork PR 文件差异')).toContainText('+portal'); await expect(owner.getByRole('button', { name: '安全合并此跨 Fork PR', exact: true })).toBeDisabled();
      const response = owner.waitForResponse(r => r.url().endsWith(`/pulls/${pull.number}/fork-merge`) && r.request().method() === 'POST'); await confirm(owner, '安全合并此跨 Fork PR');
      const merged = await response; assert.equal(merged.status(), 200, await merged.text()); await expect(owner.getByText('已合并', { exact: true }).first()).toBeVisible({ timeout: 20000 }); assert.equal((await native(root + '/pulls/' + pull.number)).merged, true);
    });
    await step('375px management layout and logout revoke portal write access', async () => {
      await owner.setViewportSize({ width: 375, height: 844 }); await owner.goto(origin + '/organizations?manage=1&org=portal-management'); await expect(owner.getByRole('heading', { name: '组织 portal-management', exact: true })).toBeVisible();
      await owner.getByRole('button', { name: 'portal-team · 写入', exact: true }).click(); await expect(owner.getByRole('region', { name: '管理团队 portal-team', exact: true }).getByRole('listitem').filter({ hasText: bob.user.login })).toBeVisible();
      assert.equal(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true); await owner.screenshot({ path: path.join(work, 'management-375.png'), fullPage: true, animations: 'disabled' });
      const picker = owner.getByLabel('外观', { exact: true }); if (!await picker.isVisible()) await owner.locator('.workspace-options summary').click(); await picker.selectOption('dark'); await owner.keyboard.press('Escape');
      await owner.screenshot({ path: path.join(work, 'management-375-dark.png'), fullPage: true, animations: 'disabled' }); await owner.setViewportSize({ width: 1440, height: 1000 }); await owner.screenshot({ path: path.join(work, 'management-desktop-dark.png'), fullPage: true, animations: 'disabled' });
      await owner.request.post(origin + '/auth/logout', { headers: { Origin: origin, 'X-CSRF-Token': ownerMe.csrfToken } }); assert.equal((await owner.request.get(origin + '/api/portal/v1/orgs/portal-management/manage')).status(), 401);
    });
  } finally { await browser?.close(); await app.close(); writeFileSync(path.join(work, 'management-portal-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: true, steps, complete: steps.length === 7, productionDeployment: false, externalImportEnabled: false }, null, 2)); }
}
