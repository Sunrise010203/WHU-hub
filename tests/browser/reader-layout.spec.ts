import { test, expect, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.goto('/repo/1?path=site%2Findex.html');
  await expect(page.getByLabel('index.html 文件内容', { exact: true })).toBeVisible();
});

async function ensureDirectory(page: Page) {
  const expand = page.getByRole('button', { name: '展开文件目录', exact: true });
  if (await expand.isVisible()) await expand.click();
}

async function stackedGeometry(page: Page) {
  return page.locator('.code-workspace').evaluate(workspace => {
    const tree = workspace.querySelector('.file-tree')!, reader = workspace.querySelector('.code-main')!;
    const t = tree.getBoundingClientRect(), r = reader.getBoundingClientRect(), style = getComputedStyle(reader);
    return { treeBottom: t.bottom, readerTop: r.top, readerWidth: r.width, availableWidth: workspace.clientWidth, treePosition: getComputedStyle(tree).position, opacity: style.opacity, pointer: style.pointerEvents };
  });
}

test('641–960px directory never covers or disables the code reader', async ({ page }, info) => {
  for (const width of [960, 900, 768, 741, 740, 641]) {
    await page.setViewportSize({ width, height: 1000 }); await ensureDirectory(page);
    const geometry = await stackedGeometry(page);
    expect(geometry.treePosition).toBe('relative');
    expect(geometry.readerTop).toBeGreaterThanOrEqual(geometry.treeBottom);
    expect(geometry.readerWidth).toBeCloseTo(geometry.availableWidth, 0);
    expect(geometry.opacity).toBe('1'); expect(geometry.pointer).toBe('auto');
    await expect(page.getByRole('separator', { name: '调整代码目录宽度' })).toBeHidden();
    const search = page.getByRole('searchbox', { name: '查找文件内容' });
    await search.fill('meta'); await expect(search).toBeFocused(); await search.clear();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if ([900, 768].includes(width)) await page.screenshot({ path: info.outputPath(`reader-${width}.png`), fullPage: true, animations: 'disabled' });
  }
});

test('tablet reader works with expanded and collapsed global navigation, both modes and themes', async ({ page }, info) => {
  await page.setViewportSize({ width: 900, height: 1000 }); await ensureDirectory(page);
  for (const theme of ['light', 'dark']) {
    await appearance(page, theme);
    for (const mode of ['文档协作', '代码协作']) {
      await page.getByRole('radio', { name: mode, exact: true }).click();
      await page.getByRole('button', { name: '收起全局导航', exact: true }).click();
      if (mode === '文档协作') {
        await expect(page.getByLabel('index.html 文件内容', { exact: true })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      } else {
        expect((await stackedGeometry(page)).opacity).toBe('1');
        await page.getByRole('button', { name: '自动换行', exact: true }).click();
        await expect(page.getByRole('button', { name: '自动换行', exact: true })).toHaveAttribute('aria-pressed', 'true');
      }
      await page.screenshot({ path: info.outputPath(`reader-900-${theme}-${mode}.png`), fullPage: true, animations: 'disabled' });
      if (mode === '代码协作') await page.getByRole('button', { name: '自动换行', exact: true }).click();
      await page.getByRole('button', { name: '展开全局导航', exact: true }).click();
    }
  }
});

test('crossing 960px restores desktop split view and keeps directory collapse usable', async ({ page }) => {
  for (const width of [1024, 960, 961, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 }); await ensureDirectory(page);
    if (width > 960) {
      await expect(page.getByRole('separator', { name: '调整代码目录宽度' })).toBeVisible();
      const bounds = await page.locator('.code-workspace').evaluate(el => {
        const tree = el.querySelector('.file-tree')!.getBoundingClientRect(), reader = el.querySelector('.code-main')!.getBoundingClientRect();
        return { treeRight: tree.right, readerLeft: reader.left, treeTop: tree.top, readerTop: reader.top };
      });
      expect(bounds.readerLeft).toBeGreaterThanOrEqual(bounds.treeRight);
      expect(bounds.readerTop).toBeCloseTo(bounds.treeTop, 0);
    } else expect((await stackedGeometry(page)).treePosition).toBe('relative');
    await page.getByRole('button', { name: '折叠文件目录', exact: true }).click();
    await expect(page.locator('.file-tree')).toHaveCount(0);
    await page.getByRole('searchbox', { name: '查找文件内容' }).fill('viewport');
    await page.getByRole('searchbox', { name: '查找文件内容' }).clear();
    await page.getByRole('button', { name: '展开文件目录', exact: true }).click();
  }
});

test('phone reader remains stacked and long source scrolls inside its own area', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 }); await ensureDirectory(page);
  const geometry = await stackedGeometry(page);
  expect(geometry.readerTop).toBeGreaterThanOrEqual(geometry.treeBottom);
  expect(geometry.opacity).toBe('1');
  const source = page.getByLabel('index.html 文件内容', { exact: true });
  const scroll = await source.evaluate(el => { el.scrollLeft = el.scrollWidth; return { left: el.scrollLeft, width: el.clientWidth, content: el.scrollWidth }; });
  expect(scroll.content).toBeGreaterThan(scroll.width); expect(scroll.left).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
