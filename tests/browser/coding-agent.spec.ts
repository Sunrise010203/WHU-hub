import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import type { AgentTask } from '../../shared/contracts';
const evidence = process.env.COLLAB_EVIDENCE_DIR || 'test-results/agent-evidence'; mkdirSync(evidence, { recursive: true });
async function login(page: Page, reader = false) { await page.goto('/'); await page.getByRole('button', { name: reader ? '陈同学' : '进入示例工作台', exact: true }).click(); await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible(); await page.getByRole('radio', { name: '代码协作', exact: true }).click(); }
async function project(page: Page) {
  const me = await (await page.request.get('/api/portal/v1/me')).json();
  const response = await page.request.post('/api/portal/v1/repos', { headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': me.csrfToken }, data: { name: `agent-${Date.now()}`, description: 'Explicitly mocked agent UI fixture', visibility: 'private' } }); expect(response.ok()).toBeTruthy(); return response.json();
}
const taskFor = (repoId: number): AgentTask => ({ id: '12345678-1234-1234-1234-123456789abc', repoId, userId: 1, createdAt: new Date().toISOString(), base: 'main', baseSha: 'a'.repeat(40), instruction: '修正值', summary: '## 模拟修改提案\n**这不是实际模型输出或执行结果。**', changes: [{ path: 'src/value.js', before: 'export const value = 1;\n', after: 'export const value = 2;\n' }, { path: 'src/extra.js', before: null, after: 'export const extra = true;\n' }], digest: 'b'.repeat(64), state: 'proposed', branch: 'agent/task-12345678-1234-1234-1234-123456789abc' });

test('Agent disabled state is explicit and read-only users cannot access task controls', async ({ page }) => {
  await login(page); const repo = await project(page); await page.goto(`/repo/${repo.id}/agent`);
  await expect(page.getByRole('heading', { name: '本机 Coding Agent（VS Code 扩展 v0.23.2）', exact: true })).toBeVisible();
  const download = page.getByRole('link', { name: '下载 VS Code 扩展（v0.23.2）', exact: true });
  await expect(download).toHaveAttribute('href', '/downloads/whuhub-native-workbench-preview-0.23.2.vsix');
  await expect(download).toHaveAttribute('download', 'whuhub-native-workbench-preview-0.23.2.vsix');
  await expect(page.getByRole('link', { name: '查看完整图文教程', exact: true })).toHaveAttribute('href', '/help?topic=coding-agent');
  await expect(page.locator('.vsix-agent-steps li')).toHaveCount(4);
  await expect(page.getByText(/Coding Agent 尚未启用/)).toBeVisible();
  await expect(page.getByRole('button', { name: '生成修改提案' })).toHaveCount(0);
  await expect(page.locator('.ai-assistant')).toHaveCount(0);
  await page.getByRole('button', { name: '退出登录' }).click(); await login(page, true); await page.goto('/repo/1/agent');
  await expect(page.getByRole('alert')).toHaveText('需要项目写入权限。');
  await expect(page.getByRole('link', { name: 'Coding Agent', exact: true })).toHaveCount(0);
});

test('mock agent UI binds human approvals, renders safe full-file changes and publishes only after verification', async ({ page }) => {
  await login(page); const repo = await project(page); let task = taskFor(repo.id), generated = false;
  await page.route(`**/api/portal/v1/repos/${repo.id}/agent/**`, async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path.endsWith('/status')) return route.fulfill({ json: { enabled: true, verifier: true, profile: 'node-test', modelOrigin: 'https://model.invalid', verifierOrigin: 'https://sandbox.invalid' } });
    if (req.method() === 'GET' && path.endsWith('/tasks')) return route.fulfill({ json: { items: generated ? [{ id: task.id, instruction: task.instruction, state: task.state, createdAt: task.createdAt, digest: task.digest }] : [] } });
    if (req.method() === 'GET') return route.fulfill({ json: task });
    const body = req.postDataJSON();
    if (path.endsWith('/tasks')) { expect(body.consent).toBe(true); expect(body.paths).toEqual(['src/value.js', 'src/extra.js']); generated = true; }
    else if (path.endsWith('/verify')) { expect(body).toEqual({ digest: task.digest, approve: true, consent: true }); task = { ...task, state: 'verified', verification: { passed: true, profile: 'node-test', checkedAt: new Date().toISOString(), message: '显式模拟隔离验证通过，未执行项目代码。' } }; }
    else if (path.endsWith('/publish')) { expect(body).toEqual({ digest: task.digest, confirm: true }); task = { ...task, state: 'published', pullNumber: 7 }; }
    return route.fulfill({ json: task });
  });
  await page.goto(`/repo/${repo.id}/agent`); await page.getByLabel('任务说明', { exact: true }).fill('修正值');
  await page.getByLabel('允许修改的文件', { exact: false }).fill('src/value.js\nsrc/extra.js');
  await expect(page.getByRole('button', { name: '生成修改提案' })).toBeDisabled();
  await page.getByRole('checkbox', { name: /同意将任务、关联 Issue/ }).check(); await page.getByRole('button', { name: '生成修改提案' }).click();
  await expect(page.getByRole('heading', { name: '模拟修改提案' })).toBeVisible(); await expect(page.locator('.agent-diff pre')).toContainText(['export const value = 1;', 'export const value = 2;', '（文件不存在）', 'export const extra = true;']);
  await expect(page.getByRole('button', { name: '确认并隔离验证' })).toBeDisabled(); await expect(page.getByRole('button', { name: '创建新分支和 PR' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /我已审核以上全部差异/ }).check(); await page.getByRole('button', { name: '确认并隔离验证' }).click();
  await expect(page.getByRole('heading', { name: '验证通过，待发布确认' })).toBeVisible(); await expect(page.getByRole('button', { name: '创建新分支和 PR' })).toBeDisabled();
  await page.screenshot({ path: `${evidence}/agent-ui-mock-desktop.png`, fullPage: true });
  await page.setViewportSize({ width: 375, height: 900 }); await expect(page.locator('.sidebar')).not.toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); }); await page.screenshot({ path: `${evidence}/agent-ui-mock-mobile-375.png`, fullPage: true });
  await page.getByRole('checkbox', { name: /确认将当前提案提交到新分支并创建 PR/ }).check(); await page.getByRole('button', { name: '创建新分支和 PR' }).click();
  await expect(page.getByRole('heading', { name: '已创建 PR' })).toBeVisible(); await expect(page.getByRole('link', { name: '查看 PR #7' })).toHaveAttribute('href', `/repo/${repo.id}/pulls/7`);
  await page.reload(); await page.getByRole('button', { name: /修正值 · 已创建 PR/ }).click(); await expect(page.getByRole('link', { name: '查看 PR #7' })).toBeVisible();
});

