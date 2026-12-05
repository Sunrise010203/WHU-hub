import { chooseOption } from './ui-helpers';
import { resetLayout } from './ui-helpers';
import { test, expect, type Page } from '@playwright/test';
import type { AiAnswer } from '../../shared/contracts';

const mockAnswer = (answer: string, path = 'README.md', commitSha = 'a'.repeat(40)): AiAnswer => ({ answer, path, commitSha,
  sources: [{ path: 'src/main.py', startLine: 1, endLine: 21 }, { path: 'tests/test_main.py', startLine: 1, endLine: 5 }],
  context: { listedFiles: 10, scannedFiles: 9, scannedBytes: 2388, excludedFiles: 1, omittedFiles: 0, contextFiles: 2, limited: false, reasons: [] }
});

async function visitFile(page: Page, configured = true) {
  await page.route('**/api/portal/v1/ai/status', route => route.fulfill({ json: configured ? { configured: true, providerOrigin: 'https://model.example', model: 'test-model' } : { configured: false } }));
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.goto('/repo/1');
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
}
async function openFile(page: Page, configured = true) {
  await visitFile(page, configured);
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  await settlePanel(page);
}
async function settlePanel(page: Page) {
  const panel = page.locator('.ai-assistant');
  await expect(panel).toHaveAttribute('data-state', 'open');
  await panel.evaluate(async element => { await Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => {}))); });
}

test('AI is available in both workspaces and home chat survives a mode switch', async ({ page }) => {
  await page.route('**/api/portal/v1/ai/status', route => route.fulfill({
    json: { configured: true, providerOrigin: 'https://model.example', model: 'test-model' },
  }));
  await page.route('**/api/portal/v1/assistant', route => route.fulfill({ json: { answer: '这是测试回复。' } }));
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  const documents = page.getByRole('radio', { name: '文档协作', exact: true });
  const code = page.getByRole('radio', { name: '代码协作', exact: true });
  await documents.click();
  const launcher = page.getByRole('button', { name: '打开 AI 助手', exact: true });
  await expect(launcher).toBeVisible();
  await expect(page.locator('.topbar .ai-launcher')).toHaveCount(0);
  const homeLauncher = await launcher.boundingBox();
  await launcher.click();
  const chat = page.getByRole('region', { name: '首页 AI 问答' });
  await chat.getByRole('textbox', { name: '向 AI 提问' }).fill('帮我整理修改建议');
  await chat.getByRole('button', { name: '发送问题' }).click();
  await expect(chat.getByText('这是测试回复。')).toBeVisible();
  await code.click();
  await expect(chat.getByText('这是测试回复。')).toBeVisible();

  await page.goto('/repo/1?view=code');
  await expect(launcher).toHaveCount(1);
  expect(await launcher.boundingBox()).toEqual(homeLauncher);
  await expect(launcher).toHaveAttribute('aria-description', /当前文件|当前项目/);
  await page.goto('/repo/1?view=documents');
  await expect(page.getByRole('button', { name: '打开 AI 助手' })).toBeVisible();
});

test('narrow AI drawer closes on backdrop and reopens with the question preserved', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 }); await openFile(page);
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('收起后保留的问题');
  await page.getByText('AI 项目助手', { exact: true }).click();
  await expect(page.locator('.ai-assistant')).toHaveAttribute('data-state', 'open');
  await page.mouse.click(20, 300); await expect(page.locator('.ai-assistant')).toHaveCount(0);
  await expect(page.locator('.main-shell')).not.toHaveAttribute('inert', '');
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '向 AI 提问' })).toHaveValue('收起后保留的问题');
});
const send = (page: Page) => page.getByRole('button', { name: '发送问题', exact: true });

