import { resetLayout } from './ui-helpers';
import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('我的项目');
});

async function dragSeparator(page: Page, label: string, delta: number) {
  const handle = page.getByRole('separator', { name: label });
  const bounds = await handle.boundingBox();
  if (!bounds) throw new Error(`Missing resize handle: ${label}`);
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + Math.min(100, bounds.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + delta, y, { steps: 12 });
  await page.mouse.up();
}

test('sidebar width supports dragging, keyboard, persistence and reset', async ({ page }) => {
  const handle = page.getByRole('separator', { name: '调整左侧导航宽度' });
  await dragSeparator(page, '调整左侧导航宽度', 104);
  await expect(handle).toHaveAttribute('aria-valuenow', '344');
  await page.reload();
  await expect(handle).toHaveAttribute('aria-valuenow', '344');
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', '360');
  await handle.dblclick();
  await expect(handle).toHaveAttribute('aria-valuenow', '240');
  await dragSeparator(page, '调整左侧导航宽度', 76);
  await resetLayout(page);
  await expect(handle).toHaveAttribute('aria-valuenow', '240');
  expect(await page.evaluate(() => localStorage.getItem('luojia:sidebar-width'))).toBeNull();
});

test('code directory width persists and keeps reading space during window resize', async ({ page }) => {
  await page.goto('/repo/1');
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
  const handle = page.getByRole('separator', { name: '调整代码目录宽度' });
  await dragSeparator(page, '调整代码目录宽度', 180);
  await expect(handle).toHaveAttribute('aria-valuenow', '420');
  await page.reload();
  await expect(handle).toHaveAttribute('aria-valuenow', '420');
  await page.setViewportSize({ width: 1000, height: 1000 });
  await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBeLessThan(420);
  expect(await page.locator('.code-main').evaluate(element => element.clientWidth)).toBeGreaterThanOrEqual(360);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(handle).toHaveAttribute('aria-valuenow', '420');
  await resetLayout(page);
  await expect(handle).toHaveAttribute('aria-valuenow', '240');
  expect(await page.evaluate(() => localStorage.getItem('luojia:tree-width'))).toBeNull();
});

test('step glass highlight moves through intermediate animation frames', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: '显示协作指引', exact: true }).click();
  await expect(page.locator('.selection-track .sliding-selection')).toHaveAttribute('data-ready', 'true');
  const movement = await page.evaluate(async () => {
    const track = document.querySelector<HTMLElement>('.selection-track')!;
    const marker = track.querySelector<HTMLElement>('.sliding-selection')!;
    const button = track.querySelectorAll<HTMLButtonElement>('button')[3];
    const start = new DOMMatrixReadOnly(getComputedStyle(marker).transform).m41;
    const destination = button.getBoundingClientRect().left - track.getBoundingClientRect().left;
    button.click();
    const samples: number[] = [];
    for (let frame = 0; frame < 12; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      samples.push(new DOMMatrixReadOnly(getComputedStyle(marker).transform).m41);
    }
    return { start, destination, samples };
  });
  expect(movement.samples.some(x => x > movement.start + 2 && x < movement.destination - 2)).toBeTruthy();
  await expect(page.getByRole('heading', { name: '一起讨论，再合并修改' })).toBeVisible();
});