test('failed verification and stale-base errors cannot expose publish controls', async ({ page }) => {
  await login(page); const repo = await project(page), task = taskFor(repo.id);
  await page.route(`**/api/portal/v1/repos/${repo.id}/agent/**`, async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path.endsWith('/status')) return route.fulfill({ json: { enabled: true, verifier: true, profile: 'node-test' } });
    if (req.method() === 'GET' && path.endsWith('/tasks')) return route.fulfill({ json: { items: [task] } });
    if (path.endsWith('/verify')) return route.fulfill({ status: 409, json: { error: { message: '目标分支已更新，请创建新任务并重新审核、验证。' } } });
    return route.fulfill({ json: { ...task, state: 'failed', error: '模拟隔离验证失败；没有执行任何本机代码。' } });
  });
  await page.goto(`/repo/${repo.id}/agent`); await page.getByRole('button', { name: /修正值 · 待人工审核/ }).click();
  await expect(page.getByRole('heading', { name: '未通过验证' })).toBeVisible(); await expect(page.getByRole('button', { name: '创建新分支和 PR' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /我已审核以上全部差异/ }).check(); await page.getByRole('button', { name: '确认并隔离验证' }).click();
  await expect(page.getByText('目标分支已更新，请创建新任务并重新审核、验证。', { exact: true })).toBeVisible();
});

