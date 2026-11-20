import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await expect(page.getByRole('radio', { name: '文档协作' })).toHaveAttribute('aria-checked', 'true');
});

test('light project opens files first and routes its only upload entry to the existing editor', async ({ page }) => {
  await page.goto('/repo/1');
  const files = page.getByRole('region', { name: '项目文件', exact: true });
  await expect(files.getByLabel('README.md 文件内容', { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '项目导航' }).getByRole('link', { name: /上传/ })).toHaveCount(0);
  await files.getByRole('link', { name: 'docs', exact: true }).click();
  await files.getByRole('link', { name: '贡献指南.md', exact: true }).click();
  await expect(files.getByLabel('贡献指南.md 文件内容')).toContainText('尊重每一位贡献者');
  await expect(files.getByRole('link', { name: '贡献指南.md', exact: true })).toHaveAttribute('aria-current', 'true');
  await files.getByRole('link', { name: '上传文件', exact: true }).click();
  await expect(page).toHaveURL(/\/repo\/1\/upload$/);
  await expect(page.getByRole('dialog', { name: '上传与网页修改' })).toBeVisible();
  await expect(page.getByRole('list', { name: '上传进度' })).toBeVisible();
});

test('project history holds the selected file at a fixed version until explicitly returning to current', async ({ page }) => {
  const root = '/api/portal/v1/repos/1';
  const current = await (await page.request.get(root + '/tree?ref=main')).json();
  const older = await (await page.request.get(root + '/tree?ref=develop')).json();
  await page.route('**/api/portal/v1/repos/1/commits?*', route => route.fulfill({ json: {
    page:1, hasMore:false, items:[
      { sha:current.commitSha, message:'当前示例快照', author:'lin', createdAt:'2026-10-25T08:00:00Z' },
      { sha:older.commitSha, message:'另一份示例快照', author:'lin', createdAt:'2026-10-24T08:00:00Z' },
    ],
  } }));
  await page.goto('/repo/1?path=README.md');
  await page.getByRole('link', { name: '查看项目版本' }).click();
  await page.getByRole('link', { name: /另一份示例快照/ }).click();
  await expect(page.getByLabel('README.md 文件内容')).toContainText('开发分支');
  await expect(page.getByText('固定版本', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: '上传文件', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '下载文件', exact: true })).toHaveAttribute('href', new RegExp(older.commitSha));
  await page.getByRole('link', { name: '返回当前版本' }).click();
  await expect(page.getByLabel('README.md 文件内容')).not.toContainText('开发分支');
  await expect(page.getByRole('link', { name: '上传文件', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(page.getByRole('separator', { name: '调整代码目录宽度' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '项目导航' }).getByRole('link', { name: '上传代码', exact: true })).toBeVisible();
});

test('a reader can still navigate files without an upload affordance', async ({ page }) => {
  // Project 6 is publicly shared but Lin is not a member.
  await page.goto('/repo/6');
  const files = page.getByRole('region', { name: '项目文件', exact: true });
  await expect(files.getByRole('link', { name: '查看项目版本' })).toBeVisible();
  await expect(files.getByRole('link', { name: '上传文件', exact: true })).toHaveCount(0);
  await files.getByText(/^其他文件/).click();
  await files.getByRole('link', { name: 'src', exact: true }).click();
  await files.getByText(/^其他文件/).click();
  await files.getByRole('link', { name: 'main.py', exact: true }).click();
  await expect(files.getByLabel('main.py 文件内容')).toContainText('mean_temperature');
});

test('course group compares two report snapshots and can download either original', async ({ page }) => {
  await page.goto('/repo/4');
  await expect(page.getByLabel('课程报告.txt 文件内容')).toContainText('定稿补充');
  await expect(page.getByRole('button', { name: /源码/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'package.json', exact: true })).toBeHidden();
  await page.getByRole('link', { name: '查看项目版本' }).click();
  await page.getByRole('checkbox', { name: /选择版本：报告初稿/ }).check();
  await page.getByRole('checkbox', { name: /选择版本：报告定稿/ }).check();
  await page.getByRole('link', { name: '对比所选版本' }).click();
  await expect(page.getByLabel('第一个版本文本')).toContainText('初稿以开放时间');
  await expect(page.getByLabel('第二个版本文本')).toContainText('定稿补充');
  const oldHref = await page.getByRole('link', { name: '下载第一个版本原件' }).getAttribute('href');
  const newHref = await page.getByRole('link', { name: '下载第二个版本原件' }).getAttribute('href');
  expect(oldHref).not.toBe(newHref);
  expect(await (await page.request.get(oldHref!)).text()).toContain('初稿以开放时间');
  expect(await (await page.request.get(newHref!)).text()).toContain('定稿补充');
  await page.getByRole('link', { name: '退出对比' }).click();
  await page.getByRole('link', { name: '与当前版对比' }).click();
  await expect(page.getByLabel('当前版本文本')).toContainText('定稿补充');
});

test('binary files have two original downloads without a fabricated content comparison', async ({ page }) => {
  const root = '/api/portal/v1/repos/1';
  const old = await (await page.request.get(root + '/tree?ref=develop')).json();
  await page.goto('/repo/1?' + new URLSearchParams({ ref: old.commitSha, path: 'docs/sample.bin' }));
  await page.getByRole('link', { name: '与当前版对比' }).click();
  await expect(page.getByText(/暂不支持在线逐行对比/)).toBeVisible();
  await expect(page.getByRole('link', { name: '下载第一个版本原件' })).toBeVisible();
  await expect(page.getByRole('link', { name: '下载当前版本原件' })).toBeVisible();
  await expect(page.getByLabel('当前版本文本')).toHaveCount(0);
});
