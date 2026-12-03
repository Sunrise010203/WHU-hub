import { test, expect } from '@playwright/test';

test('the two workspaces change home and navigation without losing the open file', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  const navigation = page.getByRole('navigation', { name: '主要导航' });
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  await expect(navigation.getByRole('link', { name: '小组审核', exact: true })).toBeVisible();
  await expect(navigation.getByRole('link', { name: '静态网站', exact: true })).toHaveCount(0);
  await page.locator('.doc-desk-list').getByRole('link', { name: /digital-humanities/ }).click();
  await expect(page.getByLabel('课程报告.txt 文件内容')).toBeVisible();
  await navigation.getByRole('link', { name: '工作台', exact: true }).click();
  await page.locator('.doc-desk-recent').getByRole('link', { name: /课程报告\.txt/ }).click();
  const document = page.getByLabel('课程报告.txt 文件内容');
  await expect(document).toBeVisible();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(navigation.getByRole('link', { name: '审核队列', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/repo\/4\?.*path=/);
  await expect(document).toBeVisible();
  await expect(page.getByRole('separator', { name: '调整代码目录宽度' })).toBeVisible();
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  await expect(page.locator('.doc-desk-recent')).toHaveCount(0);
});

test('demo report moves through group queue, teammate review and adoption with original preserved', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台' })).toBeVisible();
  const identity = await (await page.request.get('/api/portal/v1/me')).json();
  const response = await page.request.post('/api/portal/v1/repos/4/pulls', {
    headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': identity.csrfToken },
    data: { title: '课程报告：补充资料归档建议', body: '请核对末段。', base: 'main', head: 'develop' },
  });
  expect(response.status()).toBe(200);
  const pull = await response.json();
  await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '小组审核', exact: true }).click();
  await page.getByRole('link', { name: /课程报告：补充资料归档建议/ }).click();
  await expect(page.getByText('这次修改仍在审核中，尚未替换当前版本。')).toBeVisible();
  await expect(page.getByLabel('PR 文件差异')).toBeHidden();
  await expect(page.getByRole('button', { name: '确认采用新版', exact: true })).toBeVisible();
  const reviewer = await browser.newContext();
  try {
    const colleague = await reviewer.newPage();
    await colleague.goto(new URL('/', page.url()).href);
    await colleague.getByRole('button', { name: '周老师', exact: true }).click();
    await expect(colleague.getByRole('heading', { name: '文档工作台' })).toBeVisible();
    await colleague.goto(page.url());
    await colleague.getByLabel('审核结论').selectOption('APPROVED');
    await colleague.getByLabel('审核说明', { exact: true }).fill('建议可以采用。');
    await colleague.getByRole('button', { name: '提交审核', exact: true }).click();
    await expect(colleague.getByText('建议可以采用。', { exact: true })).toBeVisible();
  } finally { await reviewer.close(); }
  await page.reload();
  await expect(page.getByText('建议可以采用。', { exact: true })).toBeVisible();
  const adopt = page.getByRole('button', { name: '确认采用新版', exact: true });
  await expect(adopt).toBeDisabled();
  await page.getByLabel('我已核对修改和审核意见，确认采用新版').check();
  await adopt.click();
  await expect(page.getByRole('region', { name: '审核进度' }).getByText('这次修改已采用，仍可从项目版本查看旧文件。')).toBeVisible();
  await page.getByRole('navigation', { name: '项目导航' }).getByRole('link', { name: '文件', exact: true }).click();
  await expect(page.getByLabel('课程报告.txt 文件内容')).toContainText('新增建议');
  await page.getByRole('link', { name: '查看项目版本' }).click();
  await page.getByRole('link', { name: /报告定稿：补充访谈结果/ }).click();
  await expect(page.getByLabel('课程报告.txt 文件内容')).not.toContainText('新增建议');
  await expect(page.getByRole('link', { name: '下载文件', exact: true })).toBeVisible();
  expect(pull.baseSha).not.toBe(pull.headSha);
});
