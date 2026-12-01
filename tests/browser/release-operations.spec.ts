import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

const root = '/api/portal/v1/repos/1/releases/17', revision = 'c'.repeat(64);
const release = { id: 17, name: '版本说明', body: '换版说明', draft: false, prerelease: false,
  tag: { name: 'v1.1.0', objectSha: 'a'.repeat(40), commitSha: 'b'.repeat(40) }, author: { id: 1, login: 'lin', name: '林同学' } };
const content = Buffer.from([0, 13, 128, 255]), sha256 = createHash('sha256').update(content).digest('hex');
const asset = { id: 8, name: '说明 文件.bin', size: content.length, createdAt: '2026-12-01T10:00:00Z' };
const directory = (items = [asset]) => ({ items, complete: true, nonAtomic: true });
const bind = (page: Page, suffix: string, handler: Parameters<Page['route']>[1]) => page.route('**' + root + suffix, handler);
async function setup(page: Page, write = true) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: 'gitea' } });
  });
  await page.route('**/api/portal/v1/repos/1', async route => {
    const repo = await (await route.fetch()).json();
    await route.fulfill({ json: { ...repo, releasesEnabled: true, permissions: { ...repo.permissions, write } } });
  });
  await bind(page, '', route => route.fulfill({ json: release }));
  await bind(page, '/assets', route => route.fulfill({ json: directory() }));
  await page.goto('/repo/1/releases/17');
  await expect(page.getByRole('heading', { name: /版本说明/ })).toBeVisible();
}
const check = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true }).check();

test('read-only version renders attachments and downloads only verified bytes', async ({ page }, info) => {
  await setup(page, false);
  await expect(page.getByRole('button', { name: '编辑版本说明' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '上传附件' })).toHaveCount(0);
  const button = page.getByRole('button', { name: '下载 ' + asset.name });
  const disposition = 'attachment; filename="release-asset-8.bin"; filename*=UTF-8' + "''" + encodeURIComponent(asset.name);
  let integrity = false;
  await bind(page, '/assets/8/download', route => route.fulfill({ contentType: 'application/octet-stream', body: content, headers: {
    'Content-Disposition': disposition, 'X-Content-SHA256': integrity ? sha256 : '0'.repeat(64),
  } }));
  await button.click();
  await expect(page.getByRole('alert')).toContainText('下载内容与附件回执不一致');
  integrity = true;
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toBe(asset.name);
  const file = info.outputPath('download.bin');
  await download.saveAs(file);
  expect(await readFile(file)).toEqual(content);
});

