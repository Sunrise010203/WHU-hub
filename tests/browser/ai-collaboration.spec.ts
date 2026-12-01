import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { expectSignedIn } from './ui-helpers';
const evidence = process.env.COLLAB_EVIDENCE_DIR || 'test-results/ai-collaboration';
mkdirSync(evidence, { recursive: true });
async function login(page: Page, configured = true) {
  await page.route('**/api/portal/v1/ai/status', route => route.fulfill({ json: configured ? { configured: true, providerOrigin: 'https://mock.invalid', model: 'mock-only' } : { configured: false } }));
  await page.goto('/'); await page.getByRole('button', { name: '周老师', exact: true }).click();
  await expectSignedIn(page); await page.getByRole('radio', { name: '代码协作', exact: true }).click();
}
async function issue(page: Page) {
  await page.goto('/repo/7/issues/new');
  await page.getByLabel('标题', { exact: true }).fill(`ai-issue-${Date.now()}`);
  await page.getByLabel('正文', { exact: true }).fill('## real demo discussion');
  await page.getByRole('button', { name: '提交 Issue', exact: true }).click();
  await expect(page.getByRole('heading', { name: /ai-issue-/ })).toBeVisible();
}
async function open(page: Page) { await page.getByRole('button', { name: '打开 AI 协作助手', exact: true }).click(); }
function fake(task: string) {
  return { task, answer: '## 模拟协作建议\n**人工核验**\n\n- 检查测试缺口\n\n| 项目 | 状态 |\n|---|---|\n| 测试 | 未执行 |\n\n<script>window.phaseThreeInjected=true</script>', generatedAt: '2026-11-03T00:00:00Z', contextHash: 'a'.repeat(64), commitSha: 'b'.repeat(40),
    sources: [{ kind: 'code', path: 'README.md', commitSha: 'b'.repeat(40), startLine: 1, endLine: 3 }], warnings: ['模拟响应，仅用于界面验收；上下文有界，需人工核验。'] };
}
test('Issue helper sends on click and safely renders Markdown and source links (mock model)', async ({ page }) => {
  let calls = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/portal/v1/repos/*/ai-collaboration', async route => {
    calls++; const body = route.request().postDataJSON(); expect(body.task).toBe('issue-analysis'); expect(body.consent).toBe(true); expect(body.updatedAt).toBeTruthy(); expect(body.diff).toBeUndefined();
    expect(body.question).toBe('关注测试覆盖');
    await pending;
    await route.fulfill({ json: fake(body.task) });
  });
  await login(page); await issue(page);
  await expect(page.getByLabel('AI 协作助手', { exact: true })).toHaveCount(0); expect(calls).toBe(0);
  await open(page); const generate = page.getByRole('button', { name: '分析 Issue', exact: true });
  await expect(page.locator('.ai-assistant').getByRole('checkbox')).toHaveCount(0);
  await expect(generate).toBeEnabled();
  await expect(generate).toHaveAccessibleDescription(/讨论及相关代码.*mock\.invalid/);
  expect(calls).toBe(0);
  await page.getByLabel('补充关注点（可选）').fill('关注测试覆盖');
  const chat = page.getByRole('log', { name: '协作分析对话' });
  try {
    await generate.click();
    await expect(chat.getByText('分析 Issue', { exact: true })).toBeVisible();
    await expect(chat.getByText('关注测试覆盖', { exact: true })).toBeVisible();
    await expect(chat.getByRole('status')).toHaveText('正在思考');
    await expect(chat.locator('.ai-chat-dots i')).toHaveCount(3);
    await expect(chat.locator('.ai-answer')).toHaveCount(0);
  } finally { release(); }
  await expect(page.locator('.ai-answer h2')).toHaveText('模拟协作建议'); await expect(page.locator('.ai-answer table')).toBeVisible();
  await expect(page.locator('.ai-answer script')).toHaveCount(0); expect(await page.evaluate(() => (window as unknown as { phaseThreeInjected?: boolean }).phaseThreeInjected)).toBeUndefined();
  await page.getByText('已提供的来源 · 1', { exact: true }).click();
  await expect(page.getByRole('link', { name: 'README.md:L1-L3' })).toHaveAttribute('href', /ref=bbbb.*path=README.md#L1/);
  await page.screenshot({ path: `${evidence}/phase3-issue-desktop.png`, fullPage: true }); expect(calls).toBe(1);
  await page.getByRole('button', { name: '关闭 AI 协作助手', exact: true }).click();
  await expect(page.getByRole('button', { name: '打开 AI 协作助手', exact: true })).toBeFocused();
});
test('unconfigured collaboration AI never sends, explains setup', async ({ page }) => {
  let calls = 0; await page.route('**/api/portal/v1/repos/*/ai-collaboration', r => { calls++; return r.abort(); });
  await login(page, false); await issue(page); await open(page);
  await expect(page.getByText('AI 助手未配置', { exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: '分析 Issue', exact: true })).toHaveCount(0); expect(calls).toBe(0);
});
test('PR summary/review switch clears previous answer and does not auto-send (mock model)', async ({ page }) => {
  const tasks: string[] = [];
  await page.route('**/api/portal/v1/repos/*/ai-collaboration', route => { const body = route.request().postDataJSON(); tasks.push(body.task); expect(body.head).toMatch(/^[a-f0-9]{40}$/); expect(body.base).toMatch(/^[a-f0-9]{40}$/); return route.fulfill({ json: fake(body.task) }); });
  await login(page); await page.goto('/repo/2/pulls/new');
  await page.getByLabel('标题', { exact: true }).fill('AI PR'); await page.getByLabel('来源分支').selectOption('develop');
  await page.getByRole('button', { name: '提交 PR', exact: true }).click(); await expect(page.getByRole('heading', { name: /AI PR/ })).toBeVisible();
  await open(page); await page.locator('.ai-assistant form').getByRole('button', { name: 'PR 总结', exact: true }).click(); await expect(page.locator('.ai-answer')).toBeVisible();
  await page.getByRole('button', { name: '审查建议', exact: true }).click(); await expect(page.locator('.ai-answer')).toHaveCount(0);
  await expect(page.getByRole('log', { name: '协作分析对话' }).getByText('PR 总结', { exact: true })).toHaveCount(0);
  expect(tasks).toEqual(['pr-summary']);
  await page.locator('.ai-assistant form').getByRole('button', { name: '审查建议', exact: true }).click(); await expect(page.locator('.ai-answer')).toBeVisible();
  expect(tasks).toEqual(['pr-summary', 'pr-review']); await expect(page.getByText('暂无审核记录。', { exact: true })).toBeVisible();
});
test('manual log requires redacted preview, clears stale preview on edit and labels unverified source (mock model)', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/portal/v1/repos/*/ai-collaboration', route => {
    calls++; const body = route.request().postDataJSON(); expect(body.source).toBe('manual'); expect(body.log).not.toContain('do-not-send'); expect(body.log).toContain('ERROR module missing'); return route.fulfill({ json: fake(body.task) });
  });
  await login(page); await page.goto('/repo/7/builds'); await open(page);
  const generate = page.getByRole('button', { name: '诊断构建日志', exact: true });
  await page.getByLabel('粘贴构建日志').fill('ok\nERROR module missing\nPASSWORD=do-not-send'); await expect(generate).toBeDisabled();
  await page.getByRole('button', { name: '读取日志预览' }).click();
  await expect(page.locator('#build-log-preview pre')).toContainText('[REDACTED]'); await expect(page.locator('#build-log-preview pre')).not.toContainText('do-not-send');
  await expect(page.locator('#build-log-preview')).toContainText('手动来源未核验'); expect(calls).toBe(0);
  await generate.click(); await expect(page.locator('.ai-answer')).toBeVisible(); expect(calls).toBe(1);
  const chat = page.getByRole('log', { name: '协作分析对话' });
  await expect(chat.getByText('诊断构建日志', { exact: true })).toBeVisible();
  await expect(chat).not.toContainText('ERROR module missing');
  await page.screenshot({ path: `${evidence}/phase3-build-preview.png`, fullPage: true });
  await page.getByLabel('粘贴构建日志').fill('new ERROR'); await expect(page.locator('#build-log-preview')).toHaveCount(0); await expect(page.locator('.ai-answer')).toHaveCount(0); await expect(generate).toBeDisabled();
});
test('Actions-unavailable and oversized uploaded log display explicit errors, no fake CI data', async ({ page }) => {
  await login(page); await page.goto('/repo/7/builds'); await open(page);
  await page.locator('input[type=file]').setInputFiles({ name: 'too-big.log', mimeType: 'text/plain', buffer: Buffer.alloc(128 * 1024 + 1, 'a') });
  await expect(page.getByRole('alert')).toContainText('日志不能超过 128 KiB');
  await page.getByLabel('日志来源').selectOption('gitea'); await page.getByLabel('构建运行 ID').fill('1'); await page.getByLabel('任务 ID').fill('1');
  await page.getByRole('button', { name: '读取日志预览' }).click(); await expect(page.getByRole('alert')).toContainText('演示模式没有真实 CI 日志');
  await expect(page.locator('#build-log-preview')).toHaveCount(0);
});
test('a changed Actions log requires a new preview before retry (mock model)', async ({ page }) => {
  const hashes = ['a'.repeat(64), 'b'.repeat(64)];
  let reads = 0, calls = 0;
  await page.route('**/api/portal/v1/repos/*/ai/build-log?*', route => route.fulfill({ json: {
    source: 'gitea', text: 'ERROR simulated failure', totalLines: 1, hash: hashes[reads++], commitSha: 'c'.repeat(40), status: 'failure'
  } }));
  await page.route('**/api/portal/v1/repos/*/ai-collaboration', route => {
    const body = route.request().postDataJSON();
    expect(body.logHash).toBe(hashes[calls]);
    expect(body.log).toBeUndefined();
    return ++calls === 1
      ? route.fulfill({ status: 409, json: { error: { code: 'AI_CONTEXT_CHANGED', message: '日志已变化，请刷新来源。' } } })
      : route.fulfill({ json: fake(body.task) });
  });
  await login(page); await page.goto('/repo/7/builds'); await open(page);
  await page.getByLabel('日志来源').selectOption('gitea');
  await page.getByLabel('构建运行 ID').fill('1'); await page.getByLabel('任务 ID').fill('1');
  const preview = page.getByRole('button', { name: '读取日志预览' });
  const generate = page.getByRole('button', { name: '诊断构建日志', exact: true });
  await preview.click(); await generate.click();
  await expect(page.getByRole('alert')).toHaveText('日志已变化，请刷新来源。');
  await expect(page.locator('#build-log-preview')).toHaveCount(0);
  await expect(generate).toBeDisabled();
  await expect(page.getByRole('log').getByRole('button', { name: '重试', exact: true })).toHaveCount(0);
  await preview.click(); await generate.click();
  await expect(page.locator('.ai-answer')).toBeVisible();
  expect([reads, calls]).toEqual([2, 2]);
});
test('analysis failure does not auto retry and permits explicit retry (mock model)', async ({ page }) => {
  let calls = 0; await page.route('**/api/portal/v1/repos/*/ai-collaboration', route => { calls++; return route.fulfill(calls === 1 ? { status: 409, json: { error: { code: 'AI_CONTEXT_CHANGED', message: '来源已变化' } } } : { json: fake('issue-analysis') }); });
  await login(page); await issue(page); await open(page); await page.getByLabel('补充关注点（可选）').fill('关注权限');
  await page.getByRole('button', { name: '分析 Issue', exact: true }).click(); await expect(page.getByRole('alert')).toContainText('来源已变化'); expect(calls).toBe(1);
  await expect(page.getByLabel('补充关注点（可选）')).toHaveValue('关注权限'); await page.getByRole('button', { name: '分析 Issue', exact: true }).click(); await expect(page.locator('.ai-answer')).toBeVisible(); expect(calls).toBe(2);
});
test('375px dock traps focus, closes by Escape and avoids horizontal page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 }); await login(page); await page.goto('/repo/7/builds'); await open(page);
  const panel = page.getByRole('dialog', { name: 'AI 协作助手' }); await expect(panel).toHaveAttribute('aria-modal', 'true');
  const close = page.getByRole('button', { name: '关闭 AI 协作助手', exact: true }); await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('.ai-assistant'))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(panel.getByRole('button', { name: '诊断构建日志' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `${evidence}/phase3-mobile-375.png`, fullPage: true, animations: 'disabled' });
  await page.keyboard.press('Escape'); await expect(panel).toHaveCount(0); await expect(page.getByRole('button', { name: '打开 AI 协作助手', exact: true })).toBeFocused();
  expect(await page.locator('.main-shell').evaluate(el => (el as HTMLElement).inert)).toBe(false);
});
