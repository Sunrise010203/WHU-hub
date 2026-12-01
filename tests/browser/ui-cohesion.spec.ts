import { test, expect, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

async function login(page: Page) {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
}

test('navigation can scroll while logout stays reachable on short desktops and phones', async ({ page }) => {
  for (const viewport of [{ width: 1280, height: 812 }, { width: 1024, height: 600 }, { width: 768, height: 560 }, { width: 375, height: 667 }]) {
    await page.setViewportSize(viewport); await login(page);
    if (viewport.width <= 740) await page.getByRole('button', { name: '打开导航', exact: true }).click();
    const help = page.getByRole('navigation', { name: '支持导航', exact: true }).getByRole('link', { name: '使用指南', exact: true });
    await help.click(); await expect(page).toHaveURL(/\/help$/);
    if (viewport.width <= 740) await page.getByRole('button', { name: '打开导航', exact: true }).click();
    const exit = page.getByRole('button', { name: '退出登录', exact: true });
    const bounds = await exit.boundingBox(); expect(bounds).not.toBeNull();
    expect(bounds!.y).toBeGreaterThanOrEqual(0); expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height + 1);
    await exit.click(); await expect(page.getByRole('button', { name: '进入示例工作台', exact: true })).toBeVisible();
  }
});

test('scope cards support keyboard selection and preserve unsaved fields across both modes and themes', async ({ page }) => {
  await login(page); await page.goto('/projects/new');
  const privateScope = page.getByRole('radio', { name: '成员可见', exact: true }), campus = page.getByRole('radio', { name: '全校可见', exact: true });
  await expect(privateScope).toBeChecked(); await privateScope.focus(); await page.keyboard.press('ArrowRight');
  await expect(campus).toBeChecked(); await page.getByLabel('项目名称', { exact: true }).fill('scope-card-unsaved');
  await appearance(page, 'dark'); await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(campus).toBeChecked(); await expect(page.getByLabel('项目名称', { exact: true })).toHaveValue('scope-card-unsaved');
  await page.getByRole('combobox', { name: '项目场景', exact: true }).selectOption('coursework');
  await expect(privateScope).toBeChecked(); await expect(campus).toBeDisabled(); await expect(privateScope).toBeDisabled();
  await page.getByRole('combobox', { name: '项目场景', exact: true }).selectOption('research'); await expect(campus).toBeEnabled();
  await expect(privateScope).toBeChecked();
});

test('a test banner does not hide the account row or shift the selected navigation marker', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 }); await login(page);
  await page.evaluate(() => {
    const banner = document.createElement('div'); banner.className = 'trial-bar'; banner.textContent = '本机布局夹具 · 虚构数据';
    Object.assign(banner.style, { position: 'fixed', top: '0', left: '0', right: '0', height: '38px', zIndex: '80', background: '#e6f1eb' });
    document.body.prepend(banner);
  });
  await page.getByRole('button', { name: '打开导航', exact: true }).click();
  await page.getByRole('navigation', { name: '支持导航', exact: true }).getByRole('link', { name: '使用指南', exact: true }).click();
  await page.getByRole('button', { name: '打开导航', exact: true }).click();
  const target = page.locator('.sidebar-navigation a[aria-current="page"]'); await target.scrollIntoViewIfNeeded();
  await expect.poll(async () => {
    const a = (await target.boundingBox())!, b = (await page.locator('.sidebar-navigation .sliding-selection').boundingBox())!;
    return Math.abs(a.y - b.y) + Math.abs(a.height - b.height);
  }).toBeLessThan(2);
  const exit = page.getByRole('button', { name: '退出登录', exact: true }), bounds = (await exit.boundingBox())!;
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(601); await exit.click();
  await expect(page.getByRole('button', { name: '进入示例工作台', exact: true })).toBeVisible();
});