test('More -> Coding Agent opens standalone download & tutorial hub directly without choosing a repository', async ({ page }) => {
  await login(page);
  await page.getByRole('navigation', { name: '主要导航', exact: true }).getByRole('link', { name: '更多', exact: true }).click();
  const catalogLink = page.locator('.tools-category a', { hasText: 'Coding Agent' });
  await expect(catalogLink).toHaveAttribute('href', '/coding-agent');
  await catalogLink.click();
  await expect(page).toHaveURL(/\/coding-agent$/);
  await expect(page.getByRole('heading', { name: 'Coding Agent', exact: true })).toBeVisible();
  const download = page.getByRole('link', { name: '下载 VS Code 扩展（v0.23.2）', exact: true });
  await expect(download).toHaveAttribute('href', '/downloads/whuhub-native-workbench-preview-0.23.2.vsix');
  await expect(download).toHaveAttribute('download', 'whuhub-native-workbench-preview-0.23.2.vsix');
  await expect(page.locator('.vsix-agent-steps li')).toHaveCount(4);
  await expect(page.getByRole('link', { name: '选择项目进入项目内 Coding Agent', exact: true })).toHaveAttribute('href', '/tools?tool=agent');
});

test('online Copilot Coding Agent accepts natural-language prompt without paths, supports followup and one-click PR', async ({ page }) => {
  await page.route('**/api/portal/v1/me', async route => {
    const res = await route.fetch();
    const data = await res.json();
    data.collaborationFeatures = { ...(data.collaborationFeatures || {}), copilotAgent: true };
    await route.fulfill({ json: data });
  });
  await login(page);
  const repo = await project(page);

  let session = {
    id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    repoId: repo.id,
    base: repo.defaultBranch || 'main',
    baseSha: 'a'.repeat(40),
    branch: 'agent/copilot-aaaaaaaa',
    instruction: '修复 README 描述',
    state: 'ready',
    fileCount: 1,
    digest: 'd'.repeat(64),
    summary: '已自动定位并更新 `README.md`。',
    messages: [
      { role: 'user', text: '修复 README 描述', at: new Date().toISOString() },
      { role: 'assistant', text: '已自动定位并更新 `README.md`。', at: new Date().toISOString() },
    ],
    steps: [
      { id: 's1', kind: 'plan', title: '分析需求并检索仓库结构', detail: '已索引 3 个文件', at: new Date().toISOString() },
      { id: 's2', kind: 'edit', title: '修改 README.md', at: new Date().toISOString() },
    ],
    changes: [{ path: 'README.md', before: '# Demo\n', after: '# 珞珈示例项目\n', added: 1, removed: 1 }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as any;
  let created = false;

  await page.route('**/api/portal/v1/copilot-agent/status', route =>
    route.fulfill({ json: { enabled: true, modelOrigin: 'https://api.deepseek.com', verifier: false, profiles: [] } }));
  await page.route(`**/api/portal/v1/repos/${repo.id}/copilot-agent/**`, async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'GET' && path.endsWith('/sessions')) {
      return route.fulfill({ json: { items: created ? [session] : [] } });
    }
    if (req.method() === 'POST' && path.endsWith('/sessions')) {
      const body = req.postDataJSON();
      expect(body.instruction).toBe('修复 README 描述');
      expect(body.paths).toBeUndefined();
      created = true;
      return route.fulfill({ status: 202, json: session });
    }
    if (req.method() === 'POST' && path.endsWith('/followup')) {
      const body = req.postDataJSON();
      session = {
        ...session,
        digest: 'e'.repeat(64),
        messages: [...session.messages, { role: 'user', text: body.instruction, at: new Date().toISOString() }, { role: 'assistant', text: '已补充副标题。', at: new Date().toISOString() }],
        changes: [{ path: 'README.md', before: '# Demo\n', after: '# 珞珈示例项目\n\n支持在线修改\n', added: 3, removed: 1 }],
      };
      return route.fulfill({ status: 202, json: session });
    }
    if (req.method() === 'POST' && path.endsWith('/publish')) {
      const body = req.postDataJSON();
      expect(body.digest).toBe('e'.repeat(64));
      session = { ...session, state: 'published', pullNumber: 9 };
      return route.fulfill({ json: session });
    }
    return route.fulfill({ json: session });
  });

  await page.goto(`/repo/${repo.id}/agent`);
  await expect(page.getByRole('heading', { name: '在线 Coding Agent（Copilot 对话式自动改代码）' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '网页服务端受控 Coding Agent（兼容入口）' })).toHaveCount(0);
  await expect(page.getByText(/网页服务端 Coding Agent 尚未启用/)).toHaveCount(0);
  await page.getByLabel('给在线 Coding Agent 的任务说明', { exact: true }).fill('修复 README 描述');
  await page.getByRole('button', { name: '发送给 Coding Agent', exact: true }).click();
  await expect(page.getByText('已自动定位并更新 README.md。')).toBeVisible();
  await expect(page.locator('.copilot-changes .agent-diff pre')).toContainText(['# Demo', '# 珞珈示例项目']);

  await page.getByLabel('继续追问或微调要求', { exact: true }).fill('加一行说明');
  await page.getByRole('button', { name: '继续修改', exact: true }).click();
  await expect(page.getByText('已补充副标题。')).toBeVisible();

  await page.getByRole('button', { name: '一键创建分支并提交 PR', exact: true }).click();
  await expect(page.getByRole('link', { name: '查看 PR #9', exact: true })).toHaveAttribute('href', `/repo/${repo.id}/pulls/9`);
});