test('sidebar glass highlight slides between primary and support navigation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('.sidebar-navigation .sliding-selection')).toHaveAttribute('data-ready', 'true');
  const movement = await page.evaluate(async () => {
    const navigation = document.querySelector<HTMLElement>('.sidebar-navigation')!;
    const marker = navigation.querySelector<HTMLElement>('.sliding-selection')!;
    const destination = navigation.querySelector<HTMLAnchorElement>('a[href="/help"]')!;
    const start = new DOMMatrixReadOnly(getComputedStyle(marker).transform).m42;
    destination.click();
    const samples: number[] = [];
    // Lazy route loading and headless frame pacing vary. Observe the whole
    // transition window instead of assuming twelve frames cover it.
    const started = performance.now();
    while (performance.now() - started < 650) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      samples.push(new DOMMatrixReadOnly(getComputedStyle(marker).transform).m42);
    }
    return { start, samples };
  });
  expect(movement.samples.some(y => y > movement.start + 2)).toBeTruthy();
  expect(new Set(movement.samples.map(y => Math.round(y))).size).toBeGreaterThan(2);
  await expect(page.getByRole('navigation', { name: '支持导航' }).getByRole('link', { name: '使用指南', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('workspace fills wide screens without centered side gaps', async ({ page }) => {
  for (const width of [2560, 3840]) {
    await page.setViewportSize({ width, height: 1440 });
    const geometry = await page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('.page-content')!.getBoundingClientRect();
      const sidebar = document.querySelector<HTMLElement>('.sidebar')!.getBoundingClientRect();
      return { left: content.left, right: content.right, width: content.width, sidebar: sidebar.width, documentWidth: document.documentElement.scrollWidth };
    });
    expect(geometry.left).toBeCloseTo(geometry.sidebar, 0);
    expect(geometry.right).toBeCloseTo(width, 0);
    expect(geometry.width).toBeGreaterThan(width - 600);
    expect(geometry.documentWidth).toBeLessThanOrEqual(width);
  }
});

test('mobile step highlight follows the wrapped layout and desktop handles are hidden', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('separator', { name: '调整左侧导航宽度' })).toBeHidden();
  await page.getByRole('button', { name: '显示协作指引', exact: true }).click();
  await page.getByRole('region', { name: '协作指引' }).getByRole('button', { name: /审核修改/ }).click();
  for (const width of [375, 390]) {
    await page.setViewportSize({ width, height: 812 });
    await expect.poll(async () => page.locator('.selection-track').evaluate(track => {
      const selected = track.querySelector('button[aria-pressed="true"]')!.getBoundingClientRect();
      const marker = track.querySelector('.sliding-selection')!.getBoundingClientRect();
      return Math.abs(selected.left - marker.left) + Math.abs(selected.top - marker.top);
    })).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('reduced motion applies selection changes without a long transition', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: '显示协作指引', exact: true }).click();
  const guide = page.getByRole('region', { name: '协作指引' });
  await guide.getByRole('button', { name: /上传代码/ }).click();
  await expect(guide.getByRole('heading', { name: '把第一份代码放进去' })).toBeVisible();
  const durations = await guide.locator('.sliding-selection').evaluate(element => getComputedStyle(element).transitionDuration.split(',').map(value => parseFloat(value)));
  expect(durations.every(duration => duration < .001)).toBeTruthy();
});

test('rapid pane resizing keeps selection backgrounds aligned without stealing focus', async ({ page }) => {
  await page.getByRole('button', { name: '显示协作指引', exact: true }).click();
  const reset = page.locator('.workspace-options summary');
  await reset.focus();
  const handle = page.getByRole('separator', { name: '调整左侧导航宽度' });
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, 150);
  await page.mouse.down();
  for (const delta of [280, -60, 180, -45, 0]) {
    await page.mouse.move(x + delta, 150);
    const geometry = await page.evaluate(async () => {
      // Allow ResizeObserver and React to commit, without waiting for animation.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return ['.sidebar-navigation', '.selection-track'].map(selector => {
        const track = document.querySelector(selector)!;
        const target = track.querySelector('a[aria-current="page"], button[aria-pressed="true"]')!.getBoundingClientRect();
        const marker = track.querySelector('.sliding-selection')!;
        const rect = marker.getBoundingClientRect();
        return { error: Math.abs(rect.width - target.width) + Math.abs(rect.left - target.left), duration: getComputedStyle(marker).transitionDuration, clipping: getComputedStyle(track).overflowX };
      });
    });
    for (const result of geometry) {
      expect(result.error).toBeLessThan(2);
      expect(result.duration.split(',').every(value => parseFloat(value) === 0)).toBeTruthy();
      expect(['clip', 'hidden']).toContain(result.clipping);
    }
    await expect(reset).toBeFocused();
  }
  await page.mouse.up();
  await expect(page.locator('body')).not.toHaveClass(/workspace-resizing/);
  await handle.focus();
  const focus = await handle.evaluate(element => ({ outline: getComputedStyle(element).outlineStyle, shadow: getComputedStyle(element).boxShadow, line: getComputedStyle(element, '::after').backgroundColor }));
  expect(focus.outline).toBe('none');
  expect(focus.shadow).toBe('none');
  expect(focus.line).not.toBe('rgba(0, 0, 0, 0)');
});

test('phone directory stacks above the full-width code reader', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto('/repo/1');
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
  await page.getByRole('button', { name: '展开文件目录', exact: true }).click();
  const geometry = await page.locator('.code-workspace').evaluate(workspace => {
    const tree = workspace.querySelector('.file-tree')!.getBoundingClientRect();
    const reader = workspace.querySelector('.code-main')!.getBoundingClientRect();
    return { treeBottom: tree.bottom, readerTop: reader.top, width: reader.width, workspaceWidth: workspace.clientWidth };
  });
  expect(geometry.readerTop).toBeGreaterThanOrEqual(geometry.treeBottom);
  expect(geometry.width).toBeCloseTo(geometry.workspaceWidth, 0);
  expect(geometry.width).toBeGreaterThan(320);
});
