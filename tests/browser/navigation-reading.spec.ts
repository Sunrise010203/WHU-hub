import { test, expect } from '@playwright/test';
import { appearance } from './ui-helpers';
test.beforeEach(async ({ page }) => { await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click(); await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible(); });
test('one personal-project destination and separate campus catalogue, search and language metadata', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: '主要导航' });
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  for (const name of ['首页', '我的项目', '审核队列', '通知收件箱', '更多']) await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(1);
  for (const name of ['课程作业', '揭榜挂帅', '静态网站', '校内分享', 'Star 排行']) await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: '工作台' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '校内分享', exact: true })).toHaveCount(0);
  await expect(page.locator('.repository-card .language').first()).toBeVisible();
  await nav.getByRole('link', { name: '我的项目', exact: true }).click();
  await page.getByRole('searchbox', { name: '搜索项目名称' }).fill('remote-sensing'); await expect(page.locator('.repository-card')).toHaveCount(1);
  await nav.getByRole('link', { name: '更多', exact: true }).click();
  await page.getByRole('main').getByRole('link', { name: /校内分享/ }).click(); await expect(page.getByRole('heading', { name: '校内分享', exact: true })).toBeVisible(); await expect(page.locator('.project-tabs')).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 844 }); await page.getByRole('button', { name: '打开导航', exact: true }).click();
  await nav.getByRole('link', { name: '更多', exact: true }).click(); await expect(page.getByRole('button', { name: '打开导航', exact: true })).toHaveAttribute('aria-expanded', 'false');
  expect(await page.locator('.workspace-options').evaluate(e => e.getBoundingClientRect().width)).toBeLessThan(50);
});
test('Markdown defaults to rich reading, raw mode and pinned line links remain usable', async ({ page }) => {
  await page.goto('/repo/1'); const file = page.getByLabel('README.md 文件内容', { exact: true }); await expect(file.getByRole('heading', { level: 1 })).toBeVisible(); await expect(page.locator('.reader-tools')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '源码', exact: true })).toHaveCount(0);
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.getByRole('button', { name: '源码', exact: true }).click(); await expect(page.getByRole('searchbox', { name: '查找文件内容' })).toBeVisible(); await expect(file).toContainText('# luojia-campus-guide');
  await page.getByRole('link', { name: '第 3 行永久链接', exact: true }).click(); await expect(page).toHaveURL(/#L3$/); await page.reload(); await expect(page.getByRole('button', { name: '源码', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '预览', exact: true }).click(); await expect(page.locator('.document-markdown')).toBeVisible(); await expect(page).not.toHaveURL(/#L3$/);
});
test('banner offset, narrow sidebar text and shared settings stay usable in both themes', async ({ page }) => {
  await page.evaluate(() => { const banner = document.createElement('div'); banner.className = 'trial-bar'; banner.textContent = '本机测试横幅'; banner.style.cssText = 'position:fixed;inset:0 0 auto;height:38px;z-index:46;background:#e9f1ee'; document.body.prepend(banner); document.body.style.paddingTop = '38px'; document.body.style.minHeight = '1800px'; });
  await page.evaluate(() => scrollTo(0, 500)); const top = (await page.locator('.topbar').boundingBox())!; expect(top.y).toBeGreaterThanOrEqual(38);
  await page.evaluate(() => scrollTo(0, 0)); const handle = page.getByRole('separator', { name: '调整左侧导航宽度', exact: true }); await handle.focus(); await page.keyboard.press('Home');
  const caption = await page.locator('.sidebar-campus').evaluate(e => ({ height: e.getBoundingClientRect().height, scroll: e.scrollWidth, width: e.clientWidth })); expect(caption.height).toBeLessThan(20); expect(caption.scroll).toBeLessThanOrEqual(caption.width);
  await appearance(page, 'dark'); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark'); await page.getByRole('radio', { name: '代码协作', exact: true }).click(); await expect(page.getByRole('navigation', { name: '支持导航' }).getByRole('link', { name: '设计语言' })).toHaveCount(0);
});
test('sample download explains unavailable capability instead of pretending to download', async ({ page }) => {
  await page.goto('/repo/1'); await page.locator('.repository-download summary').click(); await expect(page.getByText('样例项目没有真实 Git 地址或整库压缩包。', { exact: true })).toBeVisible(); await expect(page.getByRole('link', { name: '下载项目 ZIP' })).toHaveCount(0); await page.keyboard.press('Escape'); await expect(page.locator('.repository-download')).not.toHaveAttribute('open', '');
});
test('Markdown isolates unsafe markup and external images while preserving pinned local links', async ({ page }) => {
  const content = '# 文档边界\n\n[内部文档](docs/guide.md)\n\n[危险链接](javascript:alert(1))\n\n![远端图](https://example.invalid/tracker.png)\n\n<img src=x onerror="window.__unsafeMarkdown=true">\n\n<script>window.__unsafeMarkdown=true</script>\n\n```python\nprint(123)\n```';
  let externalRequests = 0;
  page.on('request', request => { if (request.url().includes('example.invalid')) externalRequests++; });
  await page.route('**/api/portal/v1/repos/1/file?*', async route => { const response = await route.fetch(); const body = await response.json(); await route.fulfill({ json: { ...body, content, size: Buffer.byteLength(content), binary: false, truncated: false } }); });
  await page.goto('/repo/1'); await expect(page.getByRole('heading', { name: '文档边界', exact: true })).toBeVisible();
  await expect(page.locator('.document-markdown pre code span').first()).toBeVisible();
  await expect(page.getByRole('link', { name: '内部文档', exact: true })).toHaveAttribute('href', /^\/repo\/1\?ref=[a-f0-9]{40}&path=docs%2Fguide\.md$/);
  await expect(page.locator('.document-markdown img, .document-markdown script, .document-markdown [onerror]')).toHaveCount(0);
  await expect(page.getByText('外部图片未自动加载：远端图', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__unsafeMarkdown)).toBeUndefined(); expect(externalRequests).toBe(0);
  await expect(page.locator('.document-markdown a[href^="javascript:"]')).toHaveCount(0);
});