test('/coding-agent standalone hub loads writable repos without 400 errors and runs Copilot session', async ({ page }) => {
  await page.route('**/api/portal/v1/me', async route => {
    const res = await route.fetch();
    const data = await res.json();
    data.collaborationFeatures = { ...(data.collaborationFeatures || {}), copilotAgent: true };
    await route.fulfill({ json: data });
  });
  await login(page);
  const repo = await project(page);

  const badResponses: string[] = [];
  page.on('response', res => {
    const url = res.url();
    if ((url.includes('/api/portal/v1/workspace/repos') || url.includes('/api/portal/v1/repos')) && res.status() >= 400) {
      badResponses.push(`${res.status()} ${url}`);
    }
  });

  const session = {
    id: '11111111-2222-3333-4444-555555555555',
    repoId: repo.id,
    base: repo.defaultBranch || 'main',
    baseSha: 'a'.repeat(40),
    branch: 'agent/copilot-11111111',
    instruction: '重构并补充中文注释',
    state: 'ready',
    fileCount: 1,
    digest: 'f'.repeat(64),
    summary: '已为 `README.md` 补充中文注释。',
    messages: [
      { role: 'user', text: '重构并补充中文注释', at: new Date().toISOString() },
      { role: 'assistant', text: '已为 `README.md` 补充中文注释。', at: new Date().toISOString() },
    ],
    steps: [{ id: 's1', kind: 'edit', title: '修改 README.md', at: new Date().toISOString() }],
    changes: [{ path: 'README.md', before: '# Demo\n', after: '# 示例仓库\n', added: 1, removed: 1 }],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as any;
  let created = false;

  await page.route('**/api/portal/v1/copilot-agent/status', route =>
    route.fulfill({ json: { enabled: true, modelOrigin: 'https://api.deepseek.com', verifier: false, profiles: [] } }));
  await page.route(`**/api/portal/v1/repos/${repo.id}/copilot-agent/**`, async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'GET' && path.endsWith('/sessions')) return route.fulfill({ json: { items: created ? [session] : [] } });
    if (req.method() === 'POST' && path.endsWith('/sessions')) {
      created = true;
      return route.fulfill({ status: 202, json: session });
    }
    return route.fulfill({ json: session });
  });

  const reposResponse = page.waitForResponse(res => res.url().includes('/api/portal/v1/repos?scope=mine&page=1&limit=50'));
  await page.goto('/coding-agent');
  expect((await reposResponse).status()).toBe(200);
  expect(badResponses).toEqual([]);

  const repoSelect = page.getByLabel('选择目标项目', { exact: true });
  await expect(repoSelect).toBeVisible();
  await repoSelect.selectOption(String(repo.id));

  await page.getByRole('button', { name: '重构并补充中文注释', exact: true }).click();
  await expect(page.getByLabel('给在线 Coding Agent 的任务说明', { exact: true })).toHaveValue('重构并补充中文注释');
  await page.getByRole('button', { name: '发送给 Coding Agent', exact: true }).click();
  await expect(page.getByText('已为 README.md 补充中文注释。')).toBeVisible();
  await expect(page.getByRole('button', { name: '一键创建分支并提交 PR', exact: true })).toBeVisible();
});
