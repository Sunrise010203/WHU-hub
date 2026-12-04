import { expect, test, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

const revision = 'b'.repeat(64);
const form = {
  fileName: '.gitea/ISSUE_TEMPLATE/report.yml', name: '问题报告', title: '', about: '记录可复现的问题',
  fields: [
    { type: 'markdown', id: 'intro', includeInBody: false, value: '请描述遇到的情况。' },
    { type: 'input', id: 'count', includeInBody: true, label: '复现次数', description: '请输入数字', required: true, isNumber: true, placeholder: '', value: '2' },
    { type: 'textarea', id: 'log', includeInBody: true, label: '记录', description: '', required: false, value: '', placeholder: '' },
    { type: 'dropdown', id: 'device', includeInBody: true, label: '设备', description: '', required: true, options: ['电脑', '手机'], multiple: false, defaultIndex: 0 },
    { type: 'dropdown', id: 'impact', includeInBody: true, label: '影响范围', description: '', required: false, options: ['预览', '下载'], multiple: true },
    { type: 'checkboxes', id: 'confirm', includeInBody: true, label: '核对', description: '', required: false, options: [{ label: '已附上记录', required: true }, { label: '仅内部', required: false, formVisible: false }] },
  ],
};
const markdown = { fileName: '.gitea/ISSUE_TEMPLATE/simple.md', name: '简要说明', title: '[说明]', about: '通用模板', format: 'markdown', content: '## 说明\n\n添加细节。' };

async function setup(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: 'gitea' } });
  });
  await page.route('**/api/portal/v1/repos/1', async route => {
    const repo = await (await route.fetch()).json();
    await route.fulfill({ json: { ...repo, htmlUrl: 'https://git.example.test/luojia-lab/luojia-campus-guide' } });
  });
  await page.route('**/api/portal/v1/repos/1/issue-forms', route => route.fulfill({ json: { complete: true, revision, forms: [form] } }));
  await page.route('**/api/portal/v1/repos/1/issue-markdown-templates', route => route.fulfill({ json: { complete: true, revision, templates: [markdown] } }));
  await page.goto('/repo/1/issues/new');
  await expect(page.getByRole('heading', { name: '新建 Issue', exact: true })).toBeVisible();
}

async function choose(page: Page, name: string) {
  await page.getByRole('button', { name: '从模板创建' }).click();
  await page.getByRole('button', { name: new RegExp(name) }).click();
}

test('structured template validates answers, previews exact content and submits only once', async ({ page }, info) => {
  await setup(page);
  await choose(page, '问题报告');
  let previews = 0, writes = 0;
  const body = '### 复现次数\n\n2\n\n### 设备\n\n电脑';
  const answers = { count: '2', device: [0], impact: [1], confirm: [0] };
  const input = { fileName: form.fileName, expectedRevision: revision, title: '复现登记', answers };
  await page.route('**/api/portal/v1/repos/1/issue-forms/preview', async route => {
    previews++;
    expect(route.request().postDataJSON()).toEqual(input);
    await route.fulfill({ json: { fileName: form.fileName, title: input.title, body, revision, nonAtomic: true } });
  });
  await page.route('**/api/portal/v1/repos/1/issue-forms/submit', async route => {
    writes++;
    expect(route.request().postDataJSON()).toEqual({ ...input, confirm: true, nonAtomic: true });
    await route.fulfill({ status: 201, json: { nonAtomic: true, issue: { id: 90, number: 19, title: input.title, body, state: 'open' } } });
  });
  const preview = page.getByRole('button', { name: '预览提交内容' });
  await page.getByLabel('模板问题标题').fill(input.title);
  await preview.click();
  await expect(page.getByRole('alert').first()).toContainText('复现次数');
  expect(previews).toBe(0);
  await page.getByRole('button', { name: '填入建议内容' }).click();
  await page.getByRole('combobox', { name: '设备' }).click();
  await page.getByRole('option', { name: '电脑（建议）' }).click();
  await page.getByRole('checkbox', { name: '下载' }).check();
  await page.getByRole('checkbox', { name: '已附上记录（必选）' }).check();
  await expect(page.getByText('仅内部', { exact: true })).toHaveCount(0);
  await preview.click();
  const result = page.getByRole('region', { name: '提交预览' });
  await expect(result).toContainText('电脑');
  expect(writes).toBe(0);
  await page.getByLabel('模板问题标题').fill('需要重新预览');
  await expect(result).toHaveCount(0);
  await page.getByLabel('模板问题标题').fill(input.title);
  await preview.click();
  await expect(result).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('issue-form-light.png'), animations: 'disabled', fullPage: true });
  await result.getByRole('button', { name: '确认创建问题' }).click();
  await expect(page).toHaveURL(/\/repo\/1\/issues\/19$/);
  expect(previews).toBe(2);
  expect(writes).toBe(1);
});