test('unconfigured file assistant explains setup and never sends a question', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/portal/v1/repos/*/assistant', route => { calls++; return route.fulfill({ status: 503, json: {} }); });
  await openFile(page, false);
  await expect(page.getByText('AI 助手未配置', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '向 AI 提问' })).toHaveCount(0);
  await expect(send(page)).toHaveCount(0);
  expect(calls).toBe(0);
});

test('assistant renders safe Markdown with lists, tables and code blocks (mock model)', async ({ page }, info) => {
  let calls = 0, imageCalls = 0;
  await page.route('https://tracking.example/**', route => { imageCalls++; return route.abort(); });
  await page.route('**/api/portal/v1/repos/*/assistant', async route => {
    calls++;
    const body = route.request().postDataJSON();
    const params = new URL(page.url()).searchParams;
    expect(body).toEqual({ commit: params.get('ref'), path: 'README.md', question: '解释项目架构', consent: true, history: [] });
    const answer = '## 文件说明\n\n**只读分析**，使用 `greeting()`。\n\n- 第一项\n- 第二项\n\n> 需要人工核实\n\n```ts\nconst greeting = "你好";\n```\n\n| 项目 | 说明 |\n| --- | --- |\n| 权限 | 只读 |\n\n~~旧方案~~\n\n[文档](https://example.com/docs) [危险链接](javascript:alert(1))\n\n![外部图片](https://tracking.example/pixel.png)\n\n<img src=x onerror="window.aiInjected=true"><script>window.aiInjected=true</script>';
    await route.fulfill({ json: mockAnswer(answer, body.path, body.commit) });
  });
  await openFile(page);
  await expect(page.locator('.ai-assistant').getByRole('checkbox')).toHaveCount(0);
  await expect(send(page)).toBeDisabled();
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('解释项目架构');
  await expect(send(page)).toBeEnabled();
  await expect(send(page)).toHaveAccessibleDescription(/问题、近期对话和各分支相关代码.*https:\/\/model\.example/);
  expect(calls).toBe(0);
  await send(page).click();
  await expect(page.locator('.ai-answer h2')).toHaveText('文件说明');
  await expect(page.locator('.ai-answer strong')).toHaveText('只读分析');
  await expect(page.locator('.ai-answer li')).toHaveCount(2);
  await expect(page.locator('.ai-answer blockquote')).toContainText('需要人工核实');
  await expect(page.locator('.ai-answer pre code')).toContainText('const greeting');
  await expect(page.locator('.ai-answer table th')).toHaveCount(2);
  await expect(page.locator('.ai-answer del')).toHaveText('旧方案');
  await expect(page.locator('.ai-answer a')).toHaveCount(1);
  await expect(page.getByRole('link', { name: '文档', exact: true })).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.getByRole('link', { name: '危险链接', exact: true })).toHaveCount(0);
  await expect(page.locator('.ai-answer img')).toHaveCount(0);
  await expect(page.locator('.ai-answer script')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { aiInjected?: boolean }).aiInjected)).toBeUndefined();
  expect(calls).toBe(1);
  expect(imageCalls).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('assistant-desktop-mock.png'), fullPage: true });
});

test('project chat shows the question immediately and retries the same failed request (mock model)', async ({ page }) => {
  let calls = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/portal/v1/repos/*/assistant', async route => {
    calls++;
    expect(route.request().postDataJSON().question).toBe('有哪些潜在问题？');
    if (calls === 1) {
      await pending;
      return route.fulfill({ status: 502, json: { error: { message: '模型暂时不可用，请重试。' } } });
    }
    return route.fulfill({ json: { ...mockAnswer('重试成功（模拟）。'), reasoning_content: '不应渲染的推理' } });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFile(page);
  const chat = page.getByRole('log', { name: '当前项目问答' });
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('有哪些潜在问题？');
  try {
    await send(page).click();
    await expect(chat.getByText('有哪些潜在问题？', { exact: true })).toBeVisible();
    await expect(chat.getByRole('status')).toHaveText('正在思考');
    await expect(chat.locator('.ai-chat-dots i').first()).toHaveCSS('animation-name', 'none');
    await expect(chat.locator('.ai-answer')).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: '向 AI 提问' })).toHaveValue('');
  } finally { release(); }
  await expect(page.locator('.ai-assistant [role="alert"]')).toContainText('模型暂时不可用');
  await chat.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.locator('.ai-answer')).toHaveText('重试成功（模拟）。');
  await expect(chat.getByText('有哪些潜在问题？', { exact: true })).toHaveCount(1);
  await expect(chat.getByText('不应渲染的推理')).toHaveCount(0);
  expect(calls).toBe(2);
});

