import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { GiteaAdapter } from '../server/gitea';
import type { FileResponse, PullRequest, TreeResponse } from '../shared/contracts';
import { BINARY_CHANGE_MAX_BYTES } from '../shared/version-lifecycle';

function samplePdf(text: string) {
  const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  return Buffer.from(file + `xref\n0 6\n0000000000 65535 f \n${offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`);
}

export async function verifyDocumentWorkspace(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, teammate: Identity, operator: Identity, passwords: Map<string, string>, work: string) {
  const trial = process.argv.includes('--ac-trial');
  const officeOnly = process.argv.includes('--office-workflow');
  const origin = adapter.config.portalOrigin;
  const api = origin + '/api/portal/v1';
  const privateRepo = await service.create(owner, { name: 'course-report-ac', description: '课程小组报告', visibility: 'private' });
  const publicRepo = await service.create(owner, { name: 'course-public-ac', description: '隔离环境公开活动样例', visibility: 'campus' });
  const prefix = api + '/repos/' + privateRepo.id;
  const native = async (suffix: string, method = 'POST', body?: object) => (await adapter.request<any>('/api/v1' + suffix, owner, {
    method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })).data;
  const nativeRepo = `/repos/${privateRepo.owner}/${privateRepo.name}`;
  await service.setMember(owner, privateRepo, teammate.user.login, 'read');
  const reportPath = '课程报告.pdf';
  const oldPdf = samplePdf('Course report - version one');
  const newPdf = samplePdf('Course report - version two');
  await native(nativeRepo + '/contents/' + encodeURIComponent(reportPath), 'POST', {
    branch: privateRepo.defaultBranch, message: '报告第一版', content: oldPdf.toString('base64'),
  });
  await native(nativeRepo + '/contents/notes.txt', 'POST', {
    branch: privateRepo.defaultBranch, message: '补充无关的会议记录', content: Buffer.from('Meeting notes').toString('base64'),
  });
  const oauth = await native('/user/applications/oauth2', 'POST', {
    name: 'Isolated document workspace acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'],
  });
  const app = await createApp({ env: {
    MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl,
    GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret,
    WEB_WRITE_ENABLED: 'true', WEB_BINARY_WRITE_ENABLED: 'true', WEB_PR_REVIEWER_REQUESTS_ENABLED: 'true', WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED: 'true',
    WEB_PROJECT_REPORTS_ENABLED: String(!trial), PROJECT_REPORT_MODERATOR_IDS: String(operator.user.id),
    PROJECT_REPORT_DB_PATH: path.join(work, 'reports.sqlite'),
    WEB_PUBLIC_CONTRIBUTIONS_ENABLED: String(!trial), PUBLIC_CONTRIBUTIONS_READ_TOKEN: operator.accessToken,
    PUBLIC_CONTRIBUTIONS_DB_PATH: path.join(work, 'activity.sqlite'),
  } });
  const checks: string[] = [];
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const login = async (actor: Identity) => {
    const page = await (await browser!.newContext()).newPage();
    page.setDefaultTimeout(20000);
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 });
    const callback = page.waitForResponse(response => response.url().startsWith(origin + '/auth/callback?'));
    await page.goto(start.headers().location);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login);
    await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);
    await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    if (await Promise.race([callback.then(() => false), consent.waitFor({ state: 'visible' }).then(() => true)])) await consent.click();
    assert.equal((await callback).status(), 302);
    await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json();
    assert.equal(me.user.login, actor.user.login);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const step = async (label: string, run: () => Promise<void>) => {
    await run(); checks.push(label); console.log('PASS AC: ' + label);
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    if (trial) {
      const note = path.join(work, 'trial-accounts.txt');
      writeFileSync(path.join(work, '课程报告新版.pdf'), newPdf, { mode: 0o600 });
      writeFileSync(note, [
        origin, '此处只有本机虚构账号和文件。试用结束后关闭服务。',
        ...[owner, teammate, operator].map(actor => `${actor.user.login}: ${passwords.get(actor.user.login)}`),
      ].join('\n'), { mode: 0o600 });
      console.log(`本机试用地址：${origin}\n测试账号文件：${note}\n登录后打开课程项目：${origin}/repo/${privateRepo.id}\n试用文件：${path.join(work, '课程报告新版.pdf')}`);
      const input = createInterface({ input: process.stdin, output: process.stdout });
      try { await input.question('试用结束后按 Enter 停止本轮服务。\n'); } finally { input.close(); }
      return 'AC: local usability fixture, no automated acceptance';
    }
    browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
    const editor = await login(owner), reader = await login(teammate), mod = await login(operator);
    const repoUrl = origin + '/repo/' + privateRepo.id;
    const tree = async () => await (await editor.page.request.get(prefix + '/tree')).json() as TreeResponse;
    const current = await tree();
    const fileAt = async (commit: string) => await (await editor.page.request.get(prefix + '/file?' + new URLSearchParams({ commit, path: reportPath }))).json() as FileResponse;
    if (officeOnly) {
      await service.setMember(owner, privateRepo, teammate.user.login, 'write');
      const files = [
        { path: 'report.docx', sample: 'report-v2.docx', xml: 'word/document.xml' },
        { path: 'slides.pptx', sample: 'slides-v1.pptx', xml: 'ppt/slides/slide1.xml' },
      ];
      const originals = new Map<string, Buffer>();
      for (const item of files) {
        const bytes = readFileSync(path.resolve('public/samples/documents', item.sample));
        originals.set(item.path, bytes);
        await native(nativeRepo + '/contents/' + item.path, 'POST', {
          branch: privateRepo.defaultBranch, message: '添加隔离验收样例 ' + item.path, content: bytes.toString('base64'),
        });
      }
      const { strFromU8, unzipSync } = await import('fflate');
      await step('first Word upload from project files, sent to a teammate and adopted without replacing an existing file', async () => {
        const { page } = editor;
        const name = '挑战杯企划书.docx';
        const baseSha = (await tree()).commitSha;
        const bytes = originals.get('report.docx')!;
        await page.goto(repoUrl + '?view=documents&browse=1');
        await page.getByRole('region', { name: '项目文件' }).getByRole('link', { name: '上传文件', exact: true }).click();
        const dialog = page.getByRole('dialog');
        const picker = dialog.getByLabel('选择上传文件', { exact: true });
        const panel = dialog.getByRole('region', { name: 'Word 上传与审核' });
        const sample = (name: string) => ({
          name, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: bytes,
        });
        const confirm = panel.getByRole('checkbox', { name: /保存为待审文档/ });
        const save = panel.getByRole('button', { name: '保存待审版本', exact: true });
        await picker.setInputFiles(sample('report.docx'));
        await confirm.check();
        await save.click();
        await expect(panel.getByRole('link', { name: '打开原文件上传新版' })).toBeVisible();
        assert.equal((await tree()).commitSha, baseSha);
        const before = await reader.page.request.get(prefix + '/file?' + new URLSearchParams({ commit: baseSha, path: name }));
        assert.equal(before.status(), 404);
        await panel.getByLabel('更换 Word 文件', { exact: true }).setInputFiles(sample(name));
        await expect(confirm).toHaveAccessibleName(`确认将「${name}」保存为待审文档`);
        await page.screenshot({ path: path.join(work, 'word-first-upload.png'), animations: 'disabled' });
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
        await page.screenshot({ path: path.join(work, 'word-first-upload-mobile.png'), animations: 'disabled' });
        await page.setViewportSize({ width: 1280, height: 720 });
        await confirm.check();
        const pendingSave = page.waitForResponse(response => response.url() === prefix + '/binary-changes' && response.request().method() === 'POST');
        await save.click();
        const saved = await pendingSave;
        assert.equal(saved.status(), 201);
        const revision = await saved.json();
        assert.equal(revision.baseSha, baseSha);
        assert.deepEqual(revision.files.map((file: { path: string; operation: string }) =>
          [file.path, file.operation]), [[name, 'create']]);
        assert.equal((await tree()).commitSha, baseSha);
        await page.reload();
        await panel.getByRole('button', { name: '建立审核记录', exact: true }).click();
        const link = panel.getByRole('link', { name: /^查看审核记录 #/ });
        await expect(link).toBeVisible();
        const href = (await link.getAttribute('href'))!;
        const number = Number(/\/pulls\/(\d+)/.exec(href)?.[1]);
        assert.ok(Number.isSafeInteger(number) && number > 0);
        await panel.getByRole('button', { name: '选择审核队友', exact: true }).click();
        await panel.getByRole('combobox', { name: '审核队友', exact: true }).selectOption(String(teammate.user.id));
        await panel.getByRole('button', { name: '请队友审核', exact: true }).click();
        await expect(panel.getByText('待审核', { exact: true })).toBeVisible();
        const pull = await native(nativeRepo + '/pulls/' + number, 'GET');
        assert.equal(pull.head.sha, revision.commitSha);
        assert.equal(pull.requested_reviewers[0]?.id, teammate.user.id);
        const preview = await reader.page.request.get(prefix + '/office-preview?' + new URLSearchParams({ commit: revision.commitSha, path: name }));
        assert.equal(preview.status(), 200);
        assert.deepEqual(await preview.body(), bytes);
        const approval = (await adapter.request<any>('/api/v1' + nativeRepo + '/pulls/' + number + '/reviews', teammate, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'APPROVED', body: '核对首版企划书。', commit_id: revision.commitSha }),
        })).data;
        assert.equal(approval.user.id, teammate.user.id);
        assert.equal(approval.state, 'APPROVED');
        await page.goto(origin + href);
        await page.getByRole('checkbox', { name: /我已核对修改和审核意见/ }).check();
        await page.getByRole('button', { name: '确认采用新版', exact: true }).click();
        await expect.poll(async () => (await native(nativeRepo + '/pulls/' + number, 'GET')).merged).toBe(true);
        await reader.page.goto(repoUrl + '?' + new URLSearchParams({ view: 'documents', path: name }));
        await expect(reader.page.getByRole('region', { name: '文档文字预览' }).locator('article')).not.toBeEmpty();
      });
      for (const item of files) await step(item.path + ': read, edit, save, request review, approve, adopt and compare', async () => {
        const { page } = editor;
        const initial = (await tree()).commitSha;
        const marker = 'Isolated Office acceptance ' + item.path;
        const query = new URLSearchParams({ view: 'documents', path: item.path });
        const fileUrl = repoUrl + '?' + query;
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(fileUrl);
        await expect(page.getByRole('region', { name: '文档文字预览' }).locator('article')).not.toBeEmpty();
        await expect(page.getByRole('link', { name: /返回文件列表/ })).toBeVisible();
        await page.getByRole('button', { name: '在线修订', exact: true }).click();
        const editorForm = page.getByRole('form', { name: '网页编辑器' });
        const text = editorForm.locator('textarea:not([readonly])').first();
        const before = await text.inputValue();
        assert.ok(before.trim());
        await text.fill(before + ' · ' + marker);
        await editorForm.getByRole('button', { name: '保存修订草稿', exact: true }).click();
        assert.equal((await tree()).commitSha, initial);
        await page.getByRole('checkbox', { name: /确认将/ }).check();
        const pendingSave = page.waitForResponse(response => response.url() === prefix + '/binary-changes' && response.request().method() === 'POST');
        await page.getByRole('button', { name: '保存待审版本', exact: true }).click();
        const saved = await pendingSave;
        assert.equal(saved.status(), 201);
        const revision = await saved.json();
        assert.equal(revision.baseSha, initial);
        assert.equal((await tree()).commitSha, initial);
        const original = originals.get(item.path)!;
        const readerBytes = async (commit: string) => {
          const response = await reader.page.request.get(prefix + '/office-preview?' + new URLSearchParams({ commit, path: item.path }));
          assert.equal(response.status(), 200);
          return await response.body();
        };
        assert.deepEqual(await readerBytes(initial), original);
        const draftParts = unzipSync(await readerBytes(revision.commitSha));
        assert.ok(strFromU8(draftParts[item.xml]).includes(marker));
        await page.getByRole('button', { name: '建立审核记录', exact: true }).click();
        const link = page.getByRole('link', { name: /^查看审核记录 #/ });
        await expect(link).toBeVisible();
        const pullNumber = Number(/\/pulls\/(\d+)/.exec((await link.getAttribute('href'))!)?.[1]);
        assert.ok(Number.isSafeInteger(pullNumber) && pullNumber > 0);
        await page.getByRole('button', { name: '选择审核队友', exact: true }).click();
        await page.getByRole('combobox', { name: '审核队友', exact: true }).selectOption(String(teammate.user.id));
        await page.getByRole('button', { name: '请队友审核', exact: true }).click();
        await expect(page.getByText('待审核', { exact: true })).toBeVisible();
        const reviewHref = (await link.getAttribute('href'))!;
        const pull = await native(nativeRepo + '/pulls/' + pullNumber, 'GET');
        assert.equal(pull.head.sha, revision.commitSha);
        assert.equal(pull.base.sha, initial);
        assert.equal(pull.requested_reviewers[0]?.id, teammate.user.id);
        assert.equal((await tree()).commitSha, initial);
        await page.screenshot({ path: path.join(work, item.path + '-sent.png'), animations: 'disabled' });
        const approval = (await adapter.request<any>('/api/v1' + nativeRepo + '/pulls/' + pullNumber + '/reviews', teammate, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'APPROVED', body: '独立核对固定文档版本。', commit_id: revision.commitSha }),
        })).data;
        assert.equal(approval.user.id, teammate.user.id);
        assert.equal(approval.state, 'APPROVED');
        assert.equal(approval.commit_id, revision.commitSha);
        await page.goto(origin + reviewHref);
        await page.getByRole('checkbox', { name: /我已核对修改和审核意见/ }).check();
        await page.getByRole('button', { name: '确认采用新版', exact: true }).click();
        await expect.poll(async () => (await native(nativeRepo + '/pulls/' + pullNumber, 'GET')).merged).toBe(true);
        const final = await native(nativeRepo + '/pulls/' + pullNumber, 'GET');
        assert.equal((await tree()).commitSha, final.merge_commit_sha);
        assert.deepEqual(await readerBytes(final.merge_commit_sha), await readerBytes(revision.commitSha));
        assert.deepEqual(await readerBytes(initial), original);
        await reader.page.goto(fileUrl);
        await reader.page.getByRole('button', { name: '历史版本', exact: true }).click();
        await expect(reader.page.locator('.ac-history-row')).toHaveCount(2);
        await reader.page.locator('.ac-history-row').last().click();
        await reader.page.getByRole('link', { name: '与当前版本对比', exact: true }).click();
        await expect(reader.page.getByRole('region', { name: '文档版本对比' })).toContainText(marker);
        writeFileSync(path.join(work, item.path + '-receipt.json'), JSON.stringify({
          base: initial, revision: revision.commitSha, pullNumber, approval: approval.id, merged: final.merge_commit_sha,
        }, null, 2));
      });
      return 'Office: first Word upload and Word/PPT revision passed in isolated Gitea using real OAuth, repository bytes and independent reviews';
    }
    let pull!: PullRequest;
    let draft = '';
    await step('browser selects a file, preserves mixed-history filtering and downloads the previous bytes', async () => {
      await editor.page.goto(repoUrl);
      await editor.page.getByRole('link', { name: reportPath, exact: true }).click();
      await editor.page.getByRole('button', { name: '历史版本', exact: true }).click();
      await expect(editor.page.locator('.ac-history-row')).toHaveCount(1);
      await expect(editor.page.locator('.ac-history-row')).toContainText('报告第一版');
      await editor.page.locator('.ac-history-row').click();
      const link = await editor.page.getByRole('link', { name: '下载所选版本' }).getAttribute('href');
      assert.ok(link);
      const download = await reader.page.request.get(link);
      assert.equal(download.status(), 200); assert.deepEqual(await download.body(), oldPdf);
    });
    await step('one real binary write despite discarded response, recovered after reload, default branch unchanged', async () => {
      let writes = 0;
      const route = '**/binary-changes';
      await editor.page.route(route, async intercepted => {
        writes++;
        const response = await intercepted.fetch();
        assert.equal(response.status(), 201);
        draft = (await response.json()).commitSha;
        await intercepted.abort('failed');
      });
      await editor.page.getByRole('button', { name: '上传新版' }).click();
      await editor.page.getByLabel('选择新版文件').setInputFiles({ name: reportPath, mimeType: 'application/pdf', buffer: newPdf });
      await editor.page.getByRole('checkbox', { name: /确认将/ }).check();
      await editor.page.getByRole('button', { name: '保存待审版本' }).click();
      await expect(editor.page.getByText('上传结果待核对', { exact: true })).toBeVisible();
      await editor.page.getByRole('alert').filter({ hasText: /连接中断/ }).waitFor();
      await editor.page.reload();
      await editor.page.getByRole('button', { name: '核对结果' }).click();
      await expect(editor.page.getByText('已上传', { exact: true })).toBeVisible();
      assert.equal(writes, 1); assert.equal((await tree()).commitSha, current.commitSha);
      assert.deepEqual(await (await reader.page.request.get((await fileAt(draft)).downloadUrl)).body(), newPdf);
      await editor.page.unroute(route);
    });
    await step('browser creates one review, then independently requests the selected teammate and confirms adoption', async () => {
      await editor.page.getByRole('button', { name: '建立审核记录' }).click();
      await expect(editor.page.getByText('审核记录已建立', { exact: true })).toBeVisible();
      await editor.page.getByRole('button', { name: '选择审核队友' }).click();
      await editor.page.getByLabel('审核队友').selectOption(String(teammate.user.id));
      await editor.page.getByRole('button', { name: '请队友审核' }).click();
      await expect(editor.page.getByText('待审核', { exact: true })).toBeVisible({ timeout: 45000 });
      const found = await (await editor.page.request.get(prefix + '/pulls?state=all')).json();
      assert.equal(found.items.length, 1); pull = found.items[0];
      assert.equal(pull.headSha, draft);
      await service.merge(owner, privateRepo, pull.number, 'merge', draft);
      await editor.page.getByRole('button', { name: '核对结果' }).click();
      await expect(editor.page.getByText('已合入', { exact: true })).toBeVisible();
      assert.deepEqual(await (await reader.page.request.get((await fileAt(current.commitSha)).downloadUrl)).body(), oldPdf);
      await service.setMember(owner, privateRepo, teammate.user.login, null);
      for (const sha of [current.commitSha, draft]) assert.ok(!(await reader.page.request.get((await fileAt(sha)).downloadUrl)).ok());
      assert.equal((await mod.page.request.get(prefix)).status(), 404);
      await service.setMember(owner, privateRepo, teammate.user.login, 'read');
    });
    await step('exact decimal 100 MB passes real loopback upload and one extra byte is rejected', async () => {
      const data = Buffer.alloc(BINARY_CHANGE_MAX_BYTES, 65);
      const payload = (bytes: Buffer, branch: string) => ({
        baseBranch: privateRepo.defaultBranch, baseSha: current.commitSha, newBranch: branch,
        message: 'Synthetic capacity fixture', confirm: true,
        files: [{ operation: 'create', path: 'capacity.bin', contentBase64: bytes.toString('base64') }],
      });
      const base = (await tree()).commitSha;
      const large = { ...payload(data, 'ac-capacity'), baseSha: base };
      const upload = await editor.page.request.post(prefix + '/binary-changes', { headers: editor.headers, data: large, timeout: 120000 });
      assert.equal(upload.status(), 201, await upload.text());
      const over = { ...payload(Buffer.alloc(BINARY_CHANGE_MAX_BYTES + 1, 66), 'ac-over-capacity'), baseSha: base };
      const denied = await editor.page.request.post(prefix + '/binary-changes', { headers: editor.headers, data: over, timeout: 120000 });
      assert.equal(denied.status(), 413);
      assert.equal((await tree()).commitSha, base);
    });
    await step('a changed current version blocks upload and keeps the selected file for reconfirmation', async () => {
      await editor.page.getByRole('button', { name: '开始下一轮' }).click();
      await editor.page.getByRole('button', { name: '保存待审版本' }).waitFor();
      await editor.page.getByLabel('选择新版文件').setInputFiles({ name: reportPath, mimeType: 'application/pdf', buffer: samplePdf('Course report - version three') });
      const confirm = editor.page.getByRole('checkbox', { name: /确认将/ });
      await confirm.check();
      await native(nativeRepo + '/contents/after-review.txt', 'POST', {
        branch: privateRepo.defaultBranch, message: 'Independent change', content: Buffer.from('Concurrent fixture').toString('base64'),
      });
      let dispatched = 0;
      await editor.page.route('**/binary-changes', async route => { dispatched++; await route.continue(); });
      await editor.page.getByRole('button', { name: '保存待审版本' }).click();
      await expect(editor.page.getByRole('alert').filter({ hasText: '当前版本有变化' })).toBeVisible();
      await editor.page.getByRole('button', { name: '使用最新版本重新核对' }).click();
      await expect(confirm).toBeEnabled();
      await expect(confirm).not.toBeChecked();
      assert.equal(dispatched, 0);
      await editor.page.unroute('**/binary-changes');
    });
    await step('reporter submits a project report, designated operator updates it, private notes stay in queue', async () => {
      await reader.page.goto(repoUrl);
      await reader.page.getByText('更多', { exact: true }).click();
      await reader.page.getByRole('link', { name: '举报此项目' }).click();
      await reader.page.getByLabel('情况说明').fill('虚构课程项目，仅用于验证举报流程');
      await reader.page.getByRole('button', { name: '提交举报' }).click();
      await expect(reader.page.getByText('举报已提交，等待受理。')).toBeVisible();
      await mod.page.goto(origin + '/moderation/project-reports');
      await mod.page.getByRole('link', { name: new RegExp(privateRepo.name) }).click();
      await mod.page.getByLabel('变更处理状态').selectOption('reviewing');
      await mod.page.getByLabel('内部备注').fill('仅受理人可见的虚构备注');
      await mod.page.getByRole('button', { name: '保存处理结果' }).click();
      await expect(mod.page.getByText('处理状态已更新。')).toBeVisible();
      await reader.page.getByRole('link', { name: '我的举报' }).last().click();
      await expect(reader.page.getByText(/垃圾内容 · 处理中/)).toBeVisible();
      await expect(reader.page.getByText('仅受理人可见的虚构备注')).toHaveCount(0);
    });
    await step('30 days render with untracked dates, a real public count, and narrow-screen list', async () => {
      const created = await editor.page.request.post(api + '/repos/' + publicRepo.id + '/issues', { headers: editor.headers, data: { title: '公开活动验收用例' } });
      assert.equal(created.status(), 200, await created.text());
      const profile = origin + '/profile/' + owner.user.login;
      await editor.page.goto(profile);
      await expect(editor.page.locator('.ac-calendar-days button')).toHaveCount(30);
      await expect(editor.page.locator('.ac-calendar-days [data-level=untracked]')).not.toHaveCount(0);
      await expect(editor.page.getByRole('button', { name: / 1 次$/ })).toBeVisible();
      await editor.page.setViewportSize({ width: 375, height: 812 });
      await editor.page.emulateMedia({ colorScheme: 'dark' });
      await editor.page.getByRole('button', { name: '看日期列表' }).click();
      await expect(editor.page.locator('.ac-activity-list li')).toHaveCount(30);
      await expect(editor.page.locator('html')).toHaveAttribute('data-theme', 'dark');
      assert.ok(await editor.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await editor.page.screenshot({ path: path.join(work, 'activity-mobile.png'), animations: 'disabled' });
      await editor.page.setViewportSize({ width: 1280, height: 900 });
      await editor.page.emulateMedia({ colorScheme: 'light' });
      await editor.page.goto(repoUrl + '?' + new URLSearchParams({ path: reportPath }));
      await expect(editor.page.getByRole('button', { name: '上传新版' })).toBeVisible();
      await expect(editor.page.getByRole('link', { name: '下载文件', exact: true })).toBeVisible();
      await editor.page.screenshot({ path: path.join(work, 'file-workspace.png'), animations: 'disabled' });
      await editor.page.getByRole('radio', { name: '代码协作', exact: true }).click();
      await expect(editor.page.getByRole('navigation', { name: '项目导航' }).getByText('提交历史')).toBeVisible();
    });
    return `AC: ${checks.length} real Gitea browser and HTTP checks`;
  } finally {
    writeFileSync(path.join(work, 'ac-acceptance.json'), JSON.stringify({ isolated: true, checks }, null, 2));
    await browser?.close();
    await app.close();
  }
}
