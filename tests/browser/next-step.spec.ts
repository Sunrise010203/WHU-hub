import { appearance } from './ui-helpers';
import { test, expect, type Page } from '@playwright/test';

async function login(page: Page) { await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click(); await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible(); }
async function create(page: Page) {
  const name = `next-step-${Date.now()}`;
  await page.goto('/projects/new'); await page.getByLabel('项目名称', { exact: true }).fill(name);
  await page.getByLabel('项目说明', { exact: true }).fill('下一步引导测试项目说明');
  await page.getByRole('button', { name: '创建项目', exact: true }).click(); await page.waitForURL(url => /^\/repo\/\d+$/.test(url.pathname)); return name;
}
async function options(page: Page) { await page.locator('.workspace-options summary').click(); return page.getByRole('checkbox', { name: '操作完成后显示下一步引导', exact: true }); }

test('guide outside dismissal respects opt-out and never clicks through to background', async ({ page }) => {
  await login(page); await create(page);
  const dialog = page.getByRole('dialog', { name: '项目已创建', exact: true });
  await dialog.getByRole('heading').click(); await expect(dialog).toBeVisible();
  await page.getByRole('checkbox', { name: '以后不再弹出此界面', exact: true }).check();
  const url = page.url(); await page.mouse.click(20, 100);
  await expect(dialog).toHaveCount(0); expect(page.url()).toBe(url);
  await page.reload(); await expect(await options(page)).not.toBeChecked();
});

