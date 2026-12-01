import { expect, test, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

async function useWikiFixture(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: 'gitea' } });
  });
}

test('opens Wiki from project tools, selects a page and reads its history', async ({ page }, info) => {
  await useWikiFixture(page);
  const commit = 'a'.repeat(40);
  const earlier = 'b'.repeat(40);
  const home = { name: 'Home', title: '小组手册', commitSha: commit };
  const guide = { name: '项目约定', title: '项目约定', commitSha: commit };
  const revision = 'c'.repeat(64);
  await page.route('**/api/portal/v1/repos/1/wiki/pages**', async route => {
    const endpoint = decodeURIComponent(new URL(route.request().url()).pathname).split('/wiki/pages')[1];
    if (!endpoint) return route.fulfill({ json: { available: true, complete: true, pages: [home, guide], revision, nonAtomic: true } });
    if (endpoint === '/项目约定/history') return route.fulfill({ json: { name: guide.name, currentCommitSha: commit, complete: true, commits: [{ sha: earlier, message: '建立协作约定' }], nonAtomic: true } });
    if (endpoint === `/项目约定/history/${earlier}`) return route.fulfill({ json: { ...guide, commitSha: earlier, body: '旧版工作流程', currentCommitSha: commit, wikiHeadSha: commit, revision, nonAtomic: true, historyRetained: true } });
    const selected = endpoint === '/Home' ? home : guide;
    return route.fulfill({ json: { page: { ...selected, body: `## ${selected === home ? '开始协作' : '提交与审核'}\n\n整理文档并送审。\n\n![流程图](https://example.invalid/tracker.png)` }, revision, nonAtomic: true, historyRetainedOnDelete: true } });
  });
  await page.goto('/repo/1');
  await page.getByLabel('更多项目功能', { exact: true }).first().click();
  await page.getByRole('link', { name: '项目 Wiki', exact: true }).click();
  await expect(page.getByRole('heading', { name: '开始协作' })).toBeVisible();
  await page.getByRole('link', { name: '项目约定', exact: true }).click();
  await expect(page.getByRole('heading', { name: '提交与审核' })).toBeVisible();
  await expect(page.getByRole('img', { name: '流程图' })).toHaveCount(0);
  await page.getByRole('button', { name: '查看历史' }).click();
  await page.getByRole('button', { name: /建立协作约定/ }).click();
  await expect(page.getByText('旧版工作流程')).toBeVisible();
  await page.screenshot({ path: info.outputPath('wiki-desktop.png'), fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('wiki-narrow-dark.png'), fullPage: true, animations: 'disabled' });
});