test('switching files and branches preserves project conversation and pins sources (mock model)', async ({ page }) => {
  await openFile(page);
  const { commitSha: dev } = await (await page.request.get('/api/portal/v1/repos/1/tree?ref=develop')).json();
  const calls: Array<{ commit: string; history: unknown[] }> = [];
  await page.route('**/api/portal/v1/repos/*/assistant', route => {
    const body = route.request().postDataJSON(); calls.push(body);
    const answer = mockAnswer(calls.length === 1 ? '项目模拟回答' : '第二轮模拟回答', body.path, body.commit);
    answer.sources = [{ path: 'README.md', startLine: 1, endLine: 2, commitSha: dev, branches: ['develop'] }];
    return route.fulfill({ json: answer });
  });
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('说明当前文件');
  await send(page).click();
  await expect(page.locator('.ai-answer')).toHaveText('项目模拟回答');
  await page.getByText('参考片段 · 1 个文件', { exact: true }).click();
  await expect(page.getByRole('link', { name: 'develop · README.md:L1-L2' })).toHaveAttribute('href', new RegExp(`ref=${dev}.*#L1$`));
  await page.getByRole('button', { name: 'src', exact: true }).click();
  await page.getByRole('button', { name: 'main.py', exact: true }).click();
  await expect(page.getByLabel('main.py 文件内容')).toBeVisible();
  await expect(page.locator('.ai-context')).toContainText('src/main.py');
  await expect(page.locator('.ai-answer')).toHaveText('项目模拟回答');
  await expect(page.getByRole('textbox', { name: '向 AI 提问' })).toHaveValue('');
  await chooseOption(page, '选择分支', 'develop');
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
  await expect(page.getByRole('textbox', { name: '向 AI 提问' })).toHaveValue('');
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('再解释开发分支');
  await send(page).click();
  await expect(page.locator('.ai-answer')).toHaveText(['项目模拟回答', '第二轮模拟回答']);
  expect(calls[0].commit).not.toBe(dev);
  expect(calls[1]).toMatchObject({ commit: dev, history: [{ question: '说明当前文件', answer: '项目模拟回答' }] });
});

test('loss of project access clears the conversation and does not retry (mock model)', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/portal/v1/repos/*/assistant', route => ++calls === 1
    ? route.fulfill({ json: mockAnswer('仅限项目成员的回答') })
    : route.fulfill({ status: 404, json: { error: { message: '项目不可访问' } } }));
  await openFile(page);
  const chat = page.getByRole('log', { name: '当前项目问答' });
  const input = page.getByRole('textbox', { name: '向 AI 提问' });
  await input.fill('第一个问题');
  await send(page).click();
  await expect(chat.getByText('仅限项目成员的回答')).toBeVisible();
  await input.fill('第二个问题');
  await send(page).click();
  await expect(page.locator('.ai-assistant').getByRole('alert')).toHaveText('项目不可访问');
  await expect(chat.locator('.ai-chat-turn')).toHaveCount(0);
  await expect(chat.getByRole('button', { name: '重试', exact: true })).toHaveCount(0);
  expect(calls).toBe(2);
});

test('375px assistant wraps questions, metadata and model text (mock model)', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/api/portal/v1/repos/*/assistant', route => route.fulfill({ json: mockAnswer('这是模拟回答。\n\n```ts\n' + 'long_text_without_spaces_'.repeat(40) + '\n```\n\n| 很长的列名 | 第二列 |\n| --- | --- |\n| ' + 'table_value_'.repeat(30) + ' | 测试 |') }));
  await openFile(page);
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('解释当前文件的用途');
  await send(page).click();
  await expect(page.locator('.ai-answer')).toContainText('这是模拟回答');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('assistant-mobile-mock.png'), fullPage: true });
});

