import { test, expect, type Page } from '@playwright/test';

async function openIssue(page: Page) {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
  await page.goto('/repo/1/issues/new');
  await page.getByLabel('标题', { exact: true }).fill(`discussion-gate-${Date.now()}`);
  await page.getByRole('button', { name: '提交 Issue', exact: true }).click();
  await page.waitForURL(/\/issues\/\d+$/);
  await expect(page.getByText('暂无评论，来分享你的想法。', { exact: true })).toBeVisible();
  return new URL(page.url()).pathname.replace('/repo/', '/api/portal/v1/repos/');
}
const close = (page: Page) => page.getByRole('button', { name: '关闭 Issue', exact: true });
const draft = (page: Page) => page.getByRole('textbox', { name: '评论内容', exact: true });
const submit = (page: Page) => page.getByRole('button', { name: '发表评论', exact: true });

test('comment and close share a gate through delayed POST and reconciliation reads', async ({ page }) => {
  const path = await openIssue(page);
  let releasePost!: () => void, releaseRead!: () => void, posted = false, posts = 0, patches = 0;
  const post = new Promise<void>(resolve => releasePost = resolve), read = new Promise<void>(resolve => releaseRead = resolve);
  await page.route(`**${path}**`, async route => {
    const request = route.request();
    if (request.method() === 'POST') { posts++; await post; const response = await route.fetch(); posted = true; await route.fulfill({ response }); }
    else if (request.method() === 'GET' && posted) { await read; await route.continue(); }
    else { if (request.method() === 'PATCH') patches++; await route.continue(); }
  });
  try {
    await draft(page).fill('一条评论，只提交一次'); await submit(page).click();
    await expect(close(page)).toBeDisabled(); await expect(draft(page)).toHaveValue('一条评论，只提交一次');
    await expect(page.getByText('暂无评论，来分享你的想法。', { exact: true })).toHaveCount(0);
    releasePost(); await expect(page.getByText('正在同步讨论和评论，请稍候…', { exact: true })).toBeVisible();
    await expect(close(page)).toBeDisabled(); await expect(draft(page)).toHaveValue('一条评论，只提交一次');
    expect(patches).toBe(0); releaseRead();
    await expect(page.locator('.collab-comments')).toContainText('一条评论，只提交一次');
    await expect(draft(page)).toHaveValue(''); await expect(close(page)).toBeEnabled();
    await close(page).click(); await expect(page.getByRole('button', { name: '重新打开 Issue', exact: true })).toBeEnabled();
    expect(posts).toBe(1); expect(patches).toBe(1);
  } finally { releasePost(); releaseRead(); }
});

test('acknowledged comment with failed refresh preserves draft and recovers with reads only', async ({ page }) => {
  const path = await openIssue(page); let posted = false, fail = true, posts = 0;
  await page.route(`**${path}**`, async route => {
    if (route.request().method() === 'POST') { posts++; const response = await route.fetch(); posted = true; await route.fulfill({ response }); }
    else if (route.request().method() === 'GET' && posted && fail) await route.fulfill({ status: 503, json: { error: { code: 'UPSTREAM_UNAVAILABLE', message: '刷新暂不可用' } } });
    else await route.continue();
  });
  await draft(page).fill('保留到确认成功'); await submit(page).click();
  await expect(page.getByRole('alert').filter({ hasText: '操作已有提交回执' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /discussion-gate-/ })).toHaveCount(0);
  fail = false; await page.getByRole('button', { name: '重新读取并核对状态', exact: true }).click();
  await expect(page.locator('.collab-comments')).toContainText('保留到确认成功');
  await expect(draft(page)).toHaveValue(''); await expect(close(page)).toBeEnabled(); expect(posts).toBe(1);
});

test('409 keeps draft, prevents close and never retries the write automatically', async ({ page }) => {
  const path = await openIssue(page); let posts = 0;
  await page.route(`**${path}/comments`, async route => {
    if (route.request().method() === 'POST') { posts++; await route.fulfill({ status: 409, json: { error: { code: 'STATE_CHANGED', message: '版本已变化，请重新读取' } } }); }
    else await route.continue();
  });
  await draft(page).fill('409 后保留'); await submit(page).click(); await expect(close(page)).toBeDisabled();
  await expect(draft(page)).toHaveValue('409 后保留');
  await page.getByRole('button', { name: '重新读取并核对状态', exact: true }).click();
  await expect(close(page)).toBeEnabled(); await expect(draft(page)).toHaveValue('409 后保留'); expect(posts).toBe(1);
});

test('unknown transport result requires acknowledgement and only re-reads records', async ({ page }) => {
  const path = await openIssue(page); let posts = 0;
  await page.route(`**${path}/comments`, async route => { posts++; await route.abort('failed'); });
  await draft(page).fill('结果未知，不重复发送'); await submit(page).click();
  const recover = page.getByRole('button', { name: '重新读取并核对状态', exact: true });
  await expect(recover).toBeDisabled(); await expect(close(page)).toBeDisabled();
  await page.getByRole('checkbox', { name: '我已核对讨论记录，确认继续核对下一步', exact: true }).check();
  await recover.click(); await expect(close(page)).toBeEnabled();
  await expect(draft(page)).toHaveValue('结果未知，不重复发送'); expect(posts).toBe(1);
});
