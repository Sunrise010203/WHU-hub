import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Transport fixtures exercise frontend states only. Real Git/OAuth evidence is
// produced separately by verify-collaboration --a04-ui.
async function login(page: Page, light = false) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  const { items } = await (await page.request.get('/api/portal/v1/repos?scope=mine&limit=6')).json();
  const repo = items.find((item: any) => item.permissions.admin && !item.empty);
  await page.getByRole('radio', { name: light ? '文档协作' : '代码协作', exact: true }).click();
  return repo;
}
async function realModeFixture(page: Page) {
  await page.route('**/api/portal/v1/me', async route => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ json: { ...body, mode: 'gitea' } });
  });
}
async function enableWebWrite(page: Page) {
  await page.route('**/api/portal/v1/me', async route => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ json: { ...body, mode: 'gitea', collaborationFeatures: { ...body.collaborationFeatures, webWrite: true } } });
  });
}
async function draft(page: Page, path = 'a04.txt', content = 'hello\n') {
  await page.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await page.getByLabel('文件路径 1', { exact: true }).fill(path);
  await page.getByLabel('文件内容 1', { exact: true }).fill(content);
  await page.getByLabel('提交说明', { exact: true }).fill('A04 browser fixture');
  await page.getByRole('button', { name: '核对文件差异' }).click();
  await expect(page.getByRole('heading', { name: '提交前核对' })).toBeVisible();
}
const confirm = (page: Page) => page.getByRole('checkbox', { name: /我已核对以上/ });

test('ZIP files preview before a single confirmed initial commit', async ({ page }) => {
  const repo = await login(page);
  await enableWebWrite(page);
  await page.route(`**/api/portal/v1/repos/${repo.id}`, async route => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ json: { ...body, empty: true } });
  });
  await page.route(`**/api/portal/v1/repos/${repo.id}/zip-preview`, route => route.fulfill({
    json: { files: [{ path: 'src/examples/first.py', text: 'print(1)\n', bytes: 9 }, { path: 'README.md', text: 'start\n', bytes: 6 }] },
  }));
  let commits = 0;
  await page.route(`**/api/portal/v1/repos/${repo.id}/changes/initial`, route => {
    commits++;
    const input = route.request().postDataJSON();
    expect(input.confirm).toBe(true);
    expect(input.baseSha).toBe('0'.repeat(40));
    expect(input.files.map((file: { path: string }) => file.path)).toEqual(['src/examples/first.py', 'README.md']);
    return route.fulfill({ status: 201, json: { branch: input.baseBranch, baseSha: input.baseSha, commitSha: 'b'.repeat(40), files: input.files } });
  });
  await page.goto(`/repo/${repo.id}/upload?view=code`);
  await page.getByLabel('选择 ZIP 压缩包', { exact: true }).setInputFiles({ name: 'sources.zip', mimeType: 'application/zip', buffer: Buffer.from('transport fixture') });
  await expect(page.getByLabel('文件路径 1', { exact: true })).toHaveValue('src/examples/first.py');
  await page.getByLabel('提交说明', { exact: true }).fill('Initialize from ZIP');
  await page.getByRole('button', { name: '核对文件差异' }).click();
  await expect(page.getByLabel('src/examples/first.py 修改差异')).toContainText('print(1)');
  expect(commits).toBe(0);
  await confirm(page).check();
  await page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true }).click();
  await expect.poll(() => commits).toBe(1);
});

