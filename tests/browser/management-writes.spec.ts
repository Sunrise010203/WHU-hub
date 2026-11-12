import { test, expect, type Page } from '@playwright/test';
const a = 'a'.repeat(40), b = 'b'.repeat(40);
async function login(page: Page) {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click(); await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible();
  const me = await (await page.request.get('/api/portal/v1/me')).json(), repo = await (await page.request.get('/api/portal/v1/repos/1')).json();
  await page.route('**/api/portal/v1/me', route => route.fulfill({ json: { ...me, mode: 'gitea' } }));
  await page.route('**/api/portal/v1/write-capabilities', route => route.fulfill({ json: { releasePublish: true, notificationRead: true, organizationWrite: true, forkMerge: true } }));
  await page.route('**/api/portal/v1/repos/1', route => route.fulfill({ json: { ...repo, fork: false, archived: false, releasesEnabled: true, pullsEnabled: true, permissions: { read: true, write: true, admin: true } } }));
  return { me, repo };
}
test('late publication success cannot reload a different page and keeps original receipt for later checking', async ({ page }) => {
  const { me } = await login(page), item = { id: 17, name: 'Delayed release', body: 'Release text', draft: true, prerelease: false, author: me.user, tag: { name: 'v1', objectSha: a, commitSha: a } };
  let finish: (() => Promise<void>) | undefined;
  await page.route('**/api/portal/v1/repos/1/releases/17', r => r.fulfill({ json: item }));
  await page.route('**/api/portal/v1/repos/1/releases/17/publish', r => new Promise<void>(resolve => { finish = async () => { item.draft = false; await r.fulfill({ json: item }); resolve(); }; }));
  await page.goto('/repo/1/releases/17'); await page.getByRole('checkbox', { name: '我确认正式发布此版本', exact: true }).check(); await page.getByRole('button', { name: '正式发布此版本', exact: true }).click(); await expect.poll(() => !!finish).toBe(true);
  await page.getByRole('link', { name: '我的项目', exact: true }).first().click(); await expect(page).toHaveURL(/\/projects$/);
  await page.evaluate(() => { (window as any).__managementNavigationSentinel = 42; });
  await finish!(); await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).__managementNavigationSentinel)).toBe(42);
  const pending = await page.evaluate(() => Object.keys(sessionStorage).filter(k => k.endsWith(':release-publish-17')));
  expect(pending).toHaveLength(1);
});
test('Release publication requires explicit confirmation and verifies exact existing draft', async ({ page }) => {
  const { me } = await login(page), item = { id: 17, name: 'Ready release', body: 'Release text', draft: true, prerelease: false, author: me.user, tag: { name: 'v1', objectSha: a, commitSha: a } }, posts: any[] = [];
  await page.route('**/api/portal/v1/repos/1/releases/17', route => route.fulfill({ json: item }));
  await page.route('**/api/portal/v1/repos/1/releases/17/publish', route => { posts.push(route.request().postDataJSON()); item.draft = false; return route.fulfill({ json: item }); });
  await page.goto('/repo/1/releases/17'); const button = page.getByRole('button', { name: '正式发布此版本', exact: true }); await expect(button).toBeDisabled();
  await page.getByRole('checkbox', { name: '我确认正式发布此版本', exact: true }).check(); await button.click(); await expect(page.getByText('已发布', { exact: true })).toBeVisible();
  expect(posts).toHaveLength(1); expect(posts[0].confirm).toBe(true); expect(JSON.parse(posts[0].expected)).toEqual([17, 'Ready release', 'Release text', true, false, me.user.id, me.user.login, 'v1', a, a]);
});
test('unknown publication is locked across reload and only read-reconciled, never auto retried', async ({ page }) => {
  const { me } = await login(page), item = { id: 17, name: 'Ready release', body: 'Release text', draft: true, prerelease: false, author: me.user, tag: { name: 'v1', objectSha: a, commitSha: a } }; let posts = 0;
  await page.route('**/api/portal/v1/repos/1/releases/17', route => route.fulfill({ json: item }));
  await page.route('**/api/portal/v1/repos/1/releases/17/publish', route => { posts++; return route.fulfill({ status: 409, json: { error: { code: 'RELEASE_PUBLISH_UNCERTAIN', message: '结果待核对' } } }); });
  await page.goto('/repo/1/releases/17'); await page.getByRole('checkbox', { name: '我确认正式发布此版本', exact: true }).check(); await page.getByRole('button', { name: '正式发布此版本', exact: true }).click();
  await expect(page.getByRole('heading', { name: '上次操作结果待核对' })).toBeVisible(); await page.reload(); await expect(page.getByRole('button', { name: '正式发布此版本', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '核对原目标', exact: true }).click(); await expect(page.locator('.workflow-read-result')).toContainText('草稿'); expect(posts).toBe(1);
});
test('notification navigation does not mark read; selected confirmation performs one exact thread write', async ({ page }) => {
  await login(page); const item = { id: 7, repoId: 1, kind: 'issue', number: 1, title: 'Selected private notice', state: 'open', unread: true, updatedAt: '2026-11-10T00:00:00Z' }, posts: any[] = [];
  await page.route(/\/api\/portal\/v1\/notifications\?/, route => route.fulfill({ json: { items: item.unread ? [item] : [], page: 1, hasMore: false, ...(new URL(route.request().url()).searchParams.has('coverage') ? { coverage: { scope: 'native-page', complete: true } } : {}) } }));
  await page.route('**/api/portal/v1/notifications/7/read', route => { posts.push(route.request().postDataJSON()); item.unread = false; return route.fulfill({ json: item }); });
  await page.goto('/notifications'); await expect(page.getByText(item.title)).toBeVisible(); expect(posts).toHaveLength(0); await page.getByText('标为已读', { exact: true }).click();
  await expect(page.getByRole('button', { name: '标记此通知为已读', exact: true })).toBeDisabled(); await page.getByRole('checkbox', { name: '我确认标记此通知为已读', exact: true }).check(); await page.getByRole('button', { name: '标记此通知为已读', exact: true }).click();
  await expect(page.getByText(item.title)).toHaveCount(0); expect(posts).toHaveLength(1); expect(posts[0]).toEqual({ expected: { ...item, unread: true }, confirm: true });
});
test('recipient accepts portal invitation without sending a native membership grant', async ({ page }) => {
  const { me } = await login(page), item = { id: '12345678-1234-1234-1234-123456789abc', org: { id: 3, login: 'lab', name: 'Lab' }, team: { id: 2, orgId: 3, name: 'team', permission: 'write', revision: a + 'b'.repeat(24), editable: true }, issuer: { id: 99, login: 'owner' }, recipient: { id: me.user.id, login: me.user.login }, state: 'pending', expiresAt: '2026-11-17T00:00:00Z' }, posts: string[] = [];
  await page.route(/\/api\/portal\/v1\/org-invitations\?/, route => route.fulfill({ json: { items: [item], page: 1, hasMore: false } }));
  await page.route('**/api/portal/v1/org-invitations/*/accept', route => { posts.push(route.request().url()); item.state = 'accepted'; return route.fulfill({ json: item }); });
  await page.goto('/organizations?manage=1'); await expect(page.getByText('lab / team', { exact: true })).toBeVisible(); await page.getByRole('checkbox', { name: '我确认接受组织邀请', exact: true }).check(); await page.getByRole('button', { name: '接受组织邀请', exact: true }).click();
  await expect(page.getByText(/已接受，待管理员确认加入/)).toBeVisible(); expect(posts).toHaveLength(1); expect(posts[0]).toContain('/org-invitations/'); await expect(page.getByRole('button', { name: '确认受邀成员加入', exact: true })).toHaveCount(0);
});
test('dedicated cross-Fork merge cannot fall back to old same-repo merge endpoint', async ({ page }) => {
  const { me } = await login(page), pr: any = { number: 7, title: 'Cross Fork fixture', body: '', state: 'open', author: me.user, createdAt: '2026-11-10T00:00:00Z', updatedAt: '2026-11-10T00:00:00Z', baseRepoId: 1, headRepoId: 91, base: 'main', head: 'topic', baseSha: a, headSha: b, merged: false, mergeable: true }, posts: string[] = [];
  await page.route('**/api/portal/v1/repos/1/pulls/7', route => route.fulfill({ json: pr }));
  await page.route('**/api/portal/v1/repos/1/pulls/7/comments?*', route => route.fulfill({ json: { items: [], page: 1, hasMore: false } }));
  await page.route('**/api/portal/v1/repos/1/pulls/7/fork-diff?*', route => route.fulfill({ json: { number: 7, baseRepoId: 1, headRepoId: 91, baseBranch: 'main', headBranch: 'topic', baseSha: a, headSha: b, comparison: 'three-dot', text: '+safe fork change' } }));
  await page.route('**/api/portal/v1/repos/1/pulls/7/fork-reviews?*', route => route.fulfill({ json: { context: { number: 7, baseRepoId: 1, headRepoId: 91, baseBranch: 'main', headBranch: 'topic', baseSha: a, headSha: b }, items: [], page: 1, hasMore: false } }));
  await page.route(/\/api\/portal\/v1\/repos\/1\/pulls\/7\/(fork-merge|merge)$/, route => { posts.push(new URL(route.request().url()).pathname); pr.merged = true; pr.state = 'closed'; return route.fulfill({ json: { merged: true, number: 7, baseRepoId: 1, headRepoId: 91, headSha: b } }); });
  await page.goto('/repo/1/pulls/7'); await expect(page.getByLabel('跨 Fork PR 文件差异')).toContainText('+safe'); await expect(page.getByRole('button', { name: '安全合并此跨 Fork PR', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: '我确认安全合并此跨 Fork PR', exact: true }).check(); await page.getByRole('button', { name: '安全合并此跨 Fork PR', exact: true }).click(); await expect(page.getByText('已合并', { exact: true })).toBeVisible(); expect(posts).toEqual(['/api/portal/v1/repos/1/pulls/7/fork-merge']);
});
test('disabled capabilities hide write affordances; narrow management layout stays within viewport', async ({ page }) => {
  await login(page); await page.setViewportSize({ width: 375, height: 844 }); await page.goto('/organizations?manage=1'); await expect(page.getByRole('heading', { name: '组织写管理' })).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.route('**/api/portal/v1/write-capabilities', route => route.fulfill({ json: { releasePublish: false, notificationRead: false, organizationWrite: false, forkMerge: false } })); await page.reload(); await expect(page.getByText('当前环境未开放组织写管理。', { exact: true })).toBeVisible(); await expect(page.getByLabel('组织账号', { exact: true })).toHaveCount(0);
});

test('team role update replaces the selected revision before another management action', async ({ page }) => {
  await login(page); const org = { id: 3, login: 'lab', name: 'Lab' }; let team = { id: 2, orgId: 3, name: 'team', permission: 'read', revision: 'a'.repeat(64), editable: true }; const posts: any[] = [];
  await page.route('**/api/portal/v1/orgs/lab/manage', route => route.fulfill({ json: { org } }));
  await page.route('**/api/portal/v1/orgs/lab/manage/*?*', route => route.fulfill({ json: { items: route.request().url().includes('/teams?') ? [team] : [], page: 1, hasMore: false } }));
  await page.route('**/api/portal/v1/orgs/lab/teams/2/*?*', route => route.fulfill({ json: { team, items: [], page: 1, hasMore: false } }));
  await page.route('**/api/portal/v1/org-invitations?*', route => route.fulfill({ json: { items: [], page: 1, hasMore: false } }));
  await page.route('**/api/portal/v1/orgs/lab/teams/2/role', route => { posts.push(route.request().postDataJSON()); team = { ...team, permission: 'write', revision: 'b'.repeat(64) }; return route.fulfill({ json: team }); });
  await page.route('**/api/portal/v1/orgs/lab/invitations', route => { posts.push(route.request().postDataJSON()); return route.fulfill({ status: 409, json: { error: { code: 'INVITATION_CONTEXT_CHANGED', message: 'Fixture stop' } } }); });
  await page.goto('/organizations?manage=1&org=lab'); await page.getByRole('button', { name: 'team · 只读', exact: true }).click(); await page.getByText('调整团队权限', { exact: true }).click(); await page.getByRole('combobox', { name: '团队新权限', exact: true }).selectOption('write');
  await page.getByRole('checkbox', { name: '我确认调整团队 team 的权限', exact: true }).check(); await page.getByRole('button', { name: '调整团队 team 的权限', exact: true }).click(); await expect(page.getByRole('heading', { name: 'team · 写入', exact: true })).toBeVisible();
  await page.getByText('邀请现有账号加入团队', { exact: true }).click(); await page.getByLabel('受邀账号', { exact: true }).fill('invitee'); await page.getByRole('checkbox', { name: '我确认发出团队邀请 invitee', exact: true }).check(); await page.getByRole('button', { name: '发出团队邀请 invitee', exact: true }).click(); await expect(page.getByRole('alert').filter({ hasText: 'Fixture stop' })).toBeVisible();
  expect(posts[0].revision).toBe('a'.repeat(64)); expect(posts[1].revision).toBe('b'.repeat(64));
});

