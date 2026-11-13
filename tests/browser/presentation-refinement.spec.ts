import { test, expect, type Page } from '@playwright/test';
import { appearance, expectSelectionRefraction } from './ui-helpers';

async function login(page: Page) {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.locator('.home-grid .repository-card').first()).toBeVisible();
}

test('cards separate owner and name while keeping upload, review and restricted member information', async ({ page }, info) => {
  await login(page);
  // Exercise the actual boundary that the full suite exposed: earlier cases can
  // fill page one with owned projects, pushing restricted members to later pages.
  const me = await (await page.request.get('/api/portal/v1/me')).json();
  const prefix = `card-pagination-${Date.now()}`;
  for (let i = 0; i < 13; i++) {
    const created = await page.request.post('/api/portal/v1/repos', {
      headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': me.csrfToken },
      data: { name: `${prefix}-${i}`, description: 'Synthetic pagination fixture', visibility: 'private' },
    });
    expect(created.ok()).toBe(true);
  }
  await page.goto('/projects');
  const repo = await (await page.request.get('/api/portal/v1/repos/1')).json();
  const restricted = await (await page.request.get('/api/portal/v1/repos/7')).json();
  expect(restricted.permissions.admin).toBe(false);
  const search = page.getByRole('searchbox', { name: '搜索项目名称', exact: true });
  await search.fill(repo.name);
  const title = `${repo.owner} / ${repo.name}`;
  const card = page.locator('.repository-card').filter({ has: page.getByRole('link', { name: title, exact: true }) });
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('link', { name: title, exact: true })).toHaveAttribute('href', '/repo/1');
  const sizes = await card.evaluate(el => ({ owner: parseFloat(getComputedStyle(el.querySelector('.repository-owner')!).fontSize), name: parseFloat(getComputedStyle(el.querySelector('.repository-name')!).fontSize) }));
  expect(sizes.name).toBe(16); expect(sizes.name).toBeGreaterThan(sizes.owner);
  await expect(card.getByRole('link', { name: '上传代码', exact: true })).toHaveAttribute('href', '/repo/1/upload');
  await expect(card.getByRole('link', { name: '修改审核', exact: true })).toHaveAttribute('href', '/repo/1/pulls');
  await search.fill(restricted.name);
  const restrictedCard = page.locator('.repository-card').filter({ has: page.getByRole('link', { name: `${restricted.owner} / ${restricted.name}`, exact: true }) });
  await expect(restrictedCard.locator('.restricted-members')).toHaveAttribute('title', '查看成员名单需管理员权限');
  await expect(restrictedCard.locator('.restricted-members')).toHaveText('成员仅管理员可见');
  await search.fill(repo.name); await expect(card).toBeVisible();
  for (const theme of ['light', 'dark']) {
    await appearance(page, theme);
    await page.screenshot({ path: info.outputPath(`cards-${theme}-1440.png`), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 375, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('cards-dark-375.png'), animations: 'disabled' });
});

test('grouped settings persist reduced effects and preserve mode, input and keyboard dismissal', async ({ page }, info) => {
  await login(page); await page.goto('/projects/new');
  await page.getByLabel('项目名称', { exact: true }).fill('keep-input-through-preferences');
  await page.locator('.workspace-options summary').click();
  const panel = page.locator('.settings-panel');
  for (const heading of ['外观与动态效果', '操作引导', '工作区布局']) await expect(panel.getByRole('heading', { name: heading })).toBeVisible();
  await panel.getByRole('checkbox', { name: /减少动态效果/ }).check();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
  await expect(page.locator('.workspace-glass[data-lg-renderer="svg"]')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('settings-grouped-light.png'), animations: 'disabled' });
  await page.keyboard.press('Escape'); await expect(page.locator('.workspace-options summary')).toBeFocused();
  await expect(page.getByLabel('项目名称', { exact: true })).toHaveValue('keep-input-through-preferences');
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
  await expect(page.getByLabel('项目名称', { exact: true })).toHaveValue('keep-input-through-preferences');
  await page.reload(); await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
  await appearance(page, 'dark'); await page.setViewportSize({ width: 375, height: 900 });
  await page.locator('.workspace-options summary').click();
  await expect(panel.getByRole('checkbox', { name: '操作完成后显示下一步引导', exact: true })).toBeVisible();
  const bounds = (await panel.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(375);
  await page.screenshot({ path: info.outputPath('settings-grouped-dark-375.png'), animations: 'disabled' });
  await panel.getByRole('checkbox', { name: /减少动态效果/ }).uncheck();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'system');
  await expectSelectionRefraction(page);
});