test('successful creation offers a real project-specific upload action; keyboard dismissal restores background', async ({ page }) => {
  await login(page); await create(page);
  const prompt = page.getByRole('dialog', { name: '项目已创建', exact: true }); await expect(prompt).toBeVisible();
  await expect(prompt.getByText('这是示例项目', { exact: false })).toBeVisible();
  const id = new URL(page.url()).pathname.split('/').at(-1);
  await expect(prompt.getByRole('link', { name: '上传第一份文件', exact: true })).toHaveAttribute('href', `/repo/${id}/upload`);
  await expect(prompt.getByRole('button', { name: '关闭下一步引导' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await prompt.evaluate(e => e.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape'); await expect(prompt).toHaveCount(0);
  expect(await page.locator('#root').evaluate(e => (e as HTMLElement).inert)).toBe(false);
  await page.reload(); await expect(prompt).toHaveCount(0);
});

test('opt-out persists per account and can be re-enabled without replaying past success', async ({ page }) => {
  await login(page); await create(page);
  await page.getByRole('checkbox', { name: '以后不再弹出此界面', exact: true }).check();
  await page.getByRole('button', { name: '稍后再说', exact: true }).click();
  await page.reload(); await expect(await options(page)).not.toBeChecked();
  await create(page); await expect(page.getByRole('dialog', { name: '项目已创建' })).toHaveCount(0);
  await (await options(page)).check();
  await expect(page.getByRole('dialog', { name: '项目已创建' })).toHaveCount(0);
  await create(page); await expect(page.getByRole('dialog', { name: '项目已创建' })).toBeVisible();
  await page.getByRole('checkbox', { name: '以后不再弹出此界面', exact: true }).check(); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '退出登录' }).click(); await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await expect(await options(page)).toBeChecked();
});

test('professional mode retains direct creation flow; tutorial also exposes guidance preference', async ({ page }) => {
  await login(page); await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await create(page); await expect(page.getByRole('dialog', { name: '项目已创建' })).toHaveCount(0);
  await page.goto('/help'); await page.locator('.guide-preferences summary').click(); const toggle = page.getByRole('checkbox', { name: '操作完成后显示下一步引导', exact: true });
  await expect(toggle).toBeChecked(); await toggle.uncheck(); await page.reload(); await page.locator('.guide-preferences summary').click(); await expect(toggle).not.toBeChecked();
});

test('375px dark guide fits, primary action replaces the prompt with upload instead of stacking dialogs', async ({ page }) => {
  await login(page); await appearance(page, 'dark'); await page.setViewportSize({ width: 375, height: 844 });
  await create(page); const prompt = page.getByRole('dialog', { name: '项目已创建', exact: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(await prompt.evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(24, 33, 45)');
  await prompt.getByRole('link', { name: '上传第一份文件', exact: true }).click();
  await expect(prompt).toHaveCount(0); await expect(page.getByRole('dialog', { name: '上传与网页修改' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

async function mockUpload(page: Page, failure = false) {
  await login(page);
  await page.route('**/api/portal/v1/me', async route => { const body = await (await route.fetch()).json(); await route.fulfill({ json: { ...body, mode: 'gitea' } }); });
  let writes = 0;
  await page.route('**/repos/1/auto-pr', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { branch: 'auto-pr/lin', draftSha: null, pull: null, state: 'none', appendSupported: true } });
    writes++; const input = route.request().postDataJSON();
    if (failure) return route.fulfill({ status: 503, json: { error: { code: 'AUTO_PR_OUTCOME_UNKNOWN', message: '提交结果待核对' } } });
    return route.fulfill({ status: 201, json: { change: { branch: 'auto-pr/lin', baseSha: input.baseSha, commitSha: 'c'.repeat(40), files: input.files.map(({ path, operation }: any) => ({ path, operation })) }, pull: { number: 17, headSha: 'c'.repeat(40) }, appendSupported: true } });
  });
  await page.goto('/repo/1/upload'); await page.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await page.getByLabel('文件路径 1', { exact: true }).fill('guide.txt'); await page.getByLabel('文件内容 1', { exact: true }).fill('guide test\n');
  await page.getByLabel('提交说明', { exact: true }).fill('guide test');
  await page.getByRole('button', { name: '核对文件差异' }).click(); await page.getByRole('checkbox', { name: /我已核对以上/ }).check();
  await page.getByRole('button', { name: '上传文件并提交审核', exact: true }).click(); return () => writes;
}

test('confirmed upload gives the returned PR and a clean continue-upload action without any extra POST', async ({ page }) => {
  const count = await mockUpload(page);
  const prompt = page.getByRole('dialog', { name: '上传已完成', exact: true }); await expect(prompt).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(prompt.getByText('修改尚未合并到主分支。', { exact: false })).toBeVisible();
  await expect(prompt.getByRole('link', { name: '查看审核 #17', exact: true })).toHaveAttribute('href', '/repo/1/pulls/17');
  await prompt.getByRole('button', { name: '继续上传文件', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '上传与网页修改' })).toBeVisible(); await expect(page.locator('.upload-file')).toHaveCount(0);
  await expect(page.getByLabel('提交说明', { exact: true })).toHaveValue(''); expect(count()).toBe(1);
});

test('uncertain writes retain upload recovery and never show a success guide', async ({ page }) => {
  const count = await mockUpload(page, true);
  await expect(page.getByRole('heading', { name: '上次操作的结果待核对' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: '上传已完成' })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '上传与网页修改' })).toBeVisible(); expect(count()).toBe(1);
});

for (const immediate of [false, true]) test(`upload success handoff releases background and scroll after guide dismissal (${immediate ? 'immediate' : 'after exit animation'})`, async ({ page }) => {
  const count = await mockUpload(page); await expect(page.getByRole('dialog', { name: '上传已完成', exact: true })).toBeVisible();
  if (!immediate) await expect(page.locator('.upload-overlay')).toHaveCount(0);
  await page.getByRole('button', { name: '关闭下一步引导', exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.locator('#root').evaluate(element => (element as HTMLElement).inert)).toBe(false); expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  await page.getByRole('radio', { name: '代码协作', exact: true }).click(); await expect(page.getByRole('radio', { name: '代码协作', exact: true })).toHaveAttribute('aria-checked', 'true'); expect(count()).toBe(1);
});

test('light Fork upload offers upstream PR preparation without creating it automatically', async ({ page }) => {
  await page.route('**/api/portal/v1/repos/1', async route => { const repo = await (await route.fetch()).json(); await route.fulfill({ json: { ...repo, fork: true, parentId: 4 } }); });
  const count = await mockUpload(page); const prompt = page.getByRole('dialog', { name: '修改已保存在个人 Fork', exact: true }); await expect(prompt).toBeVisible(); await expect(prompt.getByRole('link', { name: '向原项目发起 PR', exact: true })).toHaveAttribute('href', '/repo/4/forks?forkId=1&head=auto-pr%2Flin'); await expect(prompt.getByRole('link', { name: '查看副本内审核 #17', exact: true })).toHaveAttribute('href', '/repo/1/pulls/17'); expect(count()).toBe(1);
});
