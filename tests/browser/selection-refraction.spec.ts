import { test, expect, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { appearance, refractionEnvironment } from './ui-helpers';
import { selectionRefractionAllowed } from '../../src/refraction-policy';

// The shared Desktop Chrome preset overrides the UA even on channel=msedge.
// These opt-in tests must exercise the real, verified Edge identity.
test.use({ userAgent: undefined });

const markers = '.sliding-selection.workspace-glass';
async function svgReady(page: Page) {
  await expect(page.locator(`${markers}[data-lg-renderer="svg"][data-svg-paused="false"]`)).toHaveCount(2);
}
test.beforeEach(async ({ page, browser }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.locator('.home-grid .repository-card').first()).toBeVisible();
  const environment = await refractionEnvironment(page);
  await info.attach('actual-engine.json', { body: JSON.stringify({ browserVersion: browser.version(), ...environment }), contentType: 'application/json' });
  test.skip(!selectionRefractionAllowed(environment), 'SVG pixel coverage requires the verified local Edge 157 engine; fallback has separate always-run tests.');
  await svgReady(page);
});

test('only two decorative selections use SVG and real edge pixels change', async ({ page }, info) => {
  await expect(page.locator('.lg__defs')).toHaveCount(2);
  for (const theme of ['light', 'dark']) {
    await appearance(page, theme);
    await page.screenshot({ path: info.outputPath(`workspace-svg-${theme}.png`), animations: 'disabled' });
  }
  // Test-only stripes reveal actual displacement independently of the green tint.
  await page.addStyleTag({ content: '.sidebar-navigation,.display-mode-switch{background:repeating-linear-gradient(90deg,#164859 0 3px,#f2e1c3 3px 6px)!important}.sliding-selection.workspace-glass>.lg__surface{background:transparent!important}.sliding-selection.workspace-glass::after{display:none}' });
  const changed: Record<string, number> = {};
  for (const area of ['.sidebar-navigation', '.display-mode-switch']) {
    const marker = page.locator(`${area} ${markers}`);
    await marker.locator('feDisplacementMap').evaluate(el => el.setAttribute('scale', '0'));
    const flat = await marker.screenshot({ path: info.outputPath(`${area.slice(1)}-flat.png`), animations: 'disabled' });
    await marker.locator('feDisplacementMap').evaluate(el => el.setAttribute('scale', '5'));
    const bent = await marker.screenshot({ path: info.outputPath(`${area.slice(1)}-refracted.png`), animations: 'disabled' });
    changed[area] = await page.evaluate(async ({ a, b }) => {
      const load = (value: string) => new Promise<HTMLImageElement>((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = `data:image/png;base64,${value}`; });
      const images = await Promise.all([load(a), load(b)]), canvas = document.createElement('canvas');
      canvas.width = images[0].width; canvas.height = images[0].height;
      const context = canvas.getContext('2d')!;
      const pixels = images.map(image => { context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0); return context.getImageData(0, 0, canvas.width, canvas.height).data; });
      let count = 0; for (let i = 0; i < pixels[0].length; i += 4) if (Math.abs(pixels[0][i] - pixels[1][i]) + Math.abs(pixels[0][i + 1] - pixels[1][i + 1]) + Math.abs(pixels[0][i + 2] - pixels[1][i + 2]) > 20) count++;
      return count;
    }, { a: flat.toString('base64'), b: bent.toString('base64') });
    expect(changed[area]).toBeGreaterThan(10);
  }
  await info.attach('pixel-displacement.json', { body: JSON.stringify(changed), contentType: 'application/json' });
  await writeFile(info.outputPath('pixel-displacement.json'), JSON.stringify(changed, null, 2));
  expect(await page.getByRole('radio', { name: '轻量模式', exact: true }).evaluate(el => getComputedStyle(el).filter)).toBe('none');
  await expect(page.locator(`${markers} button,${markers} a`)).toHaveCount(0);
});