test('creation facts use confirmed server values rather than the requested visibility or a hardcoded branch', async ({ page }, info) => {
  await login(page);
  let posts = 0;
  await page.route('**/api/portal/v1/repos', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts++; const response = await route.fetch(), body = await response.json();
    // Simulate a service applying a stricter visibility policy and choosing its own branch.
    await route.fulfill({ response, json: { ...body, visibility: 'private', defaultBranch: 'server-confirmed-branch' } });
  });
  await page.goto('/projects/new');
  await page.getByLabel('项目名称', { exact: true }).fill(`receipt-${Date.now()}`);
  await page.getByRole('radio', { name: '全校可见', exact: true }).check();
  await page.getByRole('button', { name: '创建项目', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '项目已创建', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.result-summary')).toContainText('成员可见');
  await expect(dialog.locator('.result-summary')).toContainText('server-confirmed-branch');
  await expect(dialog.locator('.result-summary')).not.toContainText('全校可见');
  await expect(dialog.getByRole('link', { name: '查看项目', exact: true })).toHaveAttribute('href', /\/repo\/\d+$/);
  await page.setViewportSize({ width: 375, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('create-confirmed-facts-375.png'), animations: 'disabled' });
  expect(posts).toBe(1);
});

for (const light of [true, false]) test(`${light ? 'light' : 'professional'} upload summary distinguishes returned branch, commit and PR state`, async ({ page }, info) => {
  await login(page); await appearance(page, 'dark');
  if (!light) await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const response = await route.fetch(); await route.fulfill({ json: { ...(await response.json()), mode: 'gitea' } });
  });
  let posts = 0;
  await page.route('**/repos/1/auto-pr', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { branch: 'auto-pr/confirmed', draftSha: null, pull: null, state: 'none', appendSupported: true } });
    posts++; const body = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { change: { branch: 'auto-pr/confirmed', baseSha: body.baseSha, commitSha: 'c'.repeat(40), files: body.files.map(({ path, operation }: any) => ({ path, operation })) }, pull: { number: 27, headSha: 'c'.repeat(40) }, appendSupported: true } });
  });
  await page.route('**/repos/1/changes', route => {
    posts++; const body = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { branch: body.newBranch, baseSha: body.baseSha, commitSha: 'd'.repeat(40), files: body.files.map(({ path, operation }: any) => ({ path, operation })) } });
  });
  await page.goto('/repo/1/upload');
  await page.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await page.getByLabel('文件路径 1', { exact: true }).fill('receipt.txt');
  await page.getByLabel('文件内容 1', { exact: true }).fill('one confirmed change\n');
  await page.getByLabel('提交说明', { exact: true }).fill('docs: verify receipt');
  if (!light) await page.getByLabel('新分支名称', { exact: true }).fill('web/confirmed');
  await page.getByRole('button', { name: '核对文件差异', exact: true }).click();
  const preview = page.locator('.upload-preview .result-summary');
  await expect(preview).toContainText('docs: verify receipt');
  await expect(preview).toContainText('新增 1 / 修改 0 / 删除 0');
  await page.screenshot({ path: info.outputPath(`preflight-${light ? 'light' : 'professional'}.png`), animations: 'disabled' });
  await page.getByRole('checkbox', { name: /我已核对以上/ }).check();
  await page.getByRole('button', { name: light ? '上传代码并提交审核' : '提交到新分支', exact: true }).click();
  if (light) {
    const result = page.getByRole('dialog', { name: '上传已完成', exact: true });
    await expect(result.locator('.result-summary')).toContainText('auto-pr/confirmed');
    await expect(result.locator('.result-summary')).toContainText('#27');
    await expect(result.locator('.result-summary code')).toHaveAttribute('title', 'c'.repeat(40));
    await expect(result).toContainText('修改尚未合并到主分支');
    await page.screenshot({ path: info.outputPath('light-upload-receipt.png'), animations: 'disabled' });
  } else {
    await expect(page.locator('.upload-success .result-summary')).toContainText('web/confirmed');
    await expect(page.locator('.upload-success .result-summary')).toContainText('尚未创建（下一步）');
    await expect(page.locator('.upload-success .result-summary code')).toHaveAttribute('title', 'd'.repeat(40));
    await expect(page.getByRole('link', { name: '继续创建修改审核', exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('professional-upload-receipt.png'), animations: 'disabled' });
  }
  expect(posts).toBe(1);
});