test('online editing binds the displayed SHA, keeps a stale draft and hides editing on fixed links', async ({ page }) => {
  const repo = await login(page);
  await enableWebWrite(page);
  const tree = await (await page.request.get(`/api/portal/v1/repos/${repo.id}/tree?ref=${encodeURIComponent(repo.defaultBranch)}`)).json();
  const path = tree.entries.find((entry: { type: string; name: string }) => entry.type === 'file' && entry.name === 'README.md').path;
  await page.route(`**/api/portal/v1/repos/${repo.id}/changes/branch`, route => {
    const input = route.request().postDataJSON();
    expect(input.baseBranch).toBe(repo.defaultBranch);
    expect(input.baseSha).toBe(tree.commitSha);
    expect(input.files[0]).toEqual({ operation: 'update', path, content: 'Keep edited draft\n' });
    return route.fulfill({ status: 409, json: { error: { code: 'STALE_BASE', message: '基线版本已变化' } } });
  });
  await page.goto(`/repo/${repo.id}?${new URLSearchParams({ view: 'code', path })}`);
  await page.getByRole('button', { name: '在线编辑', exact: true }).click();
  await page.getByLabel('文件内容', { exact: true }).fill('Keep edited draft\n');
  await page.getByRole('button', { name: '保存并提交', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('草稿已保留');
  await expect(page.getByLabel('文件内容', { exact: true })).toHaveValue('Keep edited draft\n');
  await page.goto(`/repo/${repo.id}?${new URLSearchParams({ view: 'code', path, ref: tree.commitSha })}`);
  await expect(page.getByRole('button', { name: '在线编辑', exact: true })).toHaveCount(0);
});

test('light upload hint follows the prepared stage without exposing acceptance notes', async ({ page }) => {
  const repo = await login(page, true); await page.goto(`/repo/${repo.id}/upload`);
  await page.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await page.getByLabel('文件路径 1', { exact: true }).fill('stage-hint.txt');
  await page.getByLabel('文件内容 1', { exact: true }).fill('本机示例文件');
  await expect(page.locator('.upload-next-hint')).toContainText('点击“核对文件差异”');
  await page.getByLabel('提交说明', { exact: true }).fill('检查阶段提示');
  await page.getByRole('button', { name: '核对文件差异', exact: true }).click();
  await expect(page.getByRole('heading', { name: '提交前核对', exact: true })).toBeVisible();
  await expect(page.locator('.upload-next-hint')).toHaveText('请确认目标版本、文件差异和提交说明，再勾选确认。');
  await expect(page.locator('.upload-drawer')).not.toContainText('本机 Gitea 验收');
  await expect(page.locator('.upload-drawer')).not.toContainText('。。');
  await page.getByLabel('文件内容 1', { exact: true }).fill('修改后重新核对');
  await expect(page.locator('.upload-next-hint')).toContainText('点击“核对文件差异”');
});

for (const light of [true, false]) test(`${light ? 'light' : 'professional'} drawer closes on outside click, animates out and preserves the prepared draft`, async ({ page }) => {
  await page.clock.install();
  const repo = await login(page, light);
  await page.goto(`/repo/${repo.id}/upload`); await draft(page);
  const overlay = page.locator('.upload-overlay'), dialog = page.getByRole('dialog', { name: '上传与网页修改' });
  await expect(overlay).toHaveAttribute('data-state', 'open');
  await page.getByRole('heading', { name: '上传与网页修改', exact: true }).click();
  await expect(dialog).toBeVisible();
  // Starting a selection inside and releasing on the backdrop must not dismiss.
  const box = (await dialog.boundingBox())!;
  await page.mouse.move(box.x + 80, 100); await page.mouse.down(); await page.mouse.move(20, 100); await page.mouse.up();
  await expect(overlay).toHaveAttribute('data-state', 'open');
  // Inspect the retained exit state independently of host scheduling.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5000);
  await page.mouse.click(20, 100);
  await expect(overlay).toHaveAttribute('data-state', 'closed');
  expect(await page.locator('#root').evaluate(e => (e as HTMLElement).inert)).toBe(true);
  await page.clock.resume();
  await expect(dialog).toHaveCount(0);
  expect(await page.locator('#root').evaluate(e => (e as HTMLElement).inert)).toBe(false);
  await page.getByRole('button', { name: '继续编辑文件' }).click();
  await expect(page.getByLabel('文件内容 1', { exact: true })).toHaveValue('hello\n');
  await expect(page.getByLabel('提交说明', { exact: true })).toHaveValue('A04 browser fixture');
  await expect(page.getByRole('heading', { name: '提交前核对' })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: '继续编辑文件' })).toBeFocused();
});

