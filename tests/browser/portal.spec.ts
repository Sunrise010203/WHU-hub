import { chooseOption } from './ui-helpers';
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
const screenshots = process.env.UI_EVIDENCE_DIR || 'docs/evidence/screenshots';
fs.mkdirSync(screenshots, { recursive: true });
test.beforeEach(async ({ browser }, info) => { info.annotations.push({ type: 'browser-version', description: browser.version() }); });
async function login(page: Page) {
  await page.goto('/');
  await expect(page.getByText('示例环境 · 非正式服务', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  const mode = page.getByRole('radio', { name: '代码协作', exact: true });
  await mode.click();
  await expect(mode).toHaveAttribute('aria-checked', 'true');
}
async function code(page: Page) {
  await login(page);
  await page.goto('/repo/1');
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
  await page.getByRole('button', { name: '源码', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('ref')).toMatch(/^[a-f0-9]{40}$/);
}
test('explicit demo login, usable home, create entry and logout', async ({ page }) => {
  await page.goto('/');
  await page.screenshot({ path: `${screenshots}/01-login.png`, fullPage: true });
  await login(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('代码工作台');
  await page.screenshot({ path: `${screenshots}/02-workbench.png`, fullPage: true });
  await page.getByRole('link', { name: '创建项目', exact: true }).click();
  await expect(page.getByRole('heading', { name: '创建项目', exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: '成员可见', exact: true })).toBeChecked();
  await page.getByRole('link', { name: '取消', exact: true }).click();
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(page.getByRole('button', { name: '进入示例工作台' })).toBeVisible();
});
test('project guide switches steps by keyboard and leads to project selection', async ({ page }) => {
  await login(page); await page.getByRole('button', { name: '显示协作指引', exact: true }).click();
  const guide = page.getByRole('region', { name: '协作指引' });
  await expect(guide.getByRole('heading', { name: '为代码准备一个项目' })).toBeVisible();
  const uploadStep = guide.getByRole('button', { name: /上传代码/ });
  await uploadStep.focus();
  await page.keyboard.press('Enter');
  await expect(uploadStep).toHaveAttribute('aria-pressed', 'true');
  await expect(guide.getByRole('heading', { name: '把第一份代码放进去' })).toBeVisible();
  await guide.getByRole('button', { name: /邀请成员/ }).click();
  await expect(guide.getByText(/需要管理权限时，请联系项目负责人。/)).toBeVisible();
  await guide.getByRole('button', { name: /审核修改/ }).click();
  await guide.getByRole('link', { name: '选择项目查看审核' }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('我的项目');
});

test('empty project list offers a clear first-project action', async ({ page }) => {
  await login(page);
  await page.route('**/api/portal/v1/workspace/repos?*', async route => {
    await route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 12 } });
  });
  await page.goto('/projects');
  await page.getByRole('link', { name: '创建第一个项目', exact: true }).click();
  await expect(page.getByRole('heading', { name: '创建项目', exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: '成员可见', exact: true })).toBeChecked();
});

for (const [scenario, canWrite, webWrite] of [['web-first', true, true], ['gitea-first', true, false], ['read-only', false, false]] as const) {
  test(`empty repository shows the available first-upload path for ${scenario}`, async ({ page }) => {
    await login(page);
    await page.route('**/api/portal/v1/me', async route => {
      const me = await (await route.fetch()).json();
      await route.fulfill({ json: { ...me, mode: 'gitea', collaborationFeatures: { ...me.collaborationFeatures, webWrite } } });
    });
    const nativeUrl = 'https://git.example.test/luojia-lab/luojia-campus-guide';
    await page.route('**/api/portal/v1/repos/1', async route => {
      const response = await route.fetch();
      const repository = await response.json();
      await route.fulfill({
        json: { ...repository, htmlUrl: nativeUrl, empty: true, permissions: { read: true, write: canWrite, admin: canWrite } },
      });
    });
    await page.goto('/repo/1');
    await expect(page.getByRole('link', { name: '查看上传与协作步骤' })).toHaveAttribute('href', '/help');
    const web = page.getByRole('link', { name: '网页上传第一份代码', exact: true });
    const native = page.getByRole('link', { name: '在 Gitea 中完成首次上传', exact: true });
    if (webWrite) {
      await expect(web).toHaveAttribute('href', '/repo/1/upload?view=code');
      await expect(native).toHaveCount(0);
    } else if (canWrite) {
      await expect(native).toHaveAttribute('href', nativeUrl);
      await expect(web).toHaveCount(0);
    } else {
      await expect(page.getByRole('heading', { name: '等待项目成员上传代码' })).toBeVisible();
      await expect(web).toHaveCount(0);
      await expect(native).toHaveCount(0);
    }
  });
}

test('project search, empty state and share list', async ({ page }) => {
  await login(page);
  await page.goto('/projects');
  const search = page.getByRole('searchbox', { name: '搜索项目名称' });
  await search.fill('remote-sensing');
  await expect(page.locator('.repo-card')).toHaveCount(1);
  await expect(page.locator('.repo-card')).toContainText('remote-sensing-lab');
  await search.fill('nothing-matches-this');
  await expect(page.locator('.repo-card')).toHaveCount(0);
  await expect(page.locator('.workbench-empty')).toBeVisible();
  await page.goto('/explore');
  await expect(page.locator('.repo-card')).toHaveCount(5);
  await expect(page.locator('.repo-card .visibility.private')).toHaveCount(0);
  await page.screenshot({ path: `${screenshots}/03-campus-projects.png`, fullPage: true });
});
test('tree expansion, 20 file switches, commit URL and history', async ({ page }) => {
  await code(page);
  await page.getByRole('button', { name: 'src', exact: true }).click();
  const files = ['main.py', 'index.ts'];
  for (let i = 0; i < 20; i++) await page.getByRole('button', { name: files[i % 2], exact: true }).click();
  await expect(page.getByLabel('index.ts 文件内容')).toBeVisible();
  await expect(page.locator('.file-tree .tree-item.selected')).toHaveText('index.ts');
  await expect(page).toHaveURL(/path=src%2Findex.ts/);
  await page.getByRole('button', { name: 'main.py', exact: true }).click();
  await expect(page.getByLabel('main.py 文件内容')).toContainText('mean_temperature');
  await page.goBack();
  await expect(page.getByLabel('index.ts 文件内容')).toBeVisible();
  await expect(page.getByRole('button', { name: 'src', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await page.goForward();
  await expect(page.getByLabel('main.py 文件内容')).toBeVisible();
  await page.getByRole('link', { name: '第 10 行永久链接', exact: true }).click();
  await expect(page).toHaveURL(/#L10$/);
  await page.screenshot({ path: `${screenshots}/04-code-browser.png`, fullPage: true });
});
test('branch switch uses one immutable commit and keeps version content', async ({ page }) => {
  await code(page);
  const original = new URL(page.url()).searchParams.get('ref');
  await chooseOption(page, '选择分支', 'develop');
  await expect(page.getByLabel('README.md 文件内容')).toContainText('开发分支');
  const next = new URL(page.url()).searchParams.get('ref');
  expect(next).toMatch(/^[a-f0-9]{40}$/); expect(next).not.toBe(original);
  await page.reload();
  await expect(page.getByRole('combobox', { name: '选择分支' })).toHaveText(/develop/);
  await expect(page.getByLabel('README.md 文件内容')).toContainText('开发分支');
});
test('Unicode and space filenames, binary download state', async ({ page }) => {
  await code(page);
  await page.getByRole('button', { name: 'docs', exact: true }).click();
  await page.getByRole('button', { name: '贡献指南.md', exact: true }).click();
  await expect(page.getByLabel('贡献指南.md 文件内容')).toContainText('尊重每一位贡献者');
  await page.getByRole('button', { name: 'design notes.md', exact: true }).click();
  await expect(page.getByLabel('design notes.md 文件内容')).toContainText('可追溯');
  await page.getByRole('button', { name: 'sample.bin', exact: true }).click();
  await expect(page.getByRole('heading', { name: '这个文件适合下载查看' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: '下载文件', exact: true }).last().click();
  expect((await download).suggestedFilename()).toBe('sample.bin');
});
test('logout changes identity and clears cached private data', async ({ page }) => {
  await login(page); await page.goto('/repo/3');
  await expect(page.locator('.repository-heading').getByRole('heading', { name: 'my-research-notes', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await page.goto('/repo/3');
  await expect(page.getByRole('alert')).toContainText('没有访问权限');
  await expect(page.locator('.code-content')).toHaveCount(0);
});
test('network errors provide recovery and do not display pretend data', async ({ page }) => {
  await login(page);
  const expected = (await (await page.request.get('/api/portal/v1/repos?scope=mine&page=1&limit=12')).json()).items.length;
  await page.route('**/api/portal/v1/workspace/repos?**', route => route.abort());
  await page.goto('/projects');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('.repo-card')).toHaveCount(0);
  await page.unroute('**/api/portal/v1/workspace/repos?**');
  await page.getByRole('button', { name: '重新尝试', exact: true }).click();
  await expect(page.locator('.repo-card')).toHaveCount(expected);
});
test('mobile pages readable, navigation drawer and code area fit viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('代码工作台');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.screenshot({ path: `${screenshots}/05-mobile-home.png`, fullPage: true });
  await page.getByRole('button', { name: '打开导航' }).click();
  await page.getByRole('link', { name: '我的项目', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('我的项目');
  await page.goto('/repo/1');
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
  await expect(page.locator('.file-tree')).toHaveCount(0);
  expect(await page.getByLabel('README.md 文件内容').evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThan(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.screenshot({ path: `${screenshots}/06-mobile-code.png`, fullPage: true });
});

test('file search, line jump, wrapping and copy preserve the fixed version', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await code(page);
  await page.getByRole('button', { name: 'src', exact: true }).click();
  await page.getByRole('button', { name: 'main.py', exact: true }).click();
  const originalRef = new URL(page.url()).searchParams.get('ref');
  const search = page.getByRole('searchbox', { name: '查找文件内容' });
  await search.fill('temperature');
  await expect(page.locator('.reader-match-count')).toContainText('匹配行');
  await expect(page.locator('.line-content mark').first()).toBeVisible();
  const firstMatch = await page.locator('.search-current-line').getAttribute('id');
  await page.getByRole('button', { name: '下一个匹配行' }).click();
  await expect(page.locator('.search-current-line')).not.toHaveAttribute('id', firstMatch!);
  await page.getByRole('button', { name: '上一个匹配行' }).click();
  await expect(page.locator('.search-current-line')).toHaveAttribute('id', firstMatch!);
  await search.fill('not-present-anywhere');
  await expect(page.locator('.reader-match-count')).toHaveText('没有匹配内容');
  await expect(page.getByRole('button', { name: '下一个匹配行' })).toBeDisabled();
  await page.getByRole('button', { name: '清空文件查找' }).click();
  await page.getByRole('textbox', { name: '跳转行号' }).fill('999999');
  await page.getByRole('button', { name: '跳转', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('请输入 1 到');
  await page.getByRole('textbox', { name: '跳转行号' }).fill('10');
  await page.getByRole('button', { name: '跳转', exact: true }).click();
  await expect(page).toHaveURL(/#L10$/);
  expect(new URL(page.url()).searchParams.get('ref')).toBe(originalRef);
  await page.getByRole('button', { name: '自动换行' }).click();
  await expect(page.getByRole('button', { name: '自动换行' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '复制文件内容' }).click();
  await expect(page.getByRole('status').filter({ hasText: '文件内容已复制' })).toBeVisible();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  const params = new URL(page.url()).searchParams;
  const response = await page.request.get(`/api/portal/v1/repos/1/file?${new URLSearchParams({ commit: params.get('ref')!, path: params.get('path')! })}`);
  // Windows clipboard uses CRLF. Compare text after normalizing platform line endings.
  expect(clipboard.replace(/\r\n/g, '\n')).toBe((await response.json()).content.replace(/\r\n/g, '\n'));
  await page.getByRole('button', { name: '固定版本链接', exact: true }).click();
  const fixedLink = new URL(page.url());
  fixedLink.searchParams.delete('branch');
  fixedLink.searchParams.delete('kind');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(fixedLink.href);
  await page.getByLabel('main.py 文件内容').focus();
  await page.keyboard.press('Control+f');
  await expect(search).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${screenshots}/09-reader-tools.png`, fullPage: true });
});

test('375px reading tools stay within the viewport and wrap long lines', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await code(page);
  await page.getByRole('button', { name: '自动换行' }).click();
  const content = page.getByLabel('README.md 文件内容');
  expect(await content.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBeTruthy();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.getByRole('searchbox', { name: '查找文件内容' }).fill('珞珈');
  await expect(page.locator('.reader-match-count')).toContainText('匹配行');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${screenshots}/10-reader-mobile-375.png`, fullPage: true });
});
