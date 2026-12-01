import { expect, test } from '@playwright/test';
import { projectWorkspaceFixture } from './project-workspace.fixture';
import { appearance } from './ui-helpers';

test('burndown uses demonstrated daily history and clears a chart when coverage is unavailable', async ({ page }, info) => {
  await projectWorkspaceFixture(page, { writer: false });
  let calls = 0;
  await page.route('**/api/portal/v1/repos/1/projects/5/burndown/preview', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['x-csrf-token']).toBeTruthy();
    const input = { from: '2026-11-15', to: '2026-11-16', metric: { type: 'count' } };
    expect(route.request().postDataJSON()).toEqual(input);
    if (++calls === 2) return route.fulfill({ status: 409, json: { error: {
      code: 'PROJECT_BURNDOWN_HISTORY_UNAVAILABLE', message: '该日期范围缺少已核验的真实历史。',
    } } });
    const observedUnixMs = Date.parse('2026-11-15T10:00:00Z');
    return route.fulfill({ json: {
      chart: {
        repositoryId: 1, projectId: 5, ...input, timezone: 'UTC', timeBasis: 'independent-source-observation-days',
        completion: 'native-closed-including-closed-unmerged-pulls',
        coverage: { native: { epoch: 'A'.repeat(26), observedUnixMs }, startsObservedUnixMs: observedUnixMs, prehistoryCertified: false },
        completeWithinCoverage: true, nonAtomic: true,
        points: [
          { date: '2026-11-15', throughObservedUnixMs: Date.parse('2026-11-16')-1, partialStart: true, partialEnd: false, members: 3, open: 2, closed: 1, total: '3', remaining: '2', completed: '1' },
          { date: '2026-11-16', throughObservedUnixMs: Date.parse('2026-11-17')-1, partialStart: false, partialEnd: false, members: 3, open: 1, closed: 2, total: '3', remaining: '1', completed: '2' },
        ],
      },
      currentObservation: { native: 'fresh-caught-up-feed-and-guarded-membership', nonAtomic: true },
    } });
  });
  await page.goto('/repo/1/projects/5/workspace');
  await page.getByRole('button', { name: '燃尽', exact: true }).click();
  await page.getByLabel('燃尽开始日', { exact: true }).fill('2026-11-15');
  await page.getByLabel('燃尽结束日', { exact: true }).fill('2026-11-16');
  const action = page.getByRole('button', { name: '读取燃尽预览', exact: true });
  expect(calls).toBe(0);
  await action.click();
  const table = page.getByRole('region', { name: '每日燃尽明细' });
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table.getByRole('rowheader', { name: /11-15/ })).toContainText('部分日覆盖');
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  await table.screenshot({ path: info.outputPath('burndown-dark.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await action.click();
  await expect(page.getByRole('alert')).toContainText('缺少已核验的真实历史');
  await expect(table).toHaveCount(0);
  expect(calls).toBe(2);
});