test('AI status errors provide a retry instead of an enabled send button', async ({ page }) => {
  await openFile(page);
  await page.route('**/api/portal/v1/ai/status', route => route.fulfill({ status: 503, json: {} }));
  await page.reload();
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  await expect(page.locator('.ai-assistant [role="alert"]')).toContainText('无法读取 AI 配置');
  await expect(send(page)).toHaveCount(0);
  await page.route('**/api/portal/v1/ai/status', route => route.fulfill({ json: { configured: true, providerOrigin: 'https://model.example', model: 'test-model' } }));
  await page.getByRole('button', { name: '重试配置' }).click();
  await expect(send(page)).toHaveAccessibleDescription(/https:\/\/model\.example/);
});

test('assistant is opt-in and docks to the page right without covering desktop code', async ({ page }) => {
  await visitFile(page);
  const trigger = page.getByRole('button', { name: '打开 AI 助手', exact: true });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.ai-assistant')).toHaveCount(0);
  const before = await page.locator('.main-shell').boundingBox();
  await trigger.click();
  await settlePanel(page);
  const panel = page.getByRole('complementary', { name: 'AI 项目助手', exact: true });
  await expect(panel).toBeVisible();
  const bounds = await panel.boundingBox(), main = await page.locator('.main-shell').boundingBox();
  expect(bounds!.x + bounds!.width).toBe(1440);
  expect(bounds!.y).toBe(0); expect(bounds!.height).toBe(1000);
  expect(main!.x + main!.width).toBeLessThanOrEqual(bounds!.x + 1);
  expect(main!.width).toBeLessThan(before!.width);
  await page.getByRole('button', { name: '关闭 AI 项目助手', exact: true }).click();
  await expect(panel).toHaveCount(0); await expect(trigger).toBeFocused();
  const after = await page.locator('.main-shell').boundingBox();
  expect(after!.width).toBe(before!.width);
  await page.setViewportSize({ width: 1200, height: 900 });
  await trigger.click();
  await settlePanel(page);
  await expect(page.getByRole('dialog', { name: 'AI 项目助手', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.getByRole('button', { name: '关闭 AI 项目助手', exact: true }).click();
  await page.getByRole('link', { name: '我的项目', exact: true }).click();
  await expect(trigger).toHaveCount(0);
});

test('AI panel resizes with the pointer, remembers width and keeps the editor usable', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 1000 });
  await openFile(page);
  const input = page.getByRole('textbox', { name: '向 AI 提问' });
  await input.fill('调整面板时保留这个问题');
  const handle = page.getByRole('separator', { name: '调整 AI 协作面板宽度', exact: true });
  const panel = page.locator('.ai-assistant');
  const bounds = (await handle.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  await page.mouse.move(x, 160);
  await page.mouse.down();
  await page.mouse.move(x - 140, 160, { steps: 10 });
  await expect(handle).toHaveAttribute('aria-valuenow', '520');
  await expect(input).toBeFocused();
  await page.mouse.up();
  await expect(input).toHaveValue('调整面板时保留这个问题');
  expect(await page.evaluate(() => localStorage.getItem('luojia:assistant-width'))).toBe('520');
  const panelBounds = (await panel.boundingBox())!;
  const mainBounds = (await page.locator('.main-shell').boundingBox())!;
  expect(panelBounds.width).toBe(520);
  expect(mainBounds.x + mainBounds.width).toBeLessThanOrEqual(panelBounds.x + 1);
  await page.setViewportSize({ width: 1200, height: 1000 });
  await expect(page.getByRole('dialog', { name: 'AI 项目助手', exact: true })).toBeVisible();
  await expect(handle).toHaveCount(0);
  await page.getByRole('button', { name: '收起文件目录，扩大代码区', exact: true }).click();
  await expect(page.locator('.file-tree')).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'AI 项目助手', exact: true })).toBeVisible();
  expect(await page.locator('.code-main').evaluate(e => e.clientWidth)).toBeGreaterThanOrEqual(420);
  expect(await page.evaluate(() => localStorage.getItem('luojia:assistant-width'))).toBe('520');
  await page.setViewportSize({ width: 1700, height: 1000 });
  await expect(handle).toHaveAttribute('aria-valuenow', '520');
  await page.reload();
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  await expect(handle).toHaveAttribute('aria-valuenow', '520');
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(handle).toHaveAttribute('aria-valuenow', '536');
  await handle.dblclick();
  await expect(handle).toHaveAttribute('aria-valuenow', '380');
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await resetLayout(page);
  await expect(handle).toHaveAttribute('aria-valuenow', '380');
  expect(await page.evaluate(() => localStorage.getItem('luojia:assistant-width'))).toBeNull();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(handle).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'AI 项目助手', exact: true })).toBeVisible();
  expect((await panel.boundingBox())!.width).toBe(375);
});

