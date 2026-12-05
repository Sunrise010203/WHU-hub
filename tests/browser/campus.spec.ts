import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { expectSignedIn } from './ui-helpers';
import { gameZip } from '../fixtures/pages-zip';

const evidence = 'test-results/campus/evidence';
mkdirSync(evidence, { recursive: true });
const pagesRequirements = /index\.html.*200 个文件.*单文件.*5 MiB.*合计.*20 MiB.*本地构建/;
async function login(page: Page, user = 'lin') {
  await page.goto('/');
  await page.getByRole('button', { name: user === 'zhou' ? '周老师' : user === 'chen' ? '陈同学' : '进入示例工作台', exact: true }).click();
  await expectSignedIn(page);
}
async function createTask(page: Page, kind: 'assignment' | 'challenge') {
  const root = kind === 'assignment' ? '/teaching' : '/challenges';
  await page.goto(root);
  await page.getByRole('link', { name: kind === 'assignment' ? '发布作业' : '发布榜题', exact: true }).click();
  const title = `${kind === 'assignment' ? '浏览器课程作业' : '校园开发挑战'}-${Date.now()}`;
  await page.getByLabel('标题', { exact: true }).fill(title);
  await page.getByLabel('任务说明', { exact: true }).fill('完成温度统计并提供清晰的代码。');
  await page.getByLabel('验收标准', { exact: true }).fill('包含空输入处理。');
  if (kind === 'assignment') await page.getByLabel('指定学生用户名').fill('lin');
  await page.getByRole('button', { name: '确认发布', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  return new URL(page.url()).pathname;
}
async function pickVersion(page: Page, id = '2') {
  await page.getByLabel('提交项目', { exact: true }).selectOption(id);
  await page.getByRole('button', { name: '读取固定版本', exact: true }).click();
  await expect(page.getByText('已固定版本', { exact: false })).toBeVisible();
}
test('coursework: teacher publishes, student submits, teacher reads frozen code and writes feedback', async ({ page, browser, baseURL }) => {
  await login(page, 'zhou'); const path = await createTask(page, 'assignment');
  const student = await browser.newPage({ baseURL });
  try {
    await login(student); await student.goto(path); await pickVersion(student);
    await student.getByRole('checkbox', { name: /src\/main.py/ }).check();
    await student.getByLabel('提交说明', { exact: true }).fill('请老师批阅。');
    await student.getByRole('checkbox', { name: /我已核对 SHA/ }).check();
    await student.getByRole('button', { name: '确认正式提交', exact: true }).click();
    await expect(student.getByRole('status')).toContainText('已提交并保存固定版本');
    await page.reload(); await page.locator('.campus-submission-list a').first().click();
    await expect(page.getByLabel('src/main.py 提交快照')).toContainText('mean_temperature');
    await page.getByLabel('批阅结果', { exact: true }).selectOption('accepted');
    await page.getByLabel('反馈内容', { exact: true }).fill('代码清楚，通过验收。');
    await page.getByRole('button', { name: '保存反馈', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('反馈已保存');
    await student.goto(new URL(page.url()).pathname); await expect(student.getByText('代码清楚，通过验收。', { exact: true })).toBeVisible();
    await expect(student.getByLabel('反馈内容')).toHaveCount(0);
    await page.screenshot({ path: `${evidence}/teacher-feedback.png`, fullPage: true });
    const outsider = await browser.newPage({ baseURL });
    try { await login(outsider, 'chen'); await outsider.goto(path); await expect(outsider.getByRole('heading', { name: '正式提交作业' })).toHaveCount(0); await expect(outsider.getByRole('alert').first()).toBeVisible(); } finally { await outsider.close(); }
  } finally { await student.close(); }
});

test('challenge: student claims before submitting, teacher sees claimant and accepts work', async ({ page, browser, baseURL }) => {
  await login(page, 'zhou'); const path = await createTask(page, 'challenge');
  const student = await browser.newPage({ baseURL });
  try {
    await login(student); await student.goto(path);
    await expect(student.getByRole('button', { name: '确认正式提交' })).toHaveCount(0);
    await student.getByRole('button', { name: '我要揭榜', exact: true }).click();
    await expect(student.getByRole('heading', { name: '正式提交成果' })).toBeVisible();
    await pickVersion(student); await student.getByRole('checkbox', { name: /src\/main.py/ }).check();
    await student.getByRole('checkbox', { name: /我已核对 SHA/ }).check();
    await student.getByRole('button', { name: '确认正式提交', exact: true }).click();
    await expect(student.getByRole('status')).toContainText('已提交并保存固定版本');
    await page.reload(); await expect(page.getByText(/林同学（@lin）/)).toBeVisible();
    await page.locator('.campus-submission-list a').first().click();
    await page.getByLabel('批阅结果').selectOption('accepted'); await page.getByLabel('反馈内容').fill('成果符合榜题要求。');
    await page.getByRole('button', { name: '保存反馈', exact: true }).click();
    await expect(page.locator('.campus-review').getByText('通过验收', { exact: true })).toBeVisible();
  } finally { await student.close(); }
});

test('static hosting: publish, open real isolated origin, update, rollback and withdraw', async ({ page, browser }) => {
  await login(page); await page.goto('/sites'); await pickVersion(page, '1');
  await expect(page.getByText(pagesRequirements)).toBeVisible();
  await page.getByRole('checkbox', { name: /我已检查此目录/ }).check();
  await page.getByRole('button', { name: '发布所选版本' }).click();
  await expect(page.getByRole('heading', { name: '站点已发布', exact: true })).toBeVisible();
  const url = await page.locator('.campus-site-link').getAttribute('href'); expect(url).toBe(`http://127.0.0.1:${process.env.PAGES_PORT || '4482'}/s/1/`);
  const site = await browser.newPage();
  try {
    await site.goto(url!); await expect(site.getByRole('heading', { name: '我的校园作品' })).toBeVisible();
    expect(await site.evaluate(() => { try { return document.cookie; } catch { return 'isolated'; } })).toBe('isolated');
    expect(await site.evaluate(() => { try { localStorage.setItem('portal', 'x'); return 'unsafe'; } catch { return 'isolated'; } })).toBe('isolated');
    const response = await site.request.get(url!); expect(response.headers()['content-security-policy']).toContain('sandbox allow-scripts');
    const root = await site.request.head(new URL('/', url!).href, { maxRedirects: 0 });
    expect(root.status()).toBe(404);
    expect(root.headers()['content-security-policy']).toContain('sandbox allow-scripts');
    expect(root.headers()['cache-control']).toBe('no-store');
    expect(root.headers()['set-cookie']).toBeUndefined();
    await page.getByRole('checkbox', { name: /我已检查此目录/ }).check(); await page.getByRole('button', { name: '发布所选版本' }).click();
    await expect(page.locator('.campus-deployment')).toHaveCount(2);
    await page.getByRole('checkbox', { name: /我已检查此目录/ }).check(); await page.getByRole('button', { name: '恢复此版本' }).click();
    await expect(page.locator('.campus-deployment').nth(1)).toContainText('当前版本');
    await page.screenshot({ path: `${evidence}/static-site.png`, fullPage: true });
    await page.getByRole('checkbox', { name: /我已检查此目录/ }).check(); await page.getByRole('button', { name: '撤下站点' }).click();
    await expect(page.getByRole('heading', { name: '站点未发布 / 已撤下' })).toBeVisible();
    expect((await site.request.get(url!)).status()).toBe(404);
  } finally { await site.close(); }
});

test('home AI sends on click without a project and safely renders Markdown (mock model)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  let payload: Record<string, unknown> | null = null;
  let finishAnswer!: () => void;
  const waiting = new Promise<void>(resolve => { finishAnswer = resolve; });
  await page.route('**/api/portal/v1/ai/status', route => route.fulfill({ json: { configured: true, providerOrigin: 'https://browser-simulation.example', model: 'simulated-test-only' } }));
  await page.route('**/api/portal/v1/assistant', async route => {
    payload = route.request().postDataJSON();
    await waiting;
    return route.fulfill({ json: { answer: '## 网页入门\n\n从 HTML 开始。<script>alert(1)</script>', reasoning_content: '不应显示的推理内容' } });
  });
  await login(page);
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  const assistant = page.getByRole('region', { name: '首页 AI 问答', exact: true });
  await expect(assistant.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '发送问题', exact: true })).toBeDisabled();
  await page.getByLabel('向 AI 提问', { exact: true }).fill('如何制作网页');
  await expect(page.getByRole('button', { name: '发送问题', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: '发送问题', exact: true })).toHaveAccessibleDescription(/问题和近期对话.*browser-simulation\.example.*不含仓库内容/);
  expect(payload).toBeNull();
  await page.getByRole('button', { name: '发送问题', exact: true }).click();
  try {
    await expect(assistant.getByRole('list', { name: '首页 AI 对话' }).getByText('如何制作网页', { exact: true })).toBeVisible();
    await expect(assistant.getByRole('status')).toHaveText('正在思考');
    await expect(assistant.locator('.ai-chat-dots i').first()).toHaveCSS('animation-name', 'ai-chat-dot');
    await expect(page.getByLabel('向 AI 提问', { exact: true })).toHaveValue('');
    await expect(assistant.getByRole('heading', { name: '网页入门' })).toHaveCount(0);
    await page.locator('.home-assistant').screenshot({ path: `${evidence}/home-ai-thinking.png`, animations: 'disabled' });
  } finally { finishAnswer(); }
  await expect(page.getByRole('heading', { name: '网页入门', exact: true })).toBeVisible();
  await expect(assistant.getByRole('status')).toHaveCount(0);
  await expect(assistant.getByText('如何制作网页', { exact: true })).toHaveCount(1);
  await expect(assistant.getByText('不应显示的推理内容')).toHaveCount(0);
  expect(payload).toEqual({ question: '如何制作网页', history: [], consent: true });
  await expect(page.locator('.home-assistant .ai-answer script')).toHaveCount(0);
  await page.locator('.home-assistant').screenshot({ path: `${evidence}/home-ai.png`, animations: 'disabled' });
  await page.getByRole('radio', { name: '文档协作', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  await expect(assistant.getByRole('heading', { name: '网页入门', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '清空对话' }).click(); await expect(page.getByRole('heading', { name: '网页入门', exact: true })).toHaveCount(0);
});

test('document workbench AI keeps a failed message and retries it once on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const posts: unknown[] = [];
  let finishRetry!: () => void;
  const retrying = new Promise<void>(resolve => { finishRetry = resolve; });
  await page.route('**/api/portal/v1/ai/status', route => route.fulfill({ json: { configured: true, providerOrigin: 'https://browser-simulation.example', model: 'simulated-test-only' } }));
  await page.route('**/api/portal/v1/assistant', async route => {
    posts.push(route.request().postDataJSON());
    if (posts.length === 1) return route.fulfill({ status: 502, json: { error: { message: '模型暂时不可用' } } });
    await retrying;
    return route.fulfill({ json: { answer: '分支是指向某个提交的引用。' } });
  });
  await login(page);
  await page.getByRole('radio', { name: '文档协作', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '打开 AI 助手', exact: true }).click();
  const assistant = page.getByRole('region', { name: '首页 AI 问答', exact: true });
  await assistant.getByLabel('向 AI 提问').fill('什么是 Git 分支？');
  await assistant.getByRole('button', { name: '发送问题', exact: true }).click();
  await expect(assistant.getByRole('alert')).toHaveText('模型暂时不可用');
  await expect(assistant.getByText('什么是 Git 分支？', { exact: true })).toHaveCount(1);
  await assistant.getByRole('button', { name: '重试', exact: true }).click();
  try {
    await expect(assistant.getByRole('status')).toHaveText('正在思考');
    await expect(assistant.locator('.ai-chat-dots i').first()).toHaveCSS('animation-name', 'none');
  } finally { finishRetry(); }
  await expect(assistant.getByText('分支是指向某个提交的引用。')).toBeVisible();
  await expect(assistant.getByText('什么是 Git 分支？', { exact: true })).toHaveCount(1);
  await expect(assistant.getByRole('alert')).toHaveCount(0);
  expect(posts).toEqual(Array(2).fill({ question: '什么是 Git 分支？', consent: true, history: [] }));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.locator('.home-assistant').screenshot({ path: `${evidence}/home-ai-mobile.png`, animations: 'disabled' });
});

test('mobile: campus pages fit the screen and stay discoverable in More', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await login(page);
  await page.screenshot({ path: `${evidence}/mobile-home.png`, fullPage: true });
  for (const path of ['/teaching', '/challenges', '/sites']) {
    await page.goto(path); await expect(page.locator('h1')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  await page.getByRole('button', { name: '打开导航' }).click();
  await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '更多', exact: true }).click();
  for (const name of ['课程作业', '揭榜挂帅', '静态网站']) await expect(page.getByRole('main').getByRole('link', { name: new RegExp(name) })).toBeVisible();
});

for (const width of [1440, 390]) {
  test(`Pages navigation: both modes open static hosting at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 }); await login(page);
    for (const mode of ['文档协作', '代码协作']) {
      await page.goto('/');
      const modeSwitch = page.getByRole('radio', { name: mode, exact: true });
      await modeSwitch.click(); await expect(modeSwitch).toHaveAttribute('aria-checked', 'true');
      if (width === 390) await page.getByRole('button', { name: '打开导航' }).click();
      await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '更多', exact: true }).click();
      await page.getByRole('main').getByRole('link', { name: /静态网站/ }).click();
      await expect(page).toHaveURL(/\/sites$/);
      await expect(page.getByRole('heading', { name: '静态网站托管', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
  });
}

test('Pages settings: save branch source, real resources, failed source retains site, rollback pauses updates', async ({ page, browser }) => {
  await login(page); await page.goto('/repo/1/settings');
  await page.getByRole('navigation', { name: '项目设置分类' }).getByRole('link', { name: 'Pages', exact: true }).click();
  await expect(page.getByRole('heading', { name: '把项目变成可以访问的网站' })).toBeVisible();
  await expect(page.getByText(pagesRequirements)).toBeVisible();
  const sourceConsent = page.getByRole('checkbox', { name: /我同意将此分支当前及后续提交/ });
  await page.getByLabel('发布目录', { exact: true }).fill('site');
  await expect(page.getByRole('button', { name: '保存并部署', exact: true })).toBeDisabled();
  await sourceConsent.check(); await page.getByRole('button', { name: '保存并部署', exact: true }).click();
  await expect(page.getByRole('heading', { name: '你的网站已上线' })).toBeVisible();
  const first = await (await page.request.get('/api/portal/v1/sites/1')).json(), site = await browser.newPage();
  try {
    await site.goto(first.url); await expect(site.getByText('网页资源已加载：JavaScript 模块与 JSON 请求正常。', { exact: true })).toBeVisible();
    await expect(site.locator('h1')).toHaveCSS('color', 'rgb(17, 87, 64)');
    expect((await site.request.get(`${first.url}missing`)).status()).toBe(404);
    await page.goto('/sites'); await pickVersion(page, '1');
    await page.getByLabel('静态目录', { exact: true }).fill('missing-folder');
    await page.getByRole('checkbox', { name: /我已检查此目录/ }).check();
    await page.getByRole('button', { name: '发布所选版本' }).click();
    await expect(page.getByRole('alert').filter({ hasText: '没有找到静态文件' })).toBeVisible();
    const afterRejected = await (await page.request.get('/api/portal/v1/sites/1')).json();
    expect(afterRejected.activeId).toBe(first.activeId);
    expect(afterRejected.source).toMatchObject({ enabled: true, revision: first.source.revision });
    await page.goto('/repo/1/settings/pages');
    await page.getByLabel('发布目录', { exact: true }).fill('docs'); await sourceConsent.check(); await page.getByRole('button', { name: '保存并部署', exact: true }).click();
    await expect(page.locator('.pages-run').first()).toContainText('部署失败');
    expect((await (await page.request.get('/api/portal/v1/sites/1')).json()).activeId).toBe(first.activeId);
    await page.locator('.pages-run').first().locator('summary').click(); await expect(page.getByLabel('部署日志').first()).toContainText('敏感文件');
    await page.getByLabel('发布目录', { exact: true }).fill('site'); await page.getByLabel('发布分支', { exact: true }).selectOption('develop'); await sourceConsent.check();
    await page.getByRole('button', { name: '保存并部署', exact: true }).click(); await expect(page.locator('.pages-run').first()).toContainText('部署成功');
    await page.getByRole('checkbox', { name: /我确认切换或撤下站点/ }).check();
    await page.locator('.campus-deployment').filter({ hasText: first.deployments[0].commitSha.slice(0, 8) }).getByRole('button', { name: '恢复此版本' }).first().click();
    await expect(page.getByText(/自动部署未开启或已暂停/)).toBeVisible();
    const rolled = await (await page.request.get('/api/portal/v1/sites/1')).json(); expect(rolled.activeId).toBe(first.activeId); expect(rolled.source.enabled).toBe(false);
    await page.screenshot({ path: `${evidence}/pages-settings.png`, fullPage: true });
    await page.getByRole('checkbox', { name: /我确认切换或撤下站点/ }).check(); await page.getByRole('button', { name: '撤下站点', exact: true }).click();
    await expect(page.getByRole('heading', { name: '从选择发布分支开始' })).toBeVisible();
  } finally { await site.close(); }
});

test('Pages settings: private projects cannot enable a source and mobile controls fit', async ({ page }) => {
  await login(page); await page.goto('/repo/3/settings/pages');
  await expect(page.getByRole('button', { name: '保存并部署', exact: true })).toBeDisabled();
  await expect(page.getByText('私有、课程作业或归档项目不能发布。', { exact: false })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/repo/1/settings/pages');
  await expect(page.getByLabel('发布目录', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: `${evidence}/pages-mobile.png`, fullPage: true });
});

test('Pages quick game: publish from project and ZIP, share a playable link and keep it on failure', async ({ page, browser }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('clipboard blocked'); } } }));
  await login(page);
  await page.goto('/repo/1/settings/pages');
  const quick = page.getByRole('region', { name: '快捷发布小游戏' });
  const publish = quick.getByRole('button', { name: '发布并生成链接' });
  const consent = quick.getByRole('checkbox', { name: /我确认将所选内容公开/ });
  await expect(quick.getByText('将发布目录')).toContainText('site');
  await expect(publish).toBeDisabled();
  await consent.check();
  await publish.click();
  await expect(quick.getByRole('status').filter({ hasText: '发布成功' })).toBeVisible();
  const open = page.getByRole('link', { name: '打开试玩' });
  const url = (await open.getAttribute('href'))!;
  await page.getByRole('button', { name: '复制链接' }).click();
  await expect(page.getByText('无法自动复制，请选中上方文字手动复制。')).toBeVisible();
  await expect(quick.getByRole('link', { name: url, exact: true })).toBeVisible();
  const desktop = await browser.newPage(), touch = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    await desktop.goto(url);
    await expect(desktop.getByText('网页资源已加载：JavaScript 模块与 JSON 请求正常。')).toBeVisible();
    await desktop.keyboard.press('Space');
    await expect(desktop.getByText('得分：1 / 3')).toBeVisible();
    const files = await Promise.all(['index.html', 'app.js', 'data.json'].map(async name =>
      ({ name: 'game/' + name, data: await (await desktop.request.get(url + name)).body() })));
    await quick.getByRole('button', { name: '从电脑发布' }).click();
    await quick.getByLabel('游戏文件（HTML 或 ZIP）').setInputFiles({ name: 'game.zip', mimeType: 'application/zip', buffer: gameZip(files) });
    await consent.check(); await publish.click();
    await expect(quick.getByRole('status').filter({ hasText: '发布成功' })).toBeVisible();
    await expect(open).toHaveAttribute('href', url);
    await expect(page.getByText('当前版本 · 电脑上传')).toBeVisible();
    const tutorial = quick.locator('details', { hasText: '第一次发布小游戏？' });
    await expect(tutorial.getByRole('button', { name: '复制 AI 提示词' })).toBeHidden();
    await tutorial.locator('summary').click();
    await expect(tutorial.getByRole('button', { name: '复制 AI 提示词' })).toBeVisible();
    await quick.screenshot({ path: `${evidence}/pages-quick-game.png` });
    await touch.goto(url);
    await expect(touch.getByText('网页资源已加载：JavaScript 模块与 JSON 请求正常。')).toBeVisible();
    for (let i = 0; i < 3; i++) await touch.getByRole('button', { name: '点按得分' }).tap();
    await expect(touch.getByText('过关！')).toBeVisible();
    await quick.getByLabel('游戏文件（HTML 或 ZIP）').setInputFiles({ name: 'too-big.html', mimeType: 'text/html', buffer: Buffer.alloc(5 * 1024 ** 2 + 1) });
    await expect(quick.getByRole('alert')).toContainText('过大');
    await expect(publish).toBeDisabled();
    await quick.getByLabel('游戏文件（HTML 或 ZIP）').setInputFiles({ name: 'bad.zip', mimeType: 'application/zip', buffer: Buffer.from('invalid archive') });
    await consent.check(); await publish.click();
    await expect(quick.getByRole('alert')).toContainText('无法读取 ZIP');
    await expect(quick.getByText('发布成功', { exact: false })).toHaveCount(0);
    await expect(open).toHaveAttribute('href', url);
    await touch.reload(); await expect(touch.getByRole('heading', { name: '珞珈三连击' })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(tutorial.getByText(/包太大/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally { await desktop.close(); await touch.close(); }
});