test('Markdown preview stays bound to the draft and rejects a changed template', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 850 });
  await setup(page);
  await appearance(page, 'dark');
  await page.getByRole('textbox', { name: '标题', exact: true }).fill('空白表单保留');
  await page.getByRole('button', { name: '从模板创建' }).click();
  await page.getByRole('button', { name: '返回空白表单' }).click();
  await expect(page.getByRole('textbox', { name: '标题', exact: true })).toHaveValue('空白表单保留');
  await choose(page, '简要说明');
  const body = '## 修改后正文\n\n[图像] ![附件](https://example.invalid/file)';
  await page.getByLabel('模板正文').fill(body);
  await page.route('**/api/portal/v1/repos/1/issue-markdown-templates/preview', async route => {
    const input = route.request().postDataJSON();
    expect(input).toEqual({ fileName: markdown.fileName, expectedRevision: revision, title: markdown.title, body });
    await route.fulfill({ json: { fileName: markdown.fileName, title: markdown.title, body, revision, nonAtomic: true } });
  });
  await page.route('**/api/portal/v1/repos/1/issue-markdown-templates/submit', route => route.fulfill({
    status: 409, json: { error: { code: 'ISSUE_MARKDOWN_CHANGED', message: '模板已变化，请重新读取。' } },
  }));
  await page.getByRole('button', { name: '预览提交内容' }).click();
  const submit = page.getByRole('button', { name: '确认创建问题' });
  await expect(submit).toBeVisible();
  await expect(page.getByText('[图片未加载：附件]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('issue-template-dark.png'), animations: 'disabled', fullPage: true });
  await submit.click();
  await expect(page.getByRole('alert')).toContainText('模板已变化');
  await expect(submit).toBeDisabled();
  await expect(page.getByLabel('模板正文')).toHaveValue(body);
});

test('unknown submission persists and locks both template and blank creation after reload', async ({ page }) => {
  await setup(page);
  await choose(page, '简要说明');
  let writes = 0;
  await page.route('**/api/portal/v1/repos/1/issue-markdown-templates/preview', route => route.fulfill({
    json: { fileName: markdown.fileName, title: markdown.title, body: markdown.content, revision, nonAtomic: true },
  }));
  await page.route('**/api/portal/v1/repos/1/issue-markdown-templates/submit', route => {
    writes++;
    return route.fulfill({ status: 503, json: { error: { code: 'ISSUE_MARKDOWN_SUBMIT_UNCERTAIN', message: 'Issue可能已创建。' } } });
  });
  await page.getByRole('button', { name: '预览提交内容' }).click();
  await page.getByRole('button', { name: '确认创建问题' }).click();
  await expect(page.getByText('上次创建结果待核对。')).toBeVisible();
  await page.reload();
  await expect(page.getByText('上次创建结果待核对。')).toBeVisible();
  await expect(page.getByRole('button', { name: '从模板创建' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '提交 Issue' })).toBeDisabled();
  expect(writes).toBe(1);
});