test('closing and reopening preserves this file conversation but Escape closes the panel (mock model)', async ({ page }) => {
  await page.route('**/api/portal/v1/repos/*/assistant', route => route.fulfill({ json: mockAnswer('**保留当前问答**') }));
  await openFile(page);
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('解释');
  await send(page).click();
  await expect(page.locator('.ai-answer strong')).toHaveText('保留当前问答');
  await page.getByRole('button', { name: '关闭 AI 项目助手', exact: true }).click();
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  await expect(page.locator('.ai-answer strong')).toHaveText('保留当前问答');
  await page.keyboard.press('Escape');
  await expect(page.locator('.ai-assistant')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '打开 AI 助手', exact: true })).toBeFocused();
});

test('wide saved panels use an overlay before squeezing code; collapsing tree restores room without losing preferences', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('luojia:sidebar-width', '320');
    localStorage.setItem('luojia:tree-width', '480');
    localStorage.setItem('luojia:assistant-width', '520');
  });
  await openFile(page, false);
  await expect(page.getByRole('dialog', { name: 'AI 项目助手', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '收起文件目录，扩大代码区', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'AI 项目助手', exact: true })).toBeVisible();
  expect(await page.locator('.code-main').evaluate(e => e.clientWidth)).toBeGreaterThanOrEqual(420);
  expect(await page.evaluate(() => localStorage.getItem('luojia:tree-width'))).toBe('480');
  expect(await page.evaluate(() => localStorage.getItem('luojia:assistant-width'))).toBe('520');
  const breadcrumb = page.locator('.breadcrumb-site');
  expect((await breadcrumb.boundingBox())!.height).toBeLessThan(30);
});

test('mobile drawer traps focus, closes and restores the underlying page', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openFile(page);
  const panel = page.getByRole('dialog', { name: 'AI 项目助手', exact: true });
  await expect(panel).toHaveAttribute('aria-modal', 'true');
  await expect(page.locator('.main-shell')).toHaveAttribute('inert', '');
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('解释当前文件');
  const close = page.getByRole('button', { name: '关闭 AI 项目助手', exact: true });
  await close.focus(); await page.keyboard.press('Shift+Tab');
  await expect(send(page)).toBeFocused();
  await page.keyboard.press('Tab'); await expect(close).toBeFocused();
  const box = (await panel.boundingBox())!;
  expect(box.width).toBe(375);
  expect(box.y).toBeGreaterThan(0);
  expect(box.y + box.height).toBeCloseTo(812, 0);
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, value: 465 });
    viewport.dispatchEvent(new Event('resize'));
  });
  const aboveKeyboard = (await panel.boundingBox())!;
  expect(aboveKeyboard.y + aboveKeyboard.height).toBeCloseTo(465, 0);
  await expect(send(page)).toBeInViewport();
  await expect(page.getByRole('textbox', { name: '向 AI 提问' })).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.main-shell')).not.toHaveAttribute('inert', '');
  await expect(page.getByRole('button', { name: '打开 AI 助手', exact: true })).toBeFocused();
});