test('failed creation keeps fields and sends the selected real scope without a false success', async ({ page }) => {
  await login(page); await page.goto('/projects/new'); let payload: any, writes = 0;
  await page.route('**/api/portal/v1/repos', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    writes++; payload = route.request().postDataJSON();
    await route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: '名称已存在，请修改后重试。' } } });
  });
  await page.getByLabel('项目名称', { exact: true }).fill('existing-repo');
  await page.getByRole('textbox', { name: '项目说明', exact: true }).fill('失败后保留这份说明');
  await page.getByRole('radio', { name: '全校可见', exact: true }).check();
  await page.getByRole('button', { name: '创建项目', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('名称已存在');
  await expect(page.getByRole('textbox', { name: '项目说明', exact: true })).toHaveValue('失败后保留这份说明');
  await expect(page.getByRole('radio', { name: '全校可见', exact: true })).toBeChecked();
  expect(writes).toBe(1); expect(payload.visibility).toBe('campus'); expect(payload.name).toBe('existing-repo');
  await expect(page.getByRole('dialog', { name: '项目已创建', exact: true })).toHaveCount(0);
});

test('project cards use three readable columns at 1280 and keep touch actions visible', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 812 }); await login(page); await page.goto('/projects');
  // Other cases create real demo projects. Use a bounded real fixture rather
  // than treating whichever projects happen to fill page one as fixed content.
  const origin=new URL(page.url()).origin, me=await(await page.request.get('/api/portal/v1/me')).json();
  const prefix='ui-layout-'+Date.now().toString(36).slice(-5);
  for(let i=0;i<3;i++){
    const created=await page.request.post('/api/portal/v1/repos',{headers:{Origin:origin,'X-CSRF-Token':me.csrfToken},data:{name:`${prefix}-${i}`,description:'Layout acceptance fixture',visibility:'private'}});
    expect(created.ok()).toBe(true);
  }
  await page.reload();await page.getByRole('radio',{name:'文档协作',exact:true}).click();
  await page.getByRole('searchbox',{name:'搜索项目名称',exact:true}).fill(prefix);
  const cards = page.locator('.doc-desk-list li'); await expect(cards).not.toHaveCount(0);
  await expect(cards).toHaveCount(3);
  const first = (await cards.nth(0).boundingBox())!, third = (await cards.nth(2).boundingBox())!;
  expect(third.y).toBeGreaterThan(first.y); expect(first.height).toBeLessThan(100);
  expect(await cards.first().locator('.doc-desk-row-main > span').evaluate(e => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(13);
  await expect(cards.first().getByRole('link')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('project-cards-light.png'), animations: 'disabled' });
  await appearance(page, 'dark'); await page.keyboard.press('Tab');
  await page.screenshot({ path: info.outputPath('project-cards-dark.png'), animations: 'disabled' });
  const selected = page.locator('.sidebar-navigation .sliding-selection');
  // The shared glass marker paints its dark material in the decorative layer.
  const material = await selected.evaluate(e => getComputedStyle(e, '::before').backgroundImage);
  expect(material).toContain('linear-gradient'); expect(material).toContain('57, 70, 86');
  await expect(page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '我的项目', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('mobile code starts earlier without losing version, download or mode controls', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 }); await login(page); await page.getByRole('radio', { name: '代码协作', exact: true }).click(); await page.goto('/repo/1');
  await page.getByLabel('README.md 文件内容').waitFor();
  await expect(page.getByLabel('版本类型', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '展开文件目录', exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const code = (await page.locator('.code-main').boundingBox())!;
  // Keep the 550px layout budget with four pixels for platform font metrics.
  expect(code.width).toBeGreaterThanOrEqual(320); expect(code.y).toBeLessThan(554);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  const before = (await page.locator('.display-mode-switch').boundingBox())!;
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  const after = (await page.locator('.display-mode-switch').boundingBox())!;
  expect(after.x).toBe(before.x); expect(after.y).toBe(before.y);
  await appearance(page, 'dark'); await page.screenshot({ path: info.outputPath('mobile-reader-dark.png'), animations: 'disabled' });
});