test('previews and confirms exact template metadata after an explicit opt-in', async ({ page }, info) => {
  await setup(page);
  await page.route('**/api/portal/v1/repos/1', async route => {
    const repo = await (await route.fetch()).json();
    await route.fulfill({ json: { ...repo, permissions: { ...repo.permissions, write: true } } });
  });
  await page.reload();
  await choose(page, '简要说明');
  const input = { format: 'markdown', fileName: markdown.fileName, templateRevision: revision, title: markdown.title, body: markdown.content };
  const data = { labels: [{ id: 1, name: '文档' }, { id: 2, name: '待核对' }], assignees: [{ id: 5, login: 'reviewer' }], ref: { name: 'refs/heads/main', commitSha: 'e'.repeat(40) } };
  const metadataRevision = 'a'.repeat(64);
  let ordinaryCount = 0, previews = 0, writes = 0;
  await page.route('**/api/portal/v1/repos/1/issue-markdown-templates/preview', route => {
    ordinaryCount++;
    return route.fulfill({ json: { fileName: markdown.fileName, title: markdown.title, body: markdown.content, revision, nonAtomic: true } });
  });
  await page.route('**/api/portal/v1/repos/1/issue-template-metadata/preview', route => {
    previews++;
    expect(route.request().postDataJSON()).toEqual(input);
    return route.fulfill({ json: { ...input, revision: metadataRevision, nonAtomic: true, metadata: data } });
  });
  await page.route('**/api/portal/v1/repos/1/issue-template-metadata/submit', route => {
    writes++;
    expect(route.request().postDataJSON()).toEqual({ ...input, expectedRevision: metadataRevision, confirm: true, nonAtomic: true });
    return route.fulfill({ status: 201, json: { issue: {
      id: 18, number: 24, title: input.title, body: input.body, state: 'open', labels: [...data.labels].reverse(), assignees: data.assignees, ref: data.ref.name,
    }, nonAtomic: true } });
  });
  const optIn = page.getByRole('checkbox', { name: '使用模板建议的标签、负责人和关联分支' });
  await expect(optIn).not.toBeChecked();
  await page.getByRole('button', { name: '预览提交内容' }).click();
  await expect(page.getByRole('button', { name: '确认创建问题', exact: true })).toBeVisible();
  expect(ordinaryCount).toBe(1);
  expect(previews).toBe(0);
  await optIn.check();
  await expect(page.getByRole('region', { name: '提交预览' })).toHaveCount(0);
  await page.getByRole('button', { name: '预览提交内容' }).click();
  const preview = page.getByRole('region', { name: '提交预览' });
  await expect(preview).toContainText('文档、待核对');
  await expect(preview).toContainText('@reviewer');
  await expect(preview).toContainText('refs/heads/main');
  await expect(preview).toContainText(data.ref.commitSha);
  expect(writes).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('issue-template-metadata.png'), fullPage: true, animations: 'disabled' });
  await preview.getByRole('button', { name: '确认创建并应用模板建议' }).click();
  await expect(page).toHaveURL(/\/repo\/1\/issues\/24$/);
  expect(writes).toBe(1);
});

test('requires a template when configured and offers explicit contact navigation', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 850 });
  await setup(page);
  const contact = 'https://example.invalid/project-help';
  let requests = 0;
  page.on('request', request => { if (request.url().startsWith('https://example.invalid/')) requests++; });
  await page.route('**/api/portal/v1/repos/1/issue-template-config', route => route.fulfill({ json: {
    complete: true, nonAtomic: true, revision, blankIssuesEnabled: false,
    contactLinks: [{ name: '求助 <小组>', url: contact, about: '提交问题之前可查看维护说明' }],
  } }));
  await page.reload();
  await appearance(page, 'dark');
  await expect(page.getByRole('heading', { name: '选择问题模板' })).toBeVisible();
  await expect(page.getByRole('button', { name: '返回空白表单' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '标题', exact: true })).toHaveCount(0);
  const link = page.getByRole('link', { name: /求助 <小组>/ });
  await expect(link).toHaveAttribute('href', contact);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(requests).toBe(0);
  await page.screenshot({ path: info.outputPath('issue-template-config-narrow.png'), fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: /简要说明/ }).click();
  await expect(page.getByRole('button', { name: '返回空白表单' })).toHaveCount(0);
});

