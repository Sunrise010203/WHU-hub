const { chromium } = require('playwright');
const { expect } = require('@playwright/test');
const { readFileSync, writeFileSync } = require('node:fs');
const { performance } = require('node:perf_hooks');

// Run against scripts/start-collaboration.mjs and its seeded local test accounts.
const local = 'http://127.0.0.1:4280';
const testData = JSON.parse(readFileSync('.runtime/native-gitea/local-credentials.json', 'utf8'));
const wait = { timeout: 15000 };

async function login(browser, account) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(local);
  await page.getByRole('link', { name: '登录协作平台', exact: true }).click();
  await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(account.login);
  await page.getByLabel(/^(密码|Password)$/).fill(account.password);
  await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
  await page.waitForURL(url => url.pathname === '/login/oauth/authorize' || url.port === '4280');
  if (new URL(page.url()).port !== '4280') await page.getByRole('button', { name: /授权|Authorize/ }).click();
  await page.waitForURL(local + '/', wait);
  return page;
}

async function sample(page, repo, label, cold) {
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  if (cold) await session.send('Network.clearBrowserCache');
  await session.send('Network.setCacheDisabled', { cacheDisabled: cold });
  const reads = {};
  const onRequest = req => {
    const url = new URL(req.url());
    const root = '/api/portal/v1/repos/' + repo.id;
    if (url.pathname === root || ['tree', 'browse', 'file'].some(route => url.pathname === root + '/' + route)) {
      const kind = url.pathname === root ? 'repo' : url.pathname.split('/').at(-1);
      reads[kind] = (reads[kind] || 0) + 1;
    }
  };
  page.on('request', onRequest);
  const started = performance.now();
  const repoPath = '/repo/' + repo.id;
  await page.goto(local + repoPath + (label === 'home' ? '?view=documents&browse=1' : '?view=code&path=src%2Fmain.py'), { waitUntil: 'commit' });
  await expect(page.getByRole('heading', { name: repo.name, exact: true })).toBeVisible(wait);
  if (label === 'home') {
    const list = page.getByRole('region', { name: '项目文件', exact: true });
    await expect(list.getByRole('link', { name: 'README.md', exact: true })).toBeVisible(wait);
    await expect(list.getByRole('link', { name: '查看项目版本', exact: true })).toBeEnabled(wait);
  } else {
    await expect(page.getByRole('button', { name: 'src', exact: true })).toBeVisible(wait);
    await expect(page.getByLabel('main.py 文件内容')).toContainText('def greeting', wait);
    await expect(page.getByRole('button', { name: '固定版本链接', exact: true })).toBeEnabled(wait);
  }
  const ms = Math.round(performance.now() - started);
  await page.waitForLoadState('load');
  page.off('request', onRequest);
  await session.detach();
  return { label, cold, ms, reads };
}

(async () => {
  const mode = process.argv[2] || 'candidate';
  if (!['baseline', 'candidate'].includes(mode)) throw new Error('Use baseline or candidate');
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const anonymous = await browser.newPage();
    if (mode === 'candidate') {
      const denied = await anonymous.request.get(local + '/api/portal/v1/repos/' + testData.repo.id + '/browse?readme=1');
      expect(denied.status()).toBe(401);
    }
    await anonymous.close();
    const page = await login(browser, testData.users.lin);
    const all = [];
    for (let i = 0; i < 3; i++) {
      for (const label of ['home', 'code']) {
        all.push(await sample(page, testData.repo, label, true));
        all.push(await sample(page, testData.repo, label, false));
      }
    }
    if (mode === 'candidate') {
      for (const result of all) {
        expect(result.reads).toEqual({ repo: 1, browse: 1 });
        expect(result.ms).toBeLessThan(3000);
      }
      const fixedUrl = new URL(page.url());
      const commit = fixedUrl.searchParams.get('ref');
      expect(commit).toMatch(/^[a-f0-9]{40}$/);
      const api = local + '/api/portal/v1/repos/' + testData.repo.id;
      const [browse, file] = await Promise.all([
        page.request.get(api + '/browse?ref=' + commit + '&path=src%2Fmain.py'),
        page.request.get(api + '/file?commit=' + commit + '&path=src%2Fmain.py'),
      ]);
      expect(browse.ok() && file.ok()).toBe(true);
      const bundled = await browse.json();
      expect(bundled.commitSha).toBe(commit);
      expect(bundled.initialFile).toEqual(await file.json());
      const missing = await page.request.get(api + '/browse?ref=' + commit + '&path=absent.txt');
      expect(missing.ok()).toBe(true);
      const directoryOnly = await missing.json();
      expect(directoryOnly.commitSha).toBe(commit);
      expect(directoryOnly.initialFile).toBeUndefined();

      const outsider = await login(browser, testData.users.chen);
      const blocked = await outsider.request.get(api + '/browse?readme=1');
      expect(blocked.status()).toBe(404);
      await outsider.close();

      const projects = await page.request.get(local + '/api/portal/v1/workspace/repos?scope=mine');
      const listing = await page.request.get(local + '/api/portal/v1/repos?scope=mine');
      expect(projects.ok() && listing.ok()).toBe(true);
      const item = (await projects.json()).items.find(item => item.repository.id === testData.repo.id).repository;
      const regular = (await listing.json()).items.find(repo => repo.id === testData.repo.id);
      expect(item.language).toBe('Python');
      expect(item.language).toBe(regular.language);
    }
    writeFileSync('.runtime/p1-' + mode + '.json', JSON.stringify(all, null, 2));
    console.log(mode, JSON.stringify(all));
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
