import { expect, test, type Page } from '@playwright/test';
import { projectWorkspaceFixture, uid } from './project-workspace.fixture';
import { appearance, chooseOption } from './ui-helpers';

const root = '/repo/1/projects/5/workspace';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const bulk = (page: Page) => page.getByRole('form', { name: '批量编辑任务字段', exact: true });

test('batch previews and submits exact different issue, PR and unassigned task field changes', async ({ page }, info) => {
  const { state } = await projectWorkspaceFixture(page);
  await page.goto(root);
  await chooseOption(page, '筛选任务范围', 'all');
  await button(page, '读取任务表格').click();
  await expect(page.getByRole('link', { name: /未入列的校园文档/ })).toBeVisible();
  await button(page, '批量编辑字段').click();
  await bulk(page).getByRole('checkbox', { name: /#17/ }).check();
  await bulk(page).getByRole('checkbox', { name: /#31/ }).check();
  await chooseOption(page, '要修改的字段', uid(2));
  await bulk(page).getByRole('textbox', { name: '工时的值', exact: true }).fill('20');
  await button(page, '加入修改计划').click();
  await bulk(page).getByRole('checkbox', { name: /#23/ }).check();
  await chooseOption(page, '要修改的字段', uid(1));
  await chooseOption(page, '批量字段操作', 'clear');
  await button(page, '加入修改计划').click();
  const preview = page.getByRole('region', { name: '批量修改预览', exact: true });
  await expect(preview).toContainText('修改预览 · 3 项任务');
  await expect(preview).toContainText('42 → 20');
  await expect(preview).toContainText('PR 字段 → 清空');
  await expect(button(page, '应用批量修改')).toBeDisabled();
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  await preview.screenshot({ path: info.outputPath('bulk-fields-preview-dark.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await bulk(page).getByRole('checkbox', { name: '我已核对所有任务及其字段修改' }).check();
  await button(page, '应用批量修改').click();
  await expect(page.getByText(/批量任务字段已确认保存/)).toBeVisible();
  expect(state.writes).toEqual([{ path: '/custom-fields/bulk-values', body: { revision: 7, confirm: true, changes: [
    { number: 17, values: { [uid(2)]: 20 } }, { number: 23, values: { [uid(1)]: null } }, { number: 31, values: { [uid(2)]: 20 } },
  ] } }]);
  expect(state.values[17][uid(1)]).toBe('历史备注');
});

test('uncertain batch keeps only identities and recovers by reading exact original tasks after reload', async ({ page }) => {
  const { state } = await projectWorkspaceFixture(page);
  await page.goto(root);
  await button(page, '读取任务表格').click();
  await button(page, '批量编辑字段').click();
  await bulk(page).getByRole('checkbox', { name: /#17/ }).check();
  await bulk(page).getByRole('checkbox', { name: /#23/ }).check();
  await chooseOption(page, '要修改的字段', uid(1));
  await bulk(page).getByRole('textbox', { name: '备注的值', exact: true }).fill('同一批字段检查');
  await button(page, '加入修改计划').click();
  state.failCode = 'PROJECT_FIELD_WRITE_UNCERTAIN';
  state.uncertain = true;
  await bulk(page).getByRole('checkbox', { name: '我已核对所有任务及其字段修改' }).check();
  await button(page, '应用批量修改').click();
  await expect(page.getByRole('heading', { name: '上次Projects 操作结果待核对' })).toBeVisible();
  const marker = await page.evaluate(() => Object.entries(sessionStorage).find(([key]) => key.includes('project-workspace'))?.[1]);
  expect(marker).not.toContain('同一批字段检查');
  expect(marker).toContain('bulkFieldCards');
  await page.reload();
  await button(page, '核对原目标').click();
  await expect(page.locator('.workflow-read-result')).toContainText('任务 #17');
  await expect(page.locator('.workflow-read-result')).toContainText('任务 #23');
  expect(state.reads.filter(path => path.startsWith('/custom-fields/cards'))).toEqual(['/custom-fields/cards/17', '/custom-fields/cards/23']);
  expect(state.writes).toHaveLength(1);
});
