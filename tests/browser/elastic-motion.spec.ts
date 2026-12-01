import { test, expect } from '@playwright/test';
import { appearance } from './ui-helpers';
import { SELECTION_MOTION_EVENT } from '../../src/interface-motion';

async function login(page: import('@playwright/test').Page) {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
}

test('button press compresses and release rebounds without moving the mode control layout', async ({ page }, info) => {
  await login(page);
  const trigger = page.locator('.workspace-options summary');
  const before = (await page.getByRole('radiogroup', { name: '界面模式' }).boundingBox())!;
  await trigger.hover(); await page.mouse.down(); await page.waitForTimeout(100);
  const pressed = await trigger.evaluate(el => parseFloat(getComputedStyle(el).scale));
  expect(pressed).toBeLessThan(.985); expect(pressed).toBeGreaterThan(.94);
  await trigger.evaluate(el => {
    (window as any).buttonRelease = new Promise<number[]>(resolve => {
      el.addEventListener('pointerup', () => {
        const values: number[] = [], start = performance.now();
        const sample = () => {
          values.push(parseFloat(getComputedStyle(el).scale));
          if (performance.now() - start < 420) requestAnimationFrame(sample); else resolve(values);
        };
        requestAnimationFrame(sample);
      }, { once: true });
    });
  });
  await page.mouse.up();
  const samples: number[] = await page.evaluate(() => (window as any).buttonRelease);
  expect(Math.max(...samples)).toBeGreaterThan(1.001);
  expect(samples.at(-1)).toBeCloseTo(1, 2);
  await expect(page.locator('.settings-panel')).toHaveAttribute('data-state', 'open');
  expect((await page.getByRole('radiogroup', { name: '界面模式' }).boundingBox())!.x).toBe(before.x);
  await info.attach('button-motion.json', { body: JSON.stringify({ pressed, samples }), contentType: 'application/json' });
});

test('only selection backgrounds stretch and settle after horizontal and vertical navigation', async ({ page }, info) => {
  await login(page);
  await expect(page.locator('.display-mode-switch .sliding-selection')).toHaveAttribute('data-ready', 'true');
  const horizontal = await page.evaluate(async eventName => {
    const marker = document.querySelector<HTMLElement>('.display-mode-switch .sliding-selection')!;
    // Observe the animation attached to the marker without changing its playback.
    const started = new Promise<Animation>((resolve, reject) => {
      const capture = (event: Event) => {
        if ((event as CustomEvent).detail !== marker || marker.dataset.elasticMoving !== 'true') return;
        window.removeEventListener(eventName, capture);
        queueMicrotask(() => {
          const animation = marker.getAnimations().find(a => (a.effect as KeyframeEffect).getKeyframes().some(frame => 'scale' in frame));
          if (animation) resolve(animation); else reject(new Error('Selection stretch animation was not started'));
        });
      };
      window.addEventListener(eventName, capture);
    });
    document.querySelector<HTMLButtonElement>('[data-mode="professional"]')!.click();
    const animation = await started;
    const samples = (animation.effect as KeyframeEffect).getKeyframes()
      .filter(frame => typeof frame.scale === 'string')
      .map(frame => (frame.scale as string).split(' ').map(Number));
    return { samples, controls: [...document.querySelectorAll('.display-mode-switch button')].map(el => getComputedStyle(el).scale) };
  }, SELECTION_MOTION_EVENT);
  expect(horizontal.samples.some(s => s[0] > 1.02 && s[1] < .98)).toBe(true);
  await expect.poll(() => page.locator('.display-mode-switch .sliding-selection').getAttribute('data-elastic-moving')).toBeNull();
  expect(horizontal.controls).toEqual(['1', '1']);
  await page.getByRole('navigation', { name: '支持导航' }).getByRole('link', { name: '使用指南', exact: true }).click();
  await expect(page.locator('.sidebar-navigation .sliding-selection')).toHaveAttribute('data-elastic-axis', 'vertical');
  await expect(page.getByRole('heading', { name: '帮助中心', exact: true })).toBeVisible();
  await expect(page.locator('.sidebar-navigation .sliding-selection')).not.toHaveAttribute('data-elastic-moving', 'true');
  await info.attach('selection-motion.json', { body: JSON.stringify(horizontal), contentType: 'application/json' });
});

