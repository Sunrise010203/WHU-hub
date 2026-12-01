import { test, expect } from '@playwright/test';
import { appearance } from './ui-helpers';

for (const theme of ['light', 'dark']) test(`${theme} informational small text has readable contrast on its rendered surface`, async ({ page }, info) => {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.goto('/repo/1'); await page.getByLabel('README.md 文件内容').waitFor();
  await appearance(page, theme); await page.getByRole('button', { name: '源码', exact: true }).click();
  await page.waitForTimeout(250);
  const readings = await page.evaluate(() => {
    const rgb = (value: string) => value.match(/[\d.]+/g)!.map(Number);
    const mix = (front: number[], back: number[]) => front.slice(0, 3).map((v, i) => v * (front[3] ?? 1) + back[i] * (1 - (front[3] ?? 1)));
    const luminance = (color: number[]) => color.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    return ['.breadcrumb-site', '.breadcrumb-site strong', '.back-link', '.sidebar .brand small', '.visibility', '.code-content .line-number', '.file-breadcrumb', '.repo-owner'].map(selector => {
      const element = document.querySelector<HTMLElement>(selector)!;
      if (!element) throw Error(`Missing contrast target: ${selector}`);
      const ancestors: HTMLElement[] = []; for (let n: HTMLElement | null = element; n; n = n.parentElement) ancestors.unshift(n);
      let background = [255, 255, 255];
      for (const ancestor of ancestors) { const style = getComputedStyle(ancestor); if (style.backgroundImage !== 'none' || Number(style.opacity) !== 1) throw Error(`Complex background requires visual inspection: ${selector}`); background = mix(rgb(style.backgroundColor), background); }
      const style = getComputedStyle(element), foreground = mix(rgb(style.color), background);
      const a = luminance(foreground), b = luminance(background);
      return { selector, foreground, background, fontSize: style.fontSize, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
    });
  });
  await info.attach('computed-contrast', { body: JSON.stringify(readings, null, 2), contentType: 'application/json' });
  for (const reading of readings) expect(reading.ratio, JSON.stringify(reading)).toBeGreaterThanOrEqual(4.5);
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: info.outputPath(`${theme}-reading.png`), fullPage: true, animations: 'disabled' });
});
