import { expect, test, type Page } from '@playwright/test';
import type { MeResponse, PullRequest } from '../../shared/contracts';

async function demo(page: Page, name = '进入示例工作台') {
  await page.goto('/');
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('radio', { name: '文档协作', exact: true })).toBeVisible();
}

test('两种工作台共用必填校验、仓库收藏与提交对比', async ({ page }) => {
  await demo(page);
  await page.goto('/projects/new');
  await page.getByRole('textbox', { name: '项目名称', exact: true }).fill('rubric-license-demo');
  await page.getByRole('button', { name: '创建项目', exact: true }).click();
  await expect(page.getByRole('alert').getByText(/请填写项目说明/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: '项目说明' })).toBeFocused();
  await page.getByRole('textbox', { name: '项目说明' }).fill('本地建库校验');
  await page.getByRole('combobox', { name: /开源许可证/ }).selectOption('MIT');
  const submitted = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname.endsWith('/v1/repos'));
  await page.getByRole('button', { name: '创建项目', exact: true }).click();
  expect((await submitted).postDataJSON()).toMatchObject({ description: '本地建库校验', license: 'MIT' });
  await expect(page).toHaveURL(/\/repo\/\d+$/);
  await page.goto('/repo/1');
  const star = page.getByRole('button', { name: /^取消收藏项目/ });
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  const count = Number((await star.locator('.repository-star-count').textContent())?.replace('·', '').trim());
  await star.click();
  await expect(page.getByRole('button', { name: /^收藏项目/ }).locator('.repository-star-count')).toHaveText(`· ${count - 1}`);
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.getByRole('button', { name: /^收藏项目/ }).click();
  await expect(page.getByRole('button', { name: /^取消收藏项目/ }).locator('.repository-star-count')).toHaveText(`· ${count}`);
  await page.getByRole('link', { name: '对比提交', exact: true }).click();
  await page.getByRole('combobox', { name: '历史分支' }).selectOption('develop');
  const commits = page.getByRole('checkbox', { name: /^选择提交/ });
  await expect(commits).toHaveCount(2);
  await commits.nth(1).check();
  await commits.nth(0).check();
  await page.getByRole('button', { name: '查看所选差异' }).click();
  await expect(page.getByRole('region', { name: '提交差异结果' })).toContainText('diff --git');
  const original = new URL(page.url()).searchParams.get('from');
  await page.getByRole('button', { name: '交换对比方向' }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('to')).toBe(original);
});

test('语言筛选写入 URL 并可与搜索组合', async ({ page }) => {
  await demo(page);
  await page.goto('/explore');
  await page.getByRole('combobox', { name: '按编程语言筛选' }).selectOption('Python');
  await expect(page).toHaveURL(/language=Python/);
  await expect(page.locator('.repo-grid .repository-card')).not.toHaveCount(0);
  await expect.poll(() => page.locator('.repo-grid .language').allTextContents()).toEqual(expect.arrayContaining(['Python']));
  await page.getByRole('searchbox', { name: '搜索项目名称', exact: true }).fill('无匹配的校内测试词');
  await expect(page.getByText('没有找到匹配的项目')).toBeVisible();
  await expect(page).toHaveURL(/language=Python/);
});

test('修改意见保留在原审核，新版出现后可留下复审说明', async ({ browser, page }) => {
  await demo(page);
  const request = await page.evaluate(async () => {
    const me: MeResponse = await fetch('/api/portal/v1/me').then(response => response.json());
    const response = await fetch('/api/portal/v1/repos/1/pulls', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken },
      body: JSON.stringify({ title: '调整课程调研说明', body: '补充课程小组调研方法', base: 'main', head: 'develop' }),
    });
    if (!response.ok) throw Error('无法初始化本机审核示例');
    return await response.json() as PullRequest;
  });
  const path = '/repo/1/pulls/' + request.number;
  const baseURL = new URL(page.url()).origin;
  const reviewer = await browser.newPage({ baseURL });
  try {
    await demo(reviewer, '周老师');
    await reviewer.goto(path);
    await reviewer.getByRole('combobox', { name: '审核结论' }).selectOption('REQUEST_CHANGES');
    await expect(reviewer.getByRole('button', { name: '提交审核', exact: true })).toBeDisabled();
    await reviewer.getByRole('textbox', { name: '审核说明' }).fill('请补上访谈日期，并把图例改成中文。');
    await reviewer.getByRole('button', { name: '提交审核', exact: true }).click();
    await expect(reviewer.getByRole('region', { name: '审核进度' })).toContainText('需要修改');
  } finally { await reviewer.close(); }

  await page.goto(path);
  const progress = page.getByRole('region', { name: '审核进度' });
  await expect(progress).toContainText('最新修改意见 · 周老师');
  await expect(progress).toContainText('请补上访谈日期，并把图例改成中文。');
  const revisedSha = '9'.repeat(40);
  // The demo API does not write Git branches. Model an observed new head and
  // keep the real local discussion write and review records for this test.
  await page.route('**/api/portal/v1/repos/1/pulls/' + request.number, async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), headSha: revisedSha } });
  });
  await page.getByRole('button', { name: '刷新审核进度' }).click();
  await expect(progress).toContainText('新版等待复审');
  await expect(progress).toContainText('早期版本');
  await progress.getByRole('button', { name: '提交复审说明' }).click();
  await expect(progress.getByRole('button', { name: '已留下复审说明' })).toBeDisabled();
  await page.reload();
  await expect(progress.getByRole('button', { name: '已留下复审说明' })).toBeDisabled();
  await expect(progress.getByRole('list', { name: '审核时间线' })).toContainText('提交复审说明 · 林同学');
});