test('busy upload preparation rejects outside dismissal; reduced motion closes without a slide', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const repo = await login(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/repos/${repo.id}/tree?*`, async route => { await held; await route.continue(); });
  await page.goto(`/repo/${repo.id}/upload`);
  await page.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await page.getByLabel('文件路径 1', { exact: true }).fill('motion.txt');
  await page.getByLabel('文件内容 1', { exact: true }).fill('keep draft');
  await page.getByRole('button', { name: '核对文件差异' }).click();
  const close = page.getByRole('button', { name: '收起上传面板' });
  await expect(close).toBeDisabled();
  await page.mouse.click(20, 100); await page.keyboard.press('Escape');
  await expect(page.locator('.upload-overlay')).toHaveAttribute('data-state', 'open');
  release(); await expect(close).toBeEnabled();
  expect(await page.locator('.upload-drawer').evaluate(e => Math.max(...getComputedStyle(e).transitionDuration.split(',').map(parseFloat)))).toBeLessThan(.001);
  await page.mouse.click(20, 100);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('sample previews without writes and retains draft when the display mode changes', async ({ page }) => {
  const repo = await login(page);
  let writes = 0;
  page.on('request', request => { if (request.method() === 'POST' && /\/(changes(?:\/default-branch)?|auto-pr)$/.test(request.url())) writes++; });
  await page.goto(`/repo/${repo.id}/upload`);
  await draft(page);
  await confirm(page).check();
  await expect(page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true })).toBeDisabled();
  await expect(page.getByLabel('a04.txt 修改差异')).toContainText('+hello');
  await expect(page.locator('.upload-diff > .added')).toHaveCount(1);
  await page.getByRole('button', { name: '收起上传面板' }).click();
  await page.getByRole('radio', { name: '文档协作' }).click();
  await page.getByRole('button', { name: '继续编辑文件' }).click();
  await expect(page.getByLabel('文件内容 1')).toHaveValue('hello\n');
  await expect(page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true })).toBeDisabled();
  expect(writes).toBe(0);
});

test('file picker reports binary, oversized and cache files', async ({ page }) => {
  const repo = await login(page);
  await page.goto(`/repo/${repo.id}/upload`);
  await page.getByLabel('选择上传文件', { exact: true }).setInputFiles([
    { name: '.DS_Store', mimeType: 'application/octet-stream', buffer: Buffer.from('cache') },
    { name: 'binary.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([0xff, 0x00]) },
    { name: 'large.txt', mimeType: 'text/plain', buffer: Buffer.alloc(49 * 1024, 97) },
    { name: 'valid.txt', mimeType: 'text/plain', buffer: Buffer.from('UTF8 你好') },
  ]);
  await expect(page.getByLabel('文件路径 1')).toHaveValue('valid.txt');
  await expect(page.locator('.upload-notes')).toContainText('已跳过缓存');
  await expect(page.locator('.upload-notes')).toContainText('不是 UTF-8 文本');
  await expect(page.locator('.upload-notes')).toContainText('超过 48 KiB');
});

test('professional submits once to the default branch without creating a review branch', async ({ page }) => {
  const repo = await login(page); await realModeFixture(page);
  let payload: any, count = 0, csrf = '';
  await page.route(`**/repos/${repo.id}/changes/default-branch`, async route => {
    count++; payload = route.request().postDataJSON(); csrf = route.request().headers()['x-csrf-token'];
    await route.fulfill({ json: { branch: payload.baseBranch, baseSha: payload.baseSha, commitSha: 'a'.repeat(40), files: payload.files.map(({ operation, path }: any) => ({ operation, path })) } });
  });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page); await confirm(page).check();
  await page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: '提交已完成' })).toBeVisible();
  expect(count).toBe(1); expect(csrf).toBeTruthy(); expect(payload.baseSha).toMatch(/^[a-f0-9]{40}$/); expect(payload.baseBranch).toBe(repo.defaultBranch); expect(payload.newBranch).toBeUndefined(); expect(payload.confirm).toBe(true);
  expect(payload.files).toEqual([{ operation: 'create', path: 'a04.txt', content: 'hello\n' }]);
  await expect(page.getByRole('link', { name: '在文档协作查看' })).toHaveAttribute('href', /view=documents/);
});

test('a stale baseline requires explicit refresh and another confirmation', async ({ page }) => {
  const repo = await login(page); await realModeFixture(page);
  let count = 0;
  await page.route(`**/repos/${repo.id}/changes/default-branch`, route => { count++; return route.fulfill({ status: 409, json: { error: { code: 'STALE_BASE', message: '基线已变化' } } }); });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page); await confirm(page).check();
  await page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true }).click();
  await expect(page.getByRole('button', { name: '读取最新版本并重新核对' })).toBeVisible();
  await expect(page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '读取最新版本并重新核对' }).click();
  await expect(confirm(page)).not.toBeChecked();
  expect(count).toBe(1);
});

test('unknown write remains locked after reload; reconciliation is read-only', async ({ page }) => {
  const repo = await login(page); await realModeFixture(page);
  let count = 0;
  await page.route(`**/repos/${repo.id}/changes/default-branch`, route => { count++; return route.fulfill({ status: 503, json: { error: { code: 'WRITE_OUTCOME_UNKNOWN', message: '回执丢失' } } }); });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page); await confirm(page).check();
  await page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: '上次操作的结果待核对' })).toBeVisible();
  page.on('dialog', dialog => dialog.accept()); await page.reload();
  await expect(page.getByRole('heading', { name: '上次操作的结果待核对' })).toBeVisible();
  await page.getByRole('button', { name: '核对原目标状态' }).click();
  await expect(page.getByLabel('选择上传文件', { exact: true })).toBeDisabled();
  expect(count).toBe(1);
});

test('light capability gate prevents an unsafe append', async ({ page }) => {
  const repo = await login(page, true); await realModeFixture(page);
  await page.route(`**/repos/${repo.id}/auto-pr`, async route => {
    expect(route.request().method()).toBe('GET');
    const tree = await (await page.request.get(`/api/portal/v1/repos/${repo.id}/tree?ref=main&path=`)).json();
    await route.fulfill({ json: { state: 'open', branch: 'auto-pr/lin', draftSha: tree.commitSha, appendSupported: false, pull: { number: 8, merged: false } } });
  });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page); await confirm(page).check();
  await expect(page.getByText(/当前环境不支持安全追加/)).toBeVisible();
  await expect(page.getByRole('button', { name: '上传文件并提交审核' })).toBeDisabled();
});

test('mobile drawer stays opaque, within viewport and traps focus', async ({ page }) => {
  const repo = await login(page); await page.setViewportSize({ width: 375, height: 844 });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(await page.locator('.upload-drawer').evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(248, 250, 252)');
  await page.getByRole('button', { name: '收起上传面板' }).focus();
  await page.keyboard.press('Shift+Tab');
  expect(await page.getByRole('dialog').evaluate(e => e.contains(document.activeElement))).toBe(true);
});

test('remote content conflict requires a per-file decision and fresh confirmation', async ({ page }) => {
  const repo = await login(page); await realModeFixture(page);
  let advanced = false, posts = 0, sent: any;
  await page.route(`**/repos/${repo.id}/tree?*`, route => route.fulfill({ json: { commitSha: (advanced ? '2' : '1').repeat(40), ref: 'main', path: '', branches: ['main'], entries: [{ path: 'a04.txt', name: 'a04.txt', type: 'file', size: 10 }] } }));
  await page.route(`**/repos/${repo.id}/fixed-tree?*`, route => { const commitSha = (advanced ? '2' : '1').repeat(40); expect(new URL(route.request().url()).searchParams.get('commit')).toBe(commitSha); return route.fulfill({ json: { commitSha, complete: true, entries: [{ path: 'a04.txt', name: 'a04.txt', type: 'file', size: 10 }] } }); });
  await page.route(`**/repos/${repo.id}/file?*`, route => route.fulfill({ json: { commitSha: (advanced ? '2' : '1').repeat(40), path: 'a04.txt', name: 'a04.txt', content: advanced ? 'remote edit\n' : 'old\n', size: 12, language: 'text', binary: false, truncated: false, downloadUrl: '' } }));
  await page.route(`**/repos/${repo.id}/changes/default-branch`, route => {
    posts++; sent = route.request().postDataJSON();
    if (!advanced) { advanced = true; return route.fulfill({ status: 409, json: { error: { code: 'STALE_BASE', message: '主分支有新提交' } } }); }
    return route.fulfill({ json: { branch: sent.baseBranch, baseSha: sent.baseSha, commitSha: '3'.repeat(40), files: sent.files.map(({ operation, path }: any) => ({ operation, path })) } });
  });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page, 'a04.txt', 'my edit\n'); await confirm(page).check();
  await page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true }).click();
  await page.getByRole('button', { name: '读取最新版本并重新核对' }).click();
  await expect(page.locator('.upload-conflict')).toBeVisible();
  await expect(page.getByLabel('a04.txt 修改差异')).toContainText('remote edit');
  await expect(confirm(page)).toBeDisabled();
  expect(posts).toBe(1);
  await page.getByRole('button', { name: '采用本次上传', exact: true }).click();
  await expect(confirm(page)).not.toBeChecked(); await confirm(page).check();
  await page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true }).click();
  await expect(page.getByRole('heading', { name: '提交已完成' })).toBeVisible();
  expect(posts).toBe(2); expect(sent.baseSha).toBe('2'.repeat(40)); expect(sent.files[0].content).toBe('my edit\n');
});

test('permission loss retains draft and never retries the rejected write', async ({ page }) => {
  const repo = await login(page); await realModeFixture(page); let posts = 0;
  await page.route(`**/repos/${repo.id}/changes/default-branch`, route => { posts++; return route.fulfill({ status: 403, json: { error: { code: 'INSUFFICIENT_PERMISSION', message: '项目写入权限已撤销' } } }); });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page); await confirm(page).check();
  await page.getByRole('button', { name: `提交到 ${repo.defaultBranch}`, exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('权限已撤销');
  await expect(page.getByLabel('文件内容 1', { exact: true })).toHaveValue('hello\n');
  await expect(page.getByRole('heading', { name: '提交已完成' })).toHaveCount(0);
  await expect(confirm(page)).not.toBeChecked(); expect(posts).toBe(1);
});

test('folder picker preserves relative paths and filters nested caches', async ({ page }, info) => {
  const repo = await login(page); const folder = info.outputPath('folder');
  mkdirSync(path.join(folder, 'src'), { recursive: true }); mkdirSync(path.join(folder, 'node_modules'), { recursive: true });
  writeFileSync(path.join(folder, 'src', 'index.ts'), 'export const value = 1;\n');
  writeFileSync(path.join(folder, 'node_modules', 'cache.js'), 'cache');
  await page.goto(`/repo/${repo.id}/upload`);
  await page.getByLabel('选择上传文件夹').setInputFiles(folder);
  await expect(page.getByLabel('文件路径 1')).toHaveValue('folder/src/index.ts');
  await expect(page.locator('.upload-file')).toHaveCount(1);
  await expect(page.locator('.upload-notes')).toContainText('node_modules/cache.js');
});

test('upload preparation uses one fixed-tree snapshot for 100 directories without child tree requests', async ({ page }) => {
  const repo = await login(page), sha = 'a'.repeat(40); let trees = 0, snapshots = 0;
  await page.route(`**/repos/${repo.id}/tree?*`, route => { trees++; return route.fulfill({ json: { commitSha: sha, ref: 'main', path: '', branches: Array.from({ length: 300 }, (_, i) => 'branch-' + i), entries: [] } }); });
  await page.route(`**/repos/${repo.id}/fixed-tree?*`, route => {
    snapshots++; expect(new URL(route.request().url()).searchParams.get('commit')).toBe(sha);
    return route.fulfill({ json: { commitSha: sha, complete: true, entries: Array.from({ length: 100 }, (_, i) => [{ name: 'dir-' + i, path: 'dir-' + i, type: 'dir', size: 0 }, { name: 'file.txt', path: `dir-${i}/file.txt`, type: 'file', size: 1 }]).flat() } });
  });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page); expect(trees).toBe(1); expect(snapshots).toBe(1);
});

test('fixed-tree denial or incomplete response retains upload draft without a false preview or write', async ({ page }) => {
  const repo = await login(page); let mode = 'denied', writes = 0;
  await page.route(`**/repos/${repo.id}/fixed-tree?*`, async route => {
    if (mode === 'denied') return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '项目权限已变化' } } });
    const body = await (await route.fetch()).json(); return route.fulfill({ json: { ...body, complete: false } });
  });
  await page.route(`**/repos/${repo.id}/changes/default-branch`, route => { writes++; return route.abort(); });
  await page.goto(`/repo/${repo.id}/upload`);
  await page.getByRole('button', { name: '新增文本文件', exact: true }).click(); await page.getByLabel('文件路径 1', { exact: true }).fill('keep.txt'); await page.getByLabel('文件内容 1', { exact: true }).fill('keep draft');
  await page.getByRole('button', { name: '核对文件差异' }).click(); await expect(page.getByRole('alert')).toContainText('权限已变化');
  await expect(page.getByRole('heading', { name: '提交前核对' })).toHaveCount(0); await expect(page.getByLabel('文件内容 1', { exact: true })).toHaveValue('keep draft');
  mode = 'incomplete'; await page.getByRole('button', { name: '核对文件差异' }).click(); await expect(page.getByRole('alert')).toContainText('清单不完整');
  await expect(page.getByRole('heading', { name: '提交前核对' })).toHaveCount(0); expect(writes).toBe(0);
});