test('enabled config still requires a template when both template catalogues are off', async ({ page }) => {
  await setup(page);
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: 'gitea', collaborationFeatures: {
      issueTemplates: { config: true, form: false, markdown: false },
    } } });
  });
  let failing = true;
  await page.route('**/api/portal/v1/repos/1/issue-template-config', route => failing
    ? route.fulfill({ status: 502, json: { error: { code: 'UPSTREAM_UNAVAILABLE', message: '模板设置读取失败' } } })
    : route.fulfill({ json: { complete: true, nonAtomic: true, revision, blankIssuesEnabled: false, contactLinks: [] } }));
  const catalogue: string[] = [];
  page.on('request', request => {
    if (/\/issue-(?:forms|markdown-templates)(?:\/|$)/.test(new URL(request.url()).pathname)) catalogue.push(request.url());
  });
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: '模板设置读取失败' })).toBeVisible();
  await expect(page.getByRole('button', { name: '提交 Issue', exact: true })).toBeDisabled();
  failing = false;
  await page.getByRole('button', { name: '重新读取模板设置' }).click();
  await expect(page.getByRole('link', { name: '在 Gitea 中按模板创建问题', exact: true }))
    .toHaveAttribute('href', 'https://git.example.test/luojia-lab/luojia-campus-guide/issues/new');
  await expect(page.getByRole('button', { name: '提交 Issue', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '从模板创建', exact: true })).toHaveCount(0);
  expect(catalogue).toEqual([]);
});
test('invalid template configuration cannot silently authorize a blank issue', async ({ page }) => {
  await setup(page);
  await page.route('**/api/portal/v1/repos/1/issue-template-config', route => route.fulfill({ json: {
    complete: true, nonAtomic: true, revision, blankIssuesEnabled: true,
    contactLinks: [{ name: '无效链接', url: 'javascript:0', about: '' }],
  } }));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('模板设置不完整');
  await expect(page.getByRole('link', { name: '无效链接' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '提交 Issue' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '从模板创建' })).toBeEnabled();
});

test('keeps input and requires an explicit opt-out when the native metadata provider is unavailable', async ({ page }) => {
  await setup(page);
  await page.route('**/api/portal/v1/repos/1', async route => {
    const repo = await (await route.fetch()).json();
    await route.fulfill({ json: { ...repo, permissions: { ...repo.permissions, write: true } } });
  });
  await page.reload();
  await choose(page, '简要说明');
  const body = '保留的正文';
  await page.getByLabel('模板正文').fill(body);
  let ordinary = 0, metadata = 0;
  await page.route('**/api/portal/v1/repos/1/issue-template-metadata/preview', route => {
    metadata++;
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '项目或文件不存在，或你没有访问权限。' } } });
  });
  await page.route('**/api/portal/v1/repos/1/issue-markdown-templates/preview', route => {
    ordinary++;
    return route.fulfill({ json: { fileName: markdown.fileName, title: markdown.title, body, revision, nonAtomic: true } });
  });
  const optIn = page.getByRole('checkbox', { name: '使用模板建议的标签、负责人和关联分支' });
  await optIn.check();
  await page.getByRole('button', { name: '预览提交内容' }).click();
  await expect(page.getByRole('alert')).toContainText('可取消勾选模板建议');
  await expect(page.getByLabel('模板正文')).toHaveValue(body);
  expect(metadata).toBe(1);
  expect(ordinary).toBe(0);
  await optIn.uncheck();
  await page.getByRole('button', { name: '预览提交内容' }).click();
  await expect(page.getByRole('region', { name: '提交预览' })).toContainText(body);
  expect(ordinary).toBe(1);
});