test('creates, edits after a conflict, restores and deletes using the observed revisions', async ({ page }, info) => {
  await useWikiFixture(page);
  const old = 'a'.repeat(40);
  const renamedContent = '队友已经修改';
  const name = 'Guide';
  let version = 1;
  let content = '';
  let exists = false;
  let writeCount = 0;
  const commit = () => `${version}`.repeat(40);
  const revision = () => `${version}`.repeat(64);
  const readPage = () => ({ page: { name, title: name, body: content, commitSha: commit() }, revision: revision(), nonAtomic: true, historyRetainedOnDelete: true });

  await page.route('**/api/portal/v1/repos/1/wiki/pages**', async route => {
    const request = route.request();
    const endpoint = new URL(request.url()).pathname.split('/wiki/pages')[1];
    if (request.method() === 'GET') {
      if (!endpoint) return route.fulfill({ json: { available: true, complete: true, pages: exists ? [{ name, title: name, commitSha: commit() }] : [], revision: revision(), nonAtomic: true } });
      if (endpoint === `/${name}/history`) return route.fulfill({ json: { name, currentCommitSha: commit(), complete: true, commits: [{ sha: old, message: '早期正文' }], nonAtomic: true } });
      if (endpoint === `/${name}/history/${old}`) return route.fulfill({ json: { name, title: name, commitSha: old, body: '恢复使用的正文', currentCommitSha: commit(), wikiHeadSha: commit(), revision: revision(), nonAtomic: true, historyRetained: true } });
      return route.fulfill({ json: readPage() });
    }
    const payload = request.postDataJSON();
    expect(request.headers()['x-csrf-token']).toBeTruthy();
    expect(payload).toMatchObject({ expectedRevision: revision(), confirm: true, nonAtomic: true });
    writeCount++;
    if (!endpoint) {
      expect(payload.name).toBe(name);
      exists = true; version++; content = payload.body;
      return route.fulfill({ status: 201, json: readPage() });
    }
    if (endpoint === `/${name}` && version === 2) {
      version++; content = renamedContent;
      return route.fulfill({ status: 409, json: { error: { code: 'WIKI_CHANGED', message: '页面已有新版本。' } } });
    }
    if (endpoint === `/${name}/history/restore`) {
      expect(payload).toMatchObject({ commitSha: old, confirmHistoryRetained: true });
      const baseSha = commit();
      version++; content = '恢复使用的正文';
      return route.fulfill({ json: { name, restoredFrom: old, baseSha, commitSha: commit(), treeSha: 'b'.repeat(40), nonAtomic: true, historyRetained: true } });
    }
    if (endpoint === `/${name}/delete`) {
      expect(payload.confirmHistoryRetained).toBe(true);
      exists = false; version++;
      return route.fulfill({ json: { name, deleted: true, nonAtomic: true, historyRetained: true } });
    }
    version++; content = payload.body;
    return route.fulfill({ json: readPage() });
  });

  await page.goto('/repo/1/wiki');
  await page.getByRole('button', { name: '新建页面' }).click();
  await page.getByLabel('页面名称').fill(name);
  const editor = page.getByLabel('Markdown 正文');
  await editor.fill('首次正文');
  await page.getByRole('checkbox', { name: '我确认创建此页面。' }).check();
  await page.getByRole('button', { name: '创建页面', exact: true }).click();
  await expect(page.getByText('首次正文')).toBeVisible();
  await page.getByRole('button', { name: '编辑正文' }).click();
  await editor.fill('我改过的正文');
  const confirmEdit = page.getByRole('checkbox', { name: '我确认保存这份正文为新版。' });
  await confirmEdit.check();
  const submitEdit = page.getByRole('button', { name: '保存新版', exact: true });
  await submitEdit.click();
  await expect(page.getByText('版本已变化，草稿已保留。')).toBeVisible();
  await expect(editor).toHaveValue('我改过的正文');
  await expect(submitEdit).toBeDisabled();
  await page.getByRole('button', { name: '重新读取并核对版本' }).click();
  await expect(page.getByRole('region', { name: '重新读取的正文' })).toBeVisible();
  await expect(page.getByText(renamedContent, { exact: true })).toBeVisible();
  await expect(editor).toHaveValue('我改过的正文');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('wiki-edit-after-conflict.png'), fullPage: true, animations: 'disabled' });
  await confirmEdit.check();
  await submitEdit.click();
  await expect(page.getByText('我改过的正文', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '查看历史' }).click();
  await page.getByRole('button', { name: /早期正文/ }).click();
  await page.getByRole('button', { name: '使用此历史版本' }).click();
  await page.getByRole('checkbox', { name: /把选中的历史正文保存为新版/ }).check();
  await page.getByRole('button', { name: '恢复为新版', exact: true }).click();
  await expect(page.getByText('已将历史正文恢复为新版。')).toBeVisible();
  await page.getByRole('button', { name: '关闭历史' }).click();
  await page.getByRole('button', { name: '删除页面' }).click();
  await page.getByRole('checkbox', { name: /删除当前页，保留已有提交历史/ }).check();
  await page.getByRole('button', { name: '删除当前页' }).click();
  await expect(page.getByText('项目还没有 Wiki 页面。')).toBeVisible();
  expect(writeCount).toBe(5);
});

test('an uncertain Wiki write blocks resubmission and can only be checked by reading', async ({ page }) => {
  await useWikiFixture(page);
  const commit = 'a'.repeat(40);
  const revision = 'b'.repeat(64);
  const home = { name: 'Home', title: '项目手册', commitSha: commit };
  let writes = 0;
  await page.route('**/api/portal/v1/repos/1/wiki/pages**', async route => {
    const request = route.request();
    if (request.method() === 'POST') {
      writes++;
      return route.fulfill({ status: 503, json: { error: { code: 'WIKI_WRITE_UNCERTAIN', message: '请核对原页面。' } } });
    }
    if (request.url().endsWith('/Home')) return route.fulfill({ json: { page: { ...home, body: '原始正文' }, revision, nonAtomic: true, historyRetainedOnDelete: true } });
    return route.fulfill({ json: { available: true, complete: true, pages: [home], revision, nonAtomic: true } });
  });
  await page.goto('/repo/1/wiki');
  await page.getByRole('button', { name: '编辑正文' }).click();
  const editor = page.getByLabel('Markdown 正文');
  await editor.fill('仍待核对的新版');
  await page.getByRole('checkbox', { name: /保存这份正文为新版/ }).check();
  const save = page.getByRole('button', { name: '保存新版', exact: true });
  await save.click();
  await expect(page.getByRole('heading', { name: '上次Wiki 修改结果待核对' })).toBeVisible();
  await expect(editor).toHaveValue('仍待核对的新版');
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: '核对原目标' }).click();
  await expect(page.getByText(/「项目手册」当前提交为/)).toBeVisible();
  expect(writes).toBe(1);
});
