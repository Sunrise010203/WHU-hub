import { expect, test, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

const root = '/api/portal/v1/repos/1';
const templatePath = '.gitea/ISSUE_TEMPLATE/report.md';
const configPath = '.gitea/ISSUE_TEMPLATE/config.yaml';
const previous = '---\nname: 旧报告\nabout: 原说明\n---\n原始内容\n';
const newSource = '---\nname: 核对报告\nabout: 提交前核对\n---\n# 更新内容\n';
const report = { path: templatePath, sha: '1'.repeat(40), size: new TextEncoder().encode(previous).length, source: previous, nativeListed: true };
const snapshot = (files = [report], head = 'a', revision = 'b') => ({
  files, defaultBranch: 'main', commitSha: head.repeat(40), treeSha: 'c'.repeat(40), revision: revision.repeat(64),
  scope: 'candidate-directories-and-legacy', complete: true, nonAtomic: true, configCandidates: [], legacyCandidates: [],
});
const updated = { kind: 'template', template: {
  format: 'markdown', name: '核对报告', about: '提交前核对', title: '', labels: [], assignees: [], ref: 'refs/heads/', content: '# 更新内容\n',
} };
const response = (change: unknown, data = snapshot(), result: unknown = updated) => ({
  branch: data.defaultBranch, baseSha: data.commitSha, baseRevision: data.revision, revision: 'e'.repeat(64),
  change, result, nonAtomic: true, historyRetained: true,
});

async function setup(page: Page, sources: () => ReturnType<typeof snapshot>) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: 'gitea' } });
  });
  await page.route('**' + root, async route => {
    const repo = await (await route.fetch()).json();
    await route.fulfill({ json: { ...repo, permissions: { ...repo.permissions, write: true } } });
  });
  await page.route('**' + root + '/issue-template-sources', route => route.fulfill({ json: sources() }));
  await page.goto('/repo/1/issues');
  await page.getByLabel('更多项目功能', { exact: true }).first().click();
  await page.getByRole('link', { name: 'Issue 模板维护' }).click();
  await expect(page.getByRole('heading', { name: 'Issue 模板维护' })).toBeVisible();
}

const editor = (page: Page) => page.getByRole('textbox', { name: '模板或配置源码' });
const showPreview = (page: Page) => page.getByRole('button', { name: '预览模板修改' }).click();
const confirm = (page: Page) => page.getByRole('checkbox', { name: /同意提交到默认分支/ }).check();

test('edits and previews the exact source and requires explicit approval for one write', async ({ page }, info) => {
  let current = snapshot(), used = 0;
  await setup(page, () => current);
  await page.getByRole('button', { name: '编辑文件', exact: true }).click();
  await expect(editor(page)).toHaveValue(previous);
  await editor(page).fill(newSource);
  const change = { operation: 'update', path: templatePath, source: newSource };
  const preview = response(change);
  await page.route('**' + root + '/issue-template-management/preview', route => {
    expect(route.request().postDataJSON()).toEqual({ baseRevision: current.revision, change });
    return route.fulfill({ json: preview });
  });
  await page.route('**' + root + '/issue-template-management/submit', route => {
    used++;
    expect(route.request().postDataJSON()).toEqual({ baseRevision: current.revision, change, expectedRevision: preview.revision, confirm: true, nonAtomic: true });
    current = snapshot([{ ...report, source: newSource, sha: '2'.repeat(40), size: new TextEncoder().encode(newSource).length }], 'f', 'd');
    return route.fulfill({ json: { ...preview, commitSha: current.commitSha, sourceRevision: current.revision } });
  });
  await showPreview(page);
  const region = page.getByRole('region', { name: '模板修改预览', exact: true });
  await expect(region.getByRole('heading', { name: '更新内容' })).toBeVisible();
  await region.getByText('核对文件内容').click();
  await expect(region.getByRole('heading', { name: '当前版本' })).toBeVisible();
  await expect(region.getByText(/原始内容/)).toBeVisible();
  const save = page.getByRole('button', { name: '确认提交模板修改' });
  await expect(save).toBeDisabled();
  await confirm(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('template-management-light.png'), fullPage: true, animations: 'disabled' });
  await save.click();
  await expect(page.getByText(/已修改.*report\.md.*ffffffffffff/)).toBeVisible();
  await expect(page.getByRole('region', { name: '模板源码' })).toContainText('更新内容');
  expect(used).toBe(1);
});

