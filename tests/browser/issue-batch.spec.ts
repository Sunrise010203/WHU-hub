import { expect, test, type Page } from '@playwright/test';
import type { IssueBatchItem, IssueBatchPlanChange } from '../../shared/issue-batch';
import { appearance } from './ui-helpers';

const routeRoot = '**/api/portal/v1/repos/8';
const items = [
  { id: 301, number: 17, title: '验收录音', body: '旧说明', state: 'open' as const, updatedAt: '2026-12-01T04:04:00Z', labels: [], assignees: [], milestone: null },
  { id: 302, number: 23, title: '报告文字', body: '报告', state: 'closed' as const, updatedAt: '2026-12-01T04:04:00Z', labels: [], assignees: [], milestone: null },
];
const author = { id: 2, login: 'chen', name: '陈同学' };
const selection = (page: Page, n: number) => page.getByRole('checkbox', { name: '选择问题 #' + n, exact: true });
const batchPanel = (page: Page) => page.getByRole('region', { name: '批量处理问题' });
const changePanel = (page: Page) => page.getByRole('region', { name: '批量修改预览' });

async function option(page: Page, label: string, value: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}

async function prepare(page: Page, mode: '代码协作' | '文档协作' = '代码协作', writable = true) {
  await page.goto('/');
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), mode: 'gitea' } }));
  if (!writable) await page.route(routeRoot, async route => {
    const repo = await (await route.fetch()).json();
    await route.fulfill({ json: { ...repo, permissions: { ...repo.permissions, write: false, admin: false } } });
  });
  await page.route(routeRoot + '/issues?*', route => {
    const page = Number(new URL(route.request().url()).searchParams.get('page'));
    return route.fulfill({ json: { items: [{ ...items[page === 1 ? 0 : 1], author, createdAt: items[0].updatedAt }], page, hasMore: page === 1 } });
  });
  await page.route(routeRoot + '/labels?*', route => route.fulfill({ json: { items: [{ id: 12, name: '资料', exclusive: false, archived: false }], page: 1, hasMore: false } }));
  await page.goto('/repo/8/issues?state=all');
  if (mode === '文档协作') await page.getByRole('radio', { name: mode, exact: true }).click();
  await expect(page.getByRole('link', { name: /验收录音/ })).toBeVisible();
}

test('single change across pages keeps the selection and validates skipped rows', async ({ page }, info) => {
  await prepare(page);
  const calls: { url: string; body: any }[] = [];
  await page.route(routeRoot + '/issues/batch/**', route => {
    const ended = route.request().url().endsWith('/apply'), body = route.request().postDataJSON();
    calls.push({ url: ended ? 'apply' : 'preview', body });
    expect(route.request().headers()['x-csrf-token']).toBeTruthy();
    const result = items.map((item, index) => ({ ...item, state: ended ? 'closed' : item.state, willChange: !ended && index === 0 }));
    const snapshot = { items: result, change: body.change, target: null, revision: 'a'.repeat(64), complete: true, nonAtomic: true };
    return route.fulfill({ json: ended ? { snapshot, results: [{ number: 17, status: 'changed' }, { number: 23, status: 'unchanged' }] } : snapshot });
  });
  await page.getByRole('button', { name: '批量处理', exact: true }).click();
  await selection(page, 17).check();
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await selection(page, 23).check();
  await option(page, '批量操作', '关闭问题');
  await page.getByRole('button', { name: '核对批量修改' }).click();
  await expect(changePanel(page)).toContainText('无需修改');
  await expect(page.getByRole('button', { name: '确认批量处理' })).toBeDisabled();
  await page.screenshot({ path: info.outputPath('issue-batch-desktop.png'), animations: 'disabled' });
  await page.getByRole('checkbox', { name: '我已核对，确认逐条处理以上修改' }).check();
  await page.getByRole('button', { name: '确认批量处理' }).click();
  await expect(batchPanel(page)).toContainText('完成 1 项改动');
  expect(calls).toEqual([
    { url: 'preview', body: { numbers: [17, 23], change: { kind: 'state', state: 'closed' } } },
    { url: 'apply', body: { numbers: [17, 23], change: { kind: 'state', state: 'closed' }, expectedRevision: 'a'.repeat(64), nonAtomic: true, confirm: true } },
  ]);
});

test('compound plan sends exact per-Issue steps and reconciles a partial outcome after reload', async ({ page }, info) => {
  await prepare(page, '文档协作');
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  let writes = 0, reads = 0;
  const commands: IssueBatchPlanChange[] = [{ kind: 'label', id: 12, action: 'add' }, { kind: 'content', title: '新标题', body: '' }];
  await page.route(routeRoot + '/issues/17', route => {
    reads++;
    return route.fulfill({ json: { ...items[0], labels: [{ id: 12, name: '资料' }], author, createdAt: items[0].updatedAt } });
  });
  await page.route(routeRoot + '/issues/batch-plan/**', route => {
    const apply = route.request().url().endsWith('/apply'), payload = route.request().postDataJSON();
    expect(payload.edits).toEqual([{ number: 17, changes: commands }]);
    if (apply) {
      writes++;
      expect(payload.expectedRevision).toBe('b'.repeat(64));
      return route.fulfill({ status: 503, json: { error: { code: 'ISSUE_BATCH_UNCERTAIN', message: '部分操作可能已完成。' } } });
    }
    const item: IssueBatchItem = { ...items[0], willChange: true };
    const changes = commands.map(change => ({ change, target: change.kind === 'label' ? { id: 12, display: '资料' } : null, willChange: true }));
    return route.fulfill({ json: { items: [{ ...item, body: items[0].body, changes }], revision: 'b'.repeat(64), complete: true, nonAtomic: true } });
  });
  await page.getByRole('button', { name: '批量处理', exact: true }).click();
  await selection(page, 17).check();
  await option(page, '批量操作', '添加标签');
  await option(page, '批量操作目标', '资料');
  await page.getByRole('button', { name: '加入批量计划' }).click();
  await option(page, '批量操作', '修改单个问题的标题或正文');
  await page.getByRole('checkbox', { name: '修改标题', exact: true }).check();
  await page.getByLabel('新标题', { exact: true }).fill('新标题');
  await page.getByRole('checkbox', { name: '替换正文', exact: true }).check();
  await page.getByRole('button', { name: '加入批量计划' }).click();
  await page.getByRole('button', { name: '核对批量计划' }).click();
  await expect(changePanel(page)).toContainText('添加标签 资料');
  await changePanel(page).getByText('核对新旧内容').click();
  await expect(changePanel(page)).toContainText('旧说明');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('issue-batch-dark-375.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('checkbox', { name: '我已核对，确认逐条处理以上修改' }).check();
  await page.getByRole('button', { name: '确认批量处理' }).click();
  await expect(page.getByRole('heading', { name: '上次批量处理结果待核对' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '核对原目标', exact: true }).click();
  await expect(batchPanel(page)).toContainText('验收录音（进行中）');
  expect(reads).toBe(1);
  await expect(page.getByRole('link', { name: '查看 #17' })).toBeVisible();
  await page.getByRole('checkbox', { name: /我已核对原目标/ }).check();
  await page.getByRole('button', { name: '结束批量处理核对' }).click();
  expect(writes).toBe(1);
});

test('read-only member has no bulk entry', async ({ page }) => {
  await prepare(page, '代码协作', false);
  await expect(page.getByRole('button', { name: '批量处理', exact: true })).toHaveCount(0);
});
