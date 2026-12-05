import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('code history and a new upload retain the viewed branch and separate unsaved comparison picks', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  const source = new URLSearchParams({ ref: 'develop', path: '课程报告.txt' });
  await page.goto('/repo/4?' + source);
  await page.getByRole('link', { name: '对比提交', exact: true }).click();
  await expect(page.getByLabel('历史分支')).toHaveValue('develop');
  const picks = page.getByRole('checkbox', { name: /^选择提交/ });
  await picks.nth(1).check();
  await picks.nth(0).check();
  await page.getByRole('button', { name: '查看所选差异', exact: true }).click();
  await expect(page.getByRole('region', { name: '提交差异结果' })).toBeVisible();
  await picks.nth(1).uncheck();
  await expect(page.getByRole('region', { name: '提交差异结果' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '查看所选差异', exact: true })).toBeDisabled();
  await page.goBack();
  await expect(page.getByRole('region', { name: '提交差异结果' })).toBeVisible();
  await expect(picks.nth(1)).toBeChecked();
  await page.getByRole('link', { name: /返回原文件/ }).click();
  await expect(page.getByLabel('课程报告.txt 文件内容')).toBeVisible();
  await page.screenshot({ path: info.outputPath('code-desktop.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByLabel('课程报告.txt 文件内容')).toBeVisible();
  await expect(page.getByRole('button', { name: '展开文件目录' })).toBeVisible();
  await expect(page.getByRole('button', { name: '固定版本链接' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: info.outputPath('code-mobile.png'), animations: 'disabled' });
  await page.getByRole('link', { name: '上传代码', exact: true }).click();
  const upload = page.getByRole('dialog');
  await expect(upload.getByRole('checkbox', { name: '使用独立分支提交审核' })).toBeChecked();
  await expect(upload.getByLabel('基线分支')).toHaveValue('develop');
  await upload.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await upload.getByLabel('文件路径 1', { exact: true }).fill('audit-note.txt');
  await upload.getByLabel('文件内容 1', { exact: true }).fill('Local branch context check.');
  await upload.getByRole('button', { name: '核对文件差异', exact: true }).click();
  await expect(upload.getByLabel('提交分支流向')).toContainText('develop');
});

test('mobile file reading leads into Office text preview and the same revision flow', async ({ page }, info) => {
  const path = '报告.docx';
  const original = await readFile('public/samples/documents/report-v2.docx');
  let reviewBranch = '';
  const sha = 'a'.repeat(40);
  await page.route('**/api/portal/v1/me', async route => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: me.user ? {
      ...me, mode: 'gitea', collaborationFeatures: { ...me.collaborationFeatures, documentUpload: true, documentReviewerRequest: true },
    } : me });
  });
  await page.route('**/api/portal/v1/repos/1/browse**', route => route.fulfill({ json: {
    path: '', ref: 'main', commitSha: sha, branches: ['main'],
    entries: [{ type: 'file', path, name: path, size: original.length }],
  } }));
  await page.route('**/api/portal/v1/repos/1/file?**', route => route.fulfill({ json: {
    path, name: path, size: original.length, commitSha: sha, binary: true, downloadUrl: '/samples/documents/report-v2.docx',
  } }));
  await page.route('**/api/portal/v1/repos/1/office-preview?**', route => route.fulfill({ body: original, contentType: 'application/octet-stream' }));
  await page.route('**/api/portal/v1/repos/1/office-source?**', route => route.fulfill({ body: original, contentType: 'application/octet-stream' }));

  await page.route('**/api/portal/v1/repos/1/tree?*', route => route.fulfill({ json: { path: '', commitSha: sha, entries: [{ path, type: 'file' }] } }));
  const newSha = 'b'.repeat(40);
  await page.route('**/api/portal/v1/repos/1/binary-changes', route => {
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({ baseBranch: 'main', baseSha: sha, files: [{ path, operation: 'update' }] });
    reviewBranch = body.newBranch;
    return route.fulfill({ json: { branch: reviewBranch, baseSha: sha, commitSha: newSha, files: [{ path, operation: 'update' }] } });
  });
  const pull = () => ({ number: 7, baseRepoId: 1, headRepoId: 1, base: 'main', head: reviewBranch, baseSha: sha, headSha: newSha, state: 'open' });
  await page.route('**/api/portal/v1/repos/1/pulls', route => {
    expect(route.request().postDataJSON()).toMatchObject({ base: 'main', head: reviewBranch, baseSha: sha, headSha: newSha });
    return route.fulfill({ json: pull() });
  });
  await page.route('**/api/portal/v1/repos/1/pulls/7', route => route.fulfill({ json: pull() }));
  const context = () => ({ number: 7, baseRepoId: 1, headRepoId: 1, baseBranch: 'main',
    headBranch: reviewBranch, baseSha: sha, headSha: newSha });
  const reviewer = { id: 22, login: 'fixture-reviewer', name: '示例队友' };
  await page.route('**/api/portal/v1/repos/1/pulls/7/reviewer-requests/candidates?**', route =>
    route.fulfill({ json: { context: context(), items: [reviewer], hasMore: false } }));
  await page.route(/\/api\/portal\/v1\/repos\/1\/pulls\/7\/reviewer-requests(?:\?.*)?$/, route =>
    route.fulfill({ json: { context: context(), items: route.request().method() === 'POST' ? [reviewer] : [], revision: 'fixture-revision' } }));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台' })).toBeVisible();
  await page.goto('/repo/1?browse=1');
  await page.getByRole('link', { name: path, exact: true }).click();
  await expect(page.getByRole('link', { name: '返回文件列表' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '文件位置' })).toBeHidden();
  const reading = page.getByRole('region', { name: '文档文字预览' });
  await expect(reading).toContainText('调研目标');
  const span = await reading.boundingBox();
  expect(span && span.y).toBeLessThan(844);
  await page.screenshot({ path: info.outputPath('document-mobile.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: '在线修订', exact: true }).click();
  const editor = page.getByRole('form', { name: '网页编辑器' });
  await editor.getByRole('textbox', { name: /^正文/ }).nth(1).fill('记录本机界面验收。');
  await editor.getByRole('button', { name: '保存修订草稿', exact: true }).click();
  await expect(page.getByRole('list', { name: '送审步骤' }).getByText('核对并保存')).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('button', { name: '保存待审版本', exact: true })).toBeDisabled();
  await expect(page.getByRole('region', { name: '新版与审核' })).toContainText('当前版');
  await page.getByRole('checkbox', { name: /确认将/ }).check();
  await page.getByRole('button', { name: '保存待审版本', exact: true }).click();
  await expect(page.getByRole('list', { name: '送审步骤' }).getByText('建立审核记录')).toHaveAttribute('aria-current', 'step');
  await page.getByRole('button', { name: '建立审核记录', exact: true }).click();
  await page.getByRole('button', { name: '选择审核队友', exact: true }).click();
  await page.getByRole('combobox', { name: '审核队友', exact: true }).selectOption('22');
  await page.getByRole('button', { name: '请队友审核', exact: true }).click();
  await expect(page.getByRole('region', { name: '新版与审核' })).toContainText('待审核');
  await expect(page.getByRole('link', { name: '查看审核记录 #7' })).toHaveAttribute('href', '/repo/1/pulls/7?view=documents');
  await page.getByRole('region', { name: '新版与审核' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('document-review-mobile.png'), animations: 'disabled' });
});