test('uploads, renames and deletes an attachment after separate confirmations', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 850 });
  await setup(page);
  await appearance(page, 'dark');
  let items = [asset], uploaded = { ...asset, id: 9, name: '新增.bin' };
  await bind(page, '/assets', route => route.fulfill({ json: directory(items) }));
  await bind(page, '/assets/upload/manage', route => route.fulfill({ json: { ...directory(items), revision, maxBytes: 1048576 } }));
  await bind(page, '/assets/upload', route => {
    expect(route.request().postDataJSON()).toEqual({ expectedRevision: revision, confirm: true, nonAtomic: true, name: uploaded.name, contentBase64: content.toString('base64') });
    items = [...items, uploaded];
    return route.fulfill({ status: 201, json: { asset: uploaded, sha256, revision: 'd'.repeat(64), nonAtomic: true } });
  });
  await page.getByRole('button', { name: '上传附件', exact: true }).click();
  await page.getByLabel('选择附件').setInputFiles({ name: uploaded.name, mimeType: 'application/octet-stream', buffer: content });
  await check(page, '我已核对本次修改');
  await page.getByRole('button', { name: '确认上传附件' }).click();
  await expect(page.getByText('上传附件已完成。')).toBeVisible();
  await bind(page, '/assets/9/rename/manage', route => route.fulfill({ json: { asset: uploaded, revision, nonAtomic: true } }));
  await bind(page, '/assets/9/rename', route => {
    expect(route.request().postDataJSON().name).toBe('最终.bin');
    uploaded = { ...uploaded, name: '最终.bin' };
    items = [asset, uploaded];
    return route.fulfill({ json: { asset: uploaded, revision, nonAtomic: true } });
  });
  await page.getByRole('button', { name: '重命名 ' + uploaded.name }).click();
  await page.getByRole('textbox', { name: '附件名称' }).fill('最终.bin');
  await check(page, '我已核对本次修改');
  await page.getByRole('button', { name: '确认重命名附件' }).click();
  await expect(page.getByRole('button', { name: '下载 最终.bin' })).toBeVisible();
  await bind(page, '/assets/9/delete/manage', route => route.fulfill({ json: { asset: uploaded, revision, nonAtomic: true, irreversible: true } }));
  await bind(page, '/assets/9/delete', route => {
    expect(route.request().postDataJSON()).toEqual({ expectedRevision: revision, confirm: true, nonAtomic: true, irreversible: true });
    items = [asset];
    return route.fulfill({ json: { deleted: true, releaseId: 17, assetId: 9, irreversible: true, nonAtomic: true } });
  });
  await page.getByRole('button', { name: '删除 最终.bin' }).click();
  await expect(page.getByRole('button', { name: '确认删除附件' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('release-attachments-dark.png'), fullPage: true, animations: 'disabled' });
  await check(page, '我确认永久删除此附件');
  await page.getByRole('button', { name: '确认删除附件' }).click();
  await expect(page.getByText('删除附件已完成。')).toBeVisible();
  await expect(page.getByRole('button', { name: '下载 最终.bin' })).toHaveCount(0);
});

test('edits release text while retaining its tag and reviews ambiguous deletion after reload', async ({ page }) => {
  await setup(page);
  let item = release, removed = false, deletion = 0;
  const snap = () => ({ release: item, revision, assetCount: 1, nonAtomic: true, deletionRemovesAssets: true });
  await bind(page, '/management', route => route.fulfill({ json: snap() }));
  await bind(page, '', route => {
    if (route.request().method() === 'PATCH') {
      expect(route.request().postDataJSON()).toEqual({ expectedRevision: revision, confirm: true, nonAtomic: true, name: '新版名称', body: '更新后的说明', prerelease: false });
      item = { ...item, name: '新版名称', body: '更新后的说明' };
      return route.fulfill({ json: snap() });
    }
    return removed ? route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '版本不存在' } } }) : route.fulfill({ json: item });
  });
  await page.getByRole('button', { name: '编辑版本说明', exact: true }).click();
  await page.getByRole('textbox', { name: '版本名称' }).fill('新版名称');
  await page.getByRole('textbox', { name: '版本说明' }).fill('更新后的说明');
  await check(page, '我已核对本次修改');
  await page.getByRole('button', { name: '确认编辑版本说明' }).click();
  await expect(page.getByRole('heading', { name: /新版名称/ })).toBeVisible();
  await expect(page.getByText('更新后的说明', { exact: true })).toBeVisible();
  await bind(page, '/delete', route => {
    deletion++;
    expect(route.request().postDataJSON()).toEqual({ expectedRevision: revision, confirm: true, nonAtomic: true, confirmDeleteAssets: true });
    removed = true;
    return route.fulfill({ status: 503, json: { error: { code: 'RELEASE_MANAGE_UNCERTAIN', message: '请核对原版本' } } });
  });
  await page.getByRole('button', { name: '删除版本', exact: true }).click();
  await expect(page.getByText(/全部附件（当前 1 个）/)).toBeVisible();
  await check(page, '我确认永久删除版本及全部附件');
  await page.getByRole('button', { name: '确认删除版本' }).click();
  await expect(page.getByRole('heading', { name: '上次版本管理结果待核对' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '核对原目标' }).click();
  await expect(page.getByText(/原版本详情返回 404/)).toBeVisible();
  expect(deletion).toBe(1);
});
