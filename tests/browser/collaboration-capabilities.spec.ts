import { expect, test } from '@playwright/test';

test('explicitly off collaboration capabilities hide entry points and never request disabled endpoints', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: 'gitea', collaborationFeatures: {
      subscriptions: false, notifications: false, notificationCount: false, account: false, refWrite: false,
      issueMetadata: { labels: false, assignees: false, milestone: false },
      issueTemplates: { config: false, form: false, markdown: false },
      nativeReviewThreads: false, nativePullDrafts: false,
    } } });
  });
  const disabled: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/portal/v1/') && (/\/(?:subscription|notifications|account|issue-template-config|issue-forms|issue-markdown-templates|labels|assignees|milestones?|pull-drafts|draft-state|review-threads)(?:\/|$)/.test(path) || request.method() === 'POST' && path.endsWith('/refs'))) disabled.push(path);
  });
  await page.goto('/repo/1/issues/new');
  await expect(page.getByRole('button', { name: '提交 Issue', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: '从模板创建', exact: true })).toHaveCount(0);
  await expect(page.getByText('标签、负责人和里程碑（可选）', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('项目关注设置')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '通知收件箱' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '账户设置' })).toHaveCount(0);
  await page.goto('/repo/1/pulls/new');
  await expect(page.getByRole('heading', { name: '创建 PR' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: '创建为草稿 PR' })).toHaveCount(0);
  await page.goto('/repo/1/refs?kind=tag');
  await expect(page.getByText('当前环境仅开放分支与标签浏览。', { exact: true })).toBeVisible();
  await page.goto('/account?section=sessions');
  await expect(page.getByText('当前环境尚未开放账户设置。', { exact: true })).toBeVisible();
  await page.goto('/notifications');
  await expect(page.getByText('当前环境尚未开放通知。', { exact: true })).toBeVisible();
  expect(disabled).toEqual([]);
});