test('project source links navigate to pinned lines and follow-ups carry bounded history (mock model)', async ({ page }, info) => {
  let calls = 0;
  await page.route('**/api/portal/v1/repos/*/assistant', async route => {
    const body = route.request().postDataJSON(); calls++;
    if (calls === 2) {
      expect(body.path).toBe('src/main.py');
      expect(body.history).toHaveLength(1);
      expect(body.history[0].question).toBe('mean_temperature 的实现和测试在哪里？');
      expect(body.history[0].answer).toContain('src/main.py');
    }
    await route.fulfill({ json: mockAnswer(calls === 1 ? '## 跨文件分析（模拟）\n\n`src/main.py:L1-L21` 定义温度均值计算，`tests/test_main.py:L1-L5` 使用它。' : '它会在空输入时抛出 ValueError（模拟）。', body.path, body.commit) });
  });
  await openFile(page);
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('mean_temperature 的实现和测试在哪里？');
  await send(page).click();
  await page.locator('.ai-sources summary').click();
  const source = page.getByRole('link', { name: 'src/main.py:L1-L21', exact: true });
  const commit = new URL(page.url()).searchParams.get('ref');
  await expect(source).toHaveAttribute('href', `/repo/1?${new URLSearchParams({ ref: commit!, path: 'src/main.py' })}#L1`);
  await source.click();
  await expect(page.getByLabel('main.py 文件内容')).toBeVisible();
  await expect(page.locator('.ai-answer')).toContainText('跨文件分析');
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('它如何处理空输入？');
  await send(page).click();
  await expect(page.locator('.ai-answer').last()).toContainText('ValueError');
  await page.screenshot({ path: info.outputPath('project-assistant-desktop.png'), fullPage: true });
  await page.goto('/repo/2');
  await expect(page.getByRole('button', { name: '打开 AI 助手', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  await expect(page.locator('.ai-answer')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '向 AI 提问' })).toHaveValue('');
  expect(calls).toBe(2);
});

test('project questions remain available on binary files and file read errors', async ({ page }) => {
  await visitFile(page);
  await page.getByRole('button', { name: 'docs', exact: true }).click();
  await page.getByRole('button', { name: 'sample.bin', exact: true }).click();
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '向 AI 提问' })).toBeEnabled();
  await page.getByRole('button', { name: '关闭 AI 项目助手', exact: true }).click();
  await page.route('**/api/portal/v1/repos/*/file?**', route => route.fulfill({ status: 502, json: { error: { message: '读取文件失败' } } }));
  await page.getByRole('button', { name: '贡献指南.md', exact: true }).click();
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '向 AI 提问' })).toBeEnabled();
});

test('mobile project sources show coverage limits and close the drawer on navigation (mock model)', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/api/portal/v1/repos/*/assistant', route => {
    const body = route.request().postDataJSON(), result = mockAnswer('项目跨文件说明（模拟）。', body.path, body.commit);
    result.context.limited = true; result.context.omittedFiles = 4;
    result.context.reasons = ['部分文件因大小或扫描预算未读取'];
    return route.fulfill({ json: result });
  });
  await openFile(page);
  await page.getByRole('textbox', { name: '向 AI 提问' }).fill('解释项目');
  await send(page).click();
  await expect(page.locator('.ai-coverage')).toContainText('不能视为全项目完整审计');
  await page.locator('.ai-sources summary').click();
  await page.getByRole('link', { name: 'src/main.py:L1-L21', exact: true }).scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('project-assistant-mobile.png') });
  await page.getByRole('link', { name: 'src/main.py:L1-L21', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'AI 项目助手', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('main.py 文件内容')).toBeVisible();
  await expect(page.locator('.main-shell')).not.toHaveAttribute('inert', '');
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  await expect(page.locator('.ai-answer')).toContainText('项目跨文件说明');
});
