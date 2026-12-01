import { expect, test, type Page } from '@playwright/test';
import { projectWorkspaceFixture, uid } from './project-workspace.fixture';
import { appearance, chooseOption } from './ui-helpers';

const route = '/repo/1/projects/5/workspace';
const fn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('route shows clipped intervals, unassigned task coverage and explicit denied re-read', async ({ page }, info) => {
  const { state, view } = await projectWorkspaceFixture(page);
  const period = { id: uid(63), name: '一阶段', startDate: '2026-11-30', endDate: '2026-12-10', archived: true };
  const later = { id: uid(64), name: '二阶段', startDate: '2026-12-15', endDate: '2026-12-26', archived: false };
  const field = { id: uid(62), name: '课程迭代', type: 'iteration' as const, iterations: [period, later], archived: false };
  state.fields.push(field);
  state.values[17][field.id] = period.id;
  state.values[31][field.id] = later.id;
  let reads = 0, failure = false;
  await page.route('**/api/portal/v1/repos/1/projects/5/roadmap?*', route => {
    reads++;
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('includeUnassigned')).toBe('true');
    expect(params.get('iterationFieldId')).toBe(field.id);
    expect(params.get('windowStart')).toBe('2026-12-01');
    expect(params.get('windowEnd')).toBe('2026-12-12');
    if (failure) return route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN', message: '已失去路线图访问权限。' } } });
    return route.fulfill({ json: { view: view({ includeUnassigned: 'true' }), timeline: {
      source: { iterationFieldId: field.id }, scale: 'week', windowStart: '2026-12-01', windowEnd: '2026-12-12',
      buckets: [{ startDate: '2026-12-01', endDate: '2026-12-07', offsetDays: 0, durationDays: 6 },
        { startDate: '2026-12-07', endDate: '2026-12-12', offsetDays: 6, durationDays: 5 }],
      bars: [{ cardId: 501, startDate: period.startDate, endDate: period.endDate, visibleStart: '2026-12-01', visibleEnd: period.endDate,
        offsetDays: 0, durationDays: 9, clippedStart: true, clippedEnd: false, iteration: period }],
      unscheduled: [{ cardId: 502, reason: 'missing_iteration' }], outsideWindow: [503],
    } } });
  });
  await page.goto(route);
  await fn(page, '路线图').click();
  await chooseOption(page, '路线图迭代字段', field.id);
  await page.getByLabel('窗口起始日', { exact: true }).fill('2026-12-01');
  await page.getByLabel('窗口截止日', { exact: true }).fill('2026-12-12');
  expect(reads).toBe(0);
  await fn(page, '读取路线图').click();
  await expect(page.getByText('1 项在窗口内 · 1 项待安排 · 1 项在窗口外', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /#17/ })).toHaveAttribute('href', '/repo/1/issues/17');
  await expect(page.locator('.project-roadmap-bar')).toHaveAttribute('data-clipped-start', 'true');
  await expect(page.getByText('未安排迭代', { exact: true })).toBeVisible();
  await page.getByText('在窗口外的任务', { exact: true }).click();
  await expect(page.getByRole('link', { name: /#31/ })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  await page.locator('.project-roadmap-result').screenshot({ path: info.outputPath('roadmap-375-dark.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  failure = true;
  await fn(page, '读取路线图').click();
  await expect(page.getByRole('alert')).toContainText('已失去路线图访问权限');
  await expect(page.locator('.project-roadmap-result')).toHaveCount(0);
  expect(reads).toBe(2);
});