test('keeps the draft when a new file revision requires review', async ({ page }) => {
  const changed = '---\nname: 同伴更新\nabout: 内容已变化\n---\n同伴的修改\n';
  let current = snapshot();
  await setup(page, () => current);
  await page.getByRole('button', { name: '编辑文件', exact: true }).click();
  await editor(page).fill(newSource);
  current = snapshot([{ ...report, source: changed, sha: '2'.repeat(40), size: new TextEncoder().encode(changed).length }], 'd', 'f');
  await page.route('**' + root + '/issue-template-management/preview', route => {
    const input = route.request().postDataJSON();
    return input.baseRevision !== current.revision ? route.fulfill({ status: 409, json: { error: { code: 'TEMPLATE_MANAGEMENT_CHANGED', message: '模板已变化，请重新读取。' } } }) :
      route.fulfill({ json: response(input.change, current) });
  });
  await showPreview(page);
  await expect(page.getByRole('alert')).toContainText('模板已变化');
  await page.getByRole('button', { name: '重新读取基线' }).click();
  await expect(page.getByRole('region', { name: '当前基线内容' })).toContainText('同伴的修改');
  await expect(editor(page)).toHaveValue(newSource);
  await page.getByRole('button', { name: '采用当前基线，保留候选修改' }).click();
  await showPreview(page);
  await expect(page.getByRole('button', { name: '确认提交模板修改' })).toBeDisabled();
  await expect(editor(page)).toHaveValue(newSource);
});

test('ambiguous deletion only reconciles the original file after reload', async ({ page }) => {
  let current = snapshot(), attempts = 0;
  await setup(page, () => current);
  const change = { operation: 'delete', path: templatePath };
  await page.route('**' + root + '/issue-template-management/preview', route => route.fulfill({ json: response(change, current, { kind: 'template', template: null }) }));
  await page.route('**' + root + '/issue-template-management/submit', route => {
    attempts++;
    current = snapshot([], 'f', 'd');
    return route.fulfill({ status: 503, json: { error: { code: 'TEMPLATE_MANAGEMENT_UNCERTAIN', message: '结果待核对' } } });
  });
  await page.getByRole('button', { name: '删除文件', exact: true }).click();
  await showPreview(page);
  await confirm(page);
  await page.getByRole('button', { name: '确认提交模板修改' }).click();
  await expect(page.getByRole('heading', { name: '上次模板修改结果待核对' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '核对原目标' }).click();
  await expect(page.getByText(/当前快照中没有该文件/)).toBeVisible();
  expect(attempts).toBe(1);
  await expect(page.getByRole('button', { name: '新建模板或配置' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /我已核对原目标/ }).check();
  await page.getByRole('button', { name: '结束模板修改核对' }).click();
  await expect(page.getByRole('button', { name: '新建模板或配置' })).toBeVisible();
  expect(attempts).toBe(1);
});

test('shows effective config and contacts without opening external content', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 850 });
  const current = snapshot();
  await setup(page, () => current);
  await appearance(page, 'dark');
  await page.getByRole('button', { name: '新建模板或配置' }).click();
  await page.getByRole('combobox', { name: '初始内容' }).click();
  await page.getByRole('option', { name: '选择器设置' }).click();
  await expect(page.getByRole('textbox', { name: '文件路径' })).toHaveValue(configPath);
  const contact = 'https://example.invalid/contact';
  const data = { blankIssuesEnabled: false, contactLinks: [{ name: '帮助', about: '维护说明', url: contact }] };
  await page.route('**' + root + '/issue-template-management/preview', route => route.fulfill({
    json: response(route.request().postDataJSON().change, current, { kind: 'config', selectedPath: configPath, editedSourceSelected: true, config: data }),
  }));
  await editor(page).fill('blank_issues_enabled: false\ncontact_links:\n  - name: 帮助\n    url: ' + contact + '\n    about: 维护说明\n');
  await showPreview(page);
  await expect(page.getByRole('region', { name: '模板修改预览' })).toContainText('空白表单 关闭');
  await expect(page.getByRole('link', { name: /帮助.*example\.invalid/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('template-management-dark.png'), fullPage: true, animations: 'disabled' });
});
