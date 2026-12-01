import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

async function documentDemo(page: Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('luojia:display-mode:4', 'professional'));
  await page.getByRole('button', { name: '刘同学', exact: true }).click();
  await expect(page.getByRole('heading', { name: '社区阅读空间调研', level: 1 })).toBeVisible();
}

test('刘同学直接进入文件工作台，浏览三种文件并下载 Office 原件', async ({ page }) => {
  await documentDemo(page);
  await expect(page.getByRole('radio', { name: '文档协作', exact: true })).toBeChecked();
  await expect(page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '我的项目' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('radio', { name: '代码协作', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: '文档协作', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台' })).toBeVisible();
  await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '我的项目' }).click();
  await page.getByRole('link', { name: /社区阅读空间调研/ }).click();
  await expect(page.getByRole('heading', { name: '初步建议' })).toBeVisible();
  const word = page.waitForEvent('download');
  await page.getByRole('link', { name: '下载原件' }).click();
  expect((await word).suggestedFilename()).toMatch(/\.docx$/);

  await page.getByRole('button', { name: /访谈记录/ }).click();
  await expect(page.getByRole('heading', { name: '周末到访的家长' })).toBeVisible();
  await expect(page.getByRole('button', { name: '网页编辑', exact: true })).toHaveCount(0);
  const pdf = await page.request.get('/samples/documents/interview-v1.pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  await expect(page.getByRole('link', { name: '打开 PDF 原件' })).toBeVisible();

  await page.getByRole('button', { name: /课堂汇报/ }).click();
  await page.getByRole('button', { name: '下一张', exact: true }).click();
  await expect(page.getByRole('heading', { name: '从两处小改动开始' })).toBeVisible();
  const slides = page.waitForEvent('download');
  await page.getByRole('link', { name: '下载原件' }).click();
  expect((await slides).suggestedFilename()).toMatch(/\.pptx$/);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('Word 网页编辑保存真实原件，草稿可续编，送审后采用并保留旧版', async ({ page }) => {
  await documentDemo(page);
  const content = '为入口处增加大字标识，并请读者试用新版指引。';
  const corrected = '邀请三位读者试用新版指引，并记录完成时间。';
  const edit = page.getByRole('form', { name: '网页编辑器' });
  await page.getByRole('button', { name: '网页编辑', exact: true }).click();
  const paragraph = edit.getByRole('textbox', { name: /^正文/ }).nth(1);
  const old = await paragraph.inputValue();
  await paragraph.fill(content);
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: /访谈记录/ }).click();
  await expect(paragraph).toHaveValue(content);
  await edit.getByRole('button', { name: '保存新版' }).click();
  await expect(page.getByText('新版草稿', { exact: true })).toBeVisible();
  await expect(page.getByText(content, { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText(content, { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '打开新版草稿' }).click();
  await page.getByRole('button', { name: '继续编辑' }).click();
  await expect(paragraph).toHaveValue(content);
  await paragraph.fill(corrected);
  await edit.getByRole('button', { name: '保存新版' }).click();
  await expect(page.getByText(corrected, { exact: true })).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: '下载原件' }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe('社区阅读空间调研报告 第 3 版.docx');
  const parts = unzipSync(await readFile(await saved.path()));
  const source = unzipSync(await (await page.request.get('/samples/documents/report-v2.docx')).body());
  expect(strFromU8(parts['word/document.xml'])).toContain(corrected);
  expect(strFromU8(parts['word/document.xml'])).not.toContain(old);
  expect(parts['word/styles.xml']).toEqual(source['word/styles.xml']);

  await page.getByRole('button', { name: '提交审核', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '提交审核' });
  await dialog.getByLabel('修改说明').fill('补充现场测试方案');
  await dialog.getByRole('button', { name: '确认送审' }).click();
  await expect(page.getByText('补充现场测试方案', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '查看待审版' }).click();
  await expect(page.getByText(corrected, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '查看审核进度' }).click();
  await page.getByRole('button', { name: '模拟采用新版' }).click();
  await expect(page.getByText(corrected, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '版本历史' }).click();
  await expect(page.getByRole('button', { name: '打开第 2 版' })).toBeVisible();
});

test('PPT 按页编辑，只修改目标幻灯片，退回后可继续改', async ({ page }) => {
  await documentDemo(page);
  await page.getByRole('button', { name: /课堂汇报/ }).click();
  await page.getByRole('button', { name: '网页编辑', exact: true }).click();
  const edit = page.getByRole('form', { name: '网页编辑器' });
  await edit.getByRole('button', { name: '编辑下一页' }).click();
  await edit.getByRole('textbox', { name: /^标题/ }).fill('阅读空间两周试点');
  await edit.getByRole('textbox', { name: /^正文/ }).first().fill('第一个周末记录测试结果。');
  await edit.getByRole('button', { name: '保存新版' }).click();
  await page.getByRole('button', { name: '下一张', exact: true }).click();
  await expect(page.getByRole('heading', { name: '阅读空间两周试点' })).toBeVisible();
  await expect(page.getByText('第一个周末记录测试结果。', { exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: '下载原件' }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/\.pptx$/);
  const parts = unzipSync(await readFile(await saved.path()));
  const original = unzipSync(await (await page.request.get('/samples/documents/slides-v1.pptx')).body());
  expect(strFromU8(parts['ppt/slides/slide2.xml'])).toContain('阅读空间两周试点');
  expect(parts['ppt/slides/slide1.xml']).toEqual(original['ppt/slides/slide1.xml']);
  await page.getByRole('button', { name: '提交审核', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '提交审核' });
  await dialog.getByLabel('修改说明').fill('更新试点汇报');
  await dialog.getByRole('button', { name: '确认送审' }).click();
  await page.getByLabel('模拟审核意见').fill('请写明地点。');
  await page.getByRole('button', { name: '模拟退回修改' }).click();
  await page.getByRole('button', { name: '版本历史' }).click();
  await expect(page.getByText('审核意见 · 请写明地点。')).toBeVisible();
  await page.getByRole('button', { name: '打开第 2 版' }).click();
  await page.getByRole('button', { name: '网页编辑', exact: true }).click();
  await edit.getByRole('button', { name: '编辑下一页' }).click();
  await expect(edit.getByRole('textbox', { name: /^标题/ })).toHaveValue('阅读空间两周试点');
  await edit.getByRole('textbox', { name: /^正文/ }).first().fill('在社区一楼阅读区记录测试结果。');
  await edit.getByRole('button', { name: '保存新版' }).click();
  await page.getByRole('button', { name: '提交审核', exact: true }).click();
  await dialog.getByLabel('修改说明').fill('按意见补充试点地点');
  await dialog.getByRole('button', { name: '确认送审' }).click();
  await expect(page.getByText('按意见补充试点地点', { exact: true })).toBeVisible();
});

test('文档修订可退回后再送审，采用后保留旧版并跨刷新恢复', async ({ page }) => {
  await documentDemo(page);
  await page.getByRole('button', { name: '上传新版', exact: true }).click();
  const upload = page.getByRole('dialog', { name: '上传新版' });
  await upload.getByLabel('选择修改后的文件').setInputFiles({ name: '错格式.docx', mimeType: 'text/plain', buffer: Buffer.from('not a docx') });
  await upload.getByLabel('修改说明').fill('测试不匹配的文件内容');
  await upload.getByRole('button', { name: '保存并送审' }).click();
  await expect(upload.getByRole('alert')).toContainText('文件内容与 Office 格式不符');
  const file = await page.request.get('/samples/documents/report-revised.docx');
  await upload.getByLabel('选择修改后的文件').setInputFiles({ name: '报告修订稿.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await file.body() });
  await upload.getByLabel('修改说明').fill('补充访谈日期');
  await upload.getByRole('button', { name: '保存并送审' }).click();
  await expect(page.getByRole('heading', { name: '小组审核', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '模拟退回修改' })).toBeDisabled();
  await page.getByLabel('模拟审核意见').fill('请说明如何验证阅读指引是否有效。');
  await page.getByRole('button', { name: '模拟退回修改' }).click();
  await page.getByRole('button', { name: '版本历史' }).click();
  await expect(page.getByText('审核意见 · 请说明如何验证阅读指引是否有效。')).toBeVisible();
  await page.getByRole('button', { name: '上传新版' }).click();
  await upload.getByRole('button', { name: '使用报告修订稿示例' }).click();
  await upload.getByRole('button', { name: '保存并送审' }).click();
  await page.getByRole('button', { name: '查看待审版' }).click();
  await expect(page.getByText(/两周后再次走访/)).toBeVisible();
  await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '小组审核' }).click();
  await page.getByRole('link', { name: /课程项目审核/ }).click();
  await page.getByRole('button', { name: '模拟采用新版' }).click();
  await expect(page.getByRole('status')).toContainText('新版已采用');
  await page.reload();
  await expect(page.getByText(/两周后再次走访/)).toBeVisible();
  await page.getByRole('button', { name: '版本历史' }).click();
  await page.getByRole('button', { name: '打开第 2 版' }).click();
  await expect(page.getByText(/在入口附近预留安静阅读区/)).toBeVisible();
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(page.getByRole('button', { name: '刘同学', exact: true })).toBeVisible();
});
