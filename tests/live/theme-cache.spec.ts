import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';

test('a browser retaining the incomplete theme receives the versioned palette', async ({ page }, testInfo) => {
  const credentials = JSON.parse(fs.readFileSync('.runtime/native-gitea/local-credentials.json', 'utf8'));
  const upstream = 'http://127.0.0.1:3180';
  let updated = false, legacyRequests = 0, revisionRequests = 0;
  // An HTTP proxy preserves browser caching. Playwright routing would disable it.
  // Only the previous incomplete CSS and old HTML link are simulated; the form,
  // scripts, new template and revision stylesheet come from the running Gitea.
  const proxy = http.createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url!, upstream).pathname;
      if (pathname === '/assets/css/theme-luojia.css') {
        legacyRequests++;
        response.writeHead(200, { 'Content-Type': 'text/css', 'Cache-Control': 'public, max-age=21600' });
        response.end(':root{--color-primary:#115740;--color-body:#fff;--color-box-body:#fff;--color-text:#253a33}');
        return;
      }
      if (pathname.includes('/luojia-palette-')) revisionRequests++;
      const result = await fetch(new URL(request.url!, upstream), {
        headers: { cookie: request.headers.cookie || '', 'accept-encoding': 'identity' }, redirect: 'manual',
      });
      const headers = Object.fromEntries(result.headers);
      for (const name of ['content-length', 'transfer-encoding', 'content-encoding', 'connection']) delete headers[name];
      let body = Buffer.from(await result.arrayBuffer());
      if (!updated && headers['content-type']?.includes('text/html')) {
        body = Buffer.from(body.toString().replace(/<link[^>]*data-luojia-theme-revision[^>]*>/g, ''));
      }
      response.writeHead(result.status, headers);
      response.end(body);
    } catch { response.writeHead(502); response.end('Test proxy upstream unavailable'); }
  });
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const address = proxy.address() as { port: number };
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    await page.goto(`${upstream}/user/login`);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(credentials.users.lin.login);
    await page.getByLabel(/^(密码|Password)$/).fill(credentials.users.lin.password);
    await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    await page.waitForURL(url => !url.pathname.includes('/user/login'));
    await page.goto(`${origin}/repo/create?cache-test=before`);
    const license = page.locator('.ui.dropdown').filter({ hasText: '选择授权许可文件' }).first();
    await license.click();
    const menu = license.locator('.menu');
    await expect(menu).toBeVisible();
    expect(await menu.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await page.screenshot({ path: testInfo.outputPath('license-warm-cache-before.png'), fullPage: true });
    const requestsBeforeUpdate = legacyRequests;
    expect(requestsBeforeUpdate).toBe(1);
    expect(revisionRequests).toBe(0);

    updated = true;
    // Ordinary navigation: no cache clearing and no hard reload.
    await page.goto(`${origin}/repo/create?cache-test=after`);
    await expect(page.locator('link[data-luojia-theme-revision]')).toHaveCount(1);
    await license.click();
    await expect(menu).toBeVisible();
    expect(await menu.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(248, 249, 251)');
    expect(legacyRequests).toBe(requestsBeforeUpdate);
    expect(revisionRequests).toBe(1);
    await page.screenshot({ path: testInfo.outputPath('license-warm-cache-fixed.png'), fullPage: true });
    await license.locator('input.search').fill('MIT');
    // Gitea debounces filtering; wait for unrelated choices to disappear.
    await expect(menu.locator('.item[data-value="0BSD"]')).toBeHidden();
    await menu.locator('.item[data-value="MIT"]').click();
    await expect(menu).toBeHidden();
    await expect(license.locator('input[type="hidden"]')).toHaveValue('MIT');
    await testInfo.attach('cache-evidence', {
      body: JSON.stringify({ legacyRequests, revisionRequests, oldCssStillCached: true, submitted: false }), contentType: 'application/json',
    });
  } finally {
    await page.goto('about:blank');
    proxy.closeAllConnections();
    await new Promise<void>((resolve, reject) => proxy.close(error => error ? reject(error) : resolve()));
  }
});