test('rapid selections cancel old rebounds and pointer resizing follows the handle without maps', async ({ page }) => {
  await login(page);
  const active = await page.evaluate(async () => {
    for (let i = 0; i < 8; i++) {
      document.querySelector<HTMLButtonElement>(`[data-mode="${i % 2 ? 'light' : 'professional'}"]`)!.click();
      await new Promise<void>(r => requestAnimationFrame(() => r()));
    }
    return document.querySelector('.display-mode-switch .sliding-selection')!.getAnimations().filter(a => (a.effect as KeyframeEffect).getKeyframes().some(frame => 'scale' in frame)).length;
  });
  expect(active).toBeLessThanOrEqual(1);
  await page.evaluate(() => {
    (window as any).elasticMaps = 0;
    const original = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) { (window as any).elasticMaps++; return original.apply(this, args as [string?, any?]); };
  });
  const handle = page.getByRole('separator', { name: '调整左侧导航宽度', exact: true });
  const bounds = (await handle.boundingBox())!, x = bounds.x + bounds.width / 2;
  await page.mouse.move(x, 180); await page.mouse.down();
  for (const offset of [60, 130, 20, 100]) {
    await page.mouse.move(x + offset, 180);
    // ResizeObserver measures the new layout during the rendering cycle.
    // Sample the painted frame, rather than racing the pointer event's commit.
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const geometry = await page.evaluate(() => {
      const marker = document.querySelector<HTMLElement>('.sidebar-navigation .sliding-selection')!;
      const selected = document.querySelector('.sidebar-navigation a[aria-current="page"]')!.getBoundingClientRect(), box = marker.getBoundingClientRect();
      return { error: Math.max(Math.abs(box.left - selected.left), Math.abs(box.width - selected.width)), scale: getComputedStyle(marker).scale, duration: getComputedStyle(marker).transitionDuration, moving: document.querySelectorAll('[data-elastic-moving="true"]').length, maps: (window as any).elasticMaps };
    });
    expect(geometry.error).toBeLessThan(2); expect(geometry.scale).toBe('1');
    expect(geometry.duration.split(',').every(v => parseFloat(v) === 0)).toBe(true);
    expect(geometry.moving).toBe(0); expect(geometry.maps).toBe(0);
  }
  await page.mouse.up();
  await expect(page.getByRole('radio', { name: '文档协作', exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('small popovers retain a silent exit, reopen safely and keep keyboard dismissal', async ({ page }) => {
  await login(page); const trigger = page.locator('.workspace-options summary'), panel = page.locator('.settings-panel');
  await trigger.click(); await expect(panel).toHaveAttribute('data-state', 'open');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveAttribute('aria-hidden', 'true');
  expect(await panel.evaluate(el => (el as HTMLElement).inert)).toBe(true);
  await trigger.dispatchEvent('click');
  await expect(panel).toHaveAttribute('data-state', 'open'); await page.waitForTimeout(240);
  await expect(panel).toBeVisible(); await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('heading', { level: 1 }).click(); await expect(page.locator('.workspace-options')).not.toHaveAttribute('open', '');
  await page.getByLabel('文档协作说明', { exact: true }).click();
  await expect(page.locator('.git-terms-content')).toHaveAttribute('data-state', 'open');
  await page.keyboard.press('Escape'); await expect(page.getByLabel('文档协作说明', { exact: true })).toBeFocused();
  await expect(page.locator('.git-terms')).not.toHaveAttribute('open', '');
});

for (const system of [false, true]) test(`${system ? 'system' : 'saved'} reduced motion suppresses bouncing while modes and inputs stay intact`, async ({ page }) => {
  if (system) await page.emulateMedia({ reducedMotion: 'reduce' });
  else await page.addInitScript(() => localStorage.setItem('luojia:reduce-motion', 'on'));
  await login(page); await page.goto('/projects/new');
  await page.getByLabel('项目名称', { exact: true }).fill('keep-name-with-reduced-motion');
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(page.locator('[data-elastic-moving="true"]')).toHaveCount(0);
  await expect(page.getByLabel('项目名称', { exact: true })).toHaveValue('keep-name-with-reduced-motion');
  const trigger = page.locator('.workspace-options summary'); await trigger.hover(); await page.mouse.down();
  expect(await trigger.evaluate(el => getComputedStyle(el).scale)).toBe('1'); await page.mouse.up();
  await expect(page.locator('.settings-panel')).toHaveAttribute('data-state', 'open');
  expect(await page.locator('.settings-panel').evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0s');
  await page.keyboard.press('Escape'); await expect(page.locator('.workspace-options')).not.toHaveAttribute('open', '');
});

test('dark mobile popovers stay on screen and the topic picker keeps focus and choice', async ({ page }, info) => {
  await login(page); await appearance(page, 'dark'); await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('/help'); await page.getByRole('button', { name: '选择帮助主题', exact: true }).click();
  const menu = page.getByRole('menu', { name: '帮助主题选项' });
  await expect(menu).toHaveAttribute('data-state', 'open'); await page.keyboard.press('End');
  await expect(page.getByRole('menuitemradio', { name: '提交问题与体验反馈', exact: true })).toBeFocused();
  await page.screenshot({ path: info.outputPath('elastic-topic-dark-375.png'), animations: 'disabled' });
  await page.keyboard.press('Enter'); await expect(page).toHaveURL(/topic=feedback/);
  await expect(page.getByRole('heading', { name: '提交问题与体验反馈', exact: true })).toBeFocused();
  await page.getByRole('button', { name: '选择帮助主题', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '选择帮助主题', exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