test('route and query changes refresh the absolute filter URL without duplicate definitions', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  for (const url of ['/projects', '/help?topic=access', '/help?topic=modes', '/projects']) {
    // Use the SPA router rather than a full page reload.
    if (url.startsWith('/help')) await page.getByRole('navigation', { name: '支持导航' }).getByRole('link', { name: '使用指南' }).click();
    else await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '我的项目', exact: true }).click();
    if (url.includes('topic=')) await page.getByRole('navigation', { name: '帮助主题目录' }).getByRole('link', { name: url.includes('access') ? '登录、权限与项目可见性' : '两种模式与界面设置', exact: true }).click();
    await svgReady(page);
    await expect.poll(() => page.locator(`${markers} > .lg__surface`).evaluateAll(elements => elements.every(el => el.style.getPropertyValue('--lg-svg-filter').includes(document.URL.split('#')[0] + '#')))).toBe(true);
    await expect(page.locator('.lg__defs')).toHaveCount(2);
  }
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: '收起全局导航', exact: true }).click();
    await expect(page.locator('.sidebar-navigation .lg__defs')).toHaveCount(0);
    await page.getByRole('button', { name: '展开全局导航', exact: true }).click();
    await svgReady(page);
    await expect(page.locator('.lg__defs')).toHaveCount(2);
  }
  expect(errors).toEqual([]);
});

test('pointer resizing produces no maps until settling and restores both modes', async ({ page }) => {
  await page.evaluate(() => {
    (window as any).svgMapCalls = 0;
    const original = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) { (window as any).svgMapCalls++; return original.apply(this, args as [string?, any?]); };
  });
  const bounds = (await page.getByRole('separator', { name: '调整左侧导航宽度' }).boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  await page.mouse.move(x, 180); await page.mouse.down();
  for (const offset of [80, 140, -30, 180]) {
    await page.mouse.move(x + offset, 180);
    expect(await page.locator(`${markers} > .lg__surface`).evaluateAll(elements => elements.every(el => getComputedStyle(el).visibility === 'hidden'))).toBe(true);
    expect(await page.evaluate(() => (window as any).svgMapCalls)).toBe(0);
  }
  await page.mouse.up(); await svgReady(page);
  expect(await page.evaluate(() => (window as any).svgMapCalls)).toBeLessThanOrEqual(2);
  for (const mode of ['专业 Git', '轻量模式']) {
    await page.getByRole('radio', { name: mode, exact: true }).click(); await svgReady(page);
    await expect(page.getByRole('radio', { name: mode, exact: true })).toHaveAttribute('aria-checked', 'true');
  }
});

test('restricted image policy and unverified browser identity retain working frosted controls', async ({ page, browser }) => {
  await page.route('**/projects', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "default-src 'self';script-src 'self' 'wasm-unsafe-eval';style-src 'self' 'unsafe-inline';img-src 'self';connect-src 'self'" } });
  });
  await page.goto('/projects');
  await expect(page.locator(`${markers}[data-lg-renderer="frosted"]`)).toHaveCount(2);
  await page.waitForTimeout(500);
  expect(await page.locator(`${markers} > .lg__surface`).evaluateAll(elements => elements.every(el => getComputedStyle(el).visibility === 'hidden'))).toBe(true);
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
  await expect(page.getByRole('radio', { name: '专业 Git', exact: true })).toHaveAttribute('aria-checked', 'true');
  const context = await browser.newContext({ userAgent: 'Unverified-Review-Browser/1.0', baseURL: new URL(page.url()).origin });
  const other = await context.newPage();
  try {
    await other.goto('/'); await other.getByRole('button', { name: '进入示例工作台', exact: true }).click();
    await expect(other.locator(`${markers}[data-ready="true"]`)).toHaveCount(2);
    await expect(other.locator('.lg__defs')).toHaveCount(0);
    await other.getByRole('radio', { name: '专业 Git', exact: true }).click();
    await expect(other.getByRole('radio', { name: '专业 Git', exact: true })).toHaveAttribute('aria-checked', 'true');
  } finally { await context.close(); }
});

test('reduced transparency stops SVG and mobile controls stay reachable', async ({ page }, info) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  await expect(page.locator(`${markers}[data-lg-renderer="svg"]`)).toHaveCount(0);
  expect(await page.locator(`${markers} > .lg__surface`).evaluateAll(elements => elements.every(el => getComputedStyle(el).visibility === 'hidden'))).toBe(true);
  await cdp.send('Emulation.setEmulatedMedia', { features: [] }); await svgReady(page);
  await page.setViewportSize({ width: 375, height: 900 });
  await page.getByRole('button', { name: '打开导航', exact: true }).click();
  await page.getByRole('navigation', { name: '支持导航' }).getByRole('link', { name: '使用指南' }).click();
  await expect(page.getByRole('button', { name: '选择帮助主题', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('svg-mobile-375.png'), animations: 'disabled' });
  await cdp.detach();
});
