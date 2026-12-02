import { expect, test } from '@playwright/test';
import { appearance } from './ui-helpers';

test('code reader traces a fixed file and discards a mismatched result on reopen', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: 'gitea', collaborationFeatures: { ...me.collaborationFeatures, codeBlame: true } } });
  });
  const path = 'README.md';
  await page.goto('/repo/1?path=' + path);
  await expect(page).toHaveURL(/[?&]ref=[a-f0-9]{40}/);
  const commit = new URL(page.url()).searchParams.get('ref')!;
  const source = await (await page.request.get('/api/portal/v1/repos/1/file?' + new URLSearchParams({ commit, path }))).json();
  const text = source.content as string;
  const lines = text.split('\n').length - Number(text.endsWith('\n'));
  const origin = '1'.repeat(40);
  let requests = 0;
  await page.route('**/api/portal/v1/repos/1/file-blame?*', route => {
    requests++;
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('commit')).toBe(commit);
    expect(params.get('path')).toBe(path);
    return route.fulfill({ json: { path, commitSha: requests === 1 ? commit : origin, complete: true,
      lines: Array.from({ length: lines }, (_, index) => ({ line: index + 1, commitSha: origin })) } });
  });
  const toggle = page.getByRole('button', { name: '逐行溯源', exact: true });
  await expect(toggle).toBeVisible();
  expect(requests).toBe(0);
  await toggle.click();
  const result = page.getByRole('region', { name: '文件逐行溯源' });
  await expect(result.getByRole('row')).toHaveCount(lines + 1);
  await expect(result.getByRole('link', { name: origin.slice(0, 8) }).first()).toHaveAttribute('href',
    '/repo/1/commits?' + new URLSearchParams({ ref: origin, view: 'code', path }));
  await page.setViewportSize({ width: 390, height: 844 });
  await appearance(page, 'dark');
  await result.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('file-blame-dark-390.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await toggle.click();
  await expect(result).toHaveCount(0);
  await toggle.click();
  await expect(result.getByRole('alert')).toContainText('逐行溯源结果与当前文件版本不一致');
  await expect(result.getByRole('row')).toHaveCount(0);
});
