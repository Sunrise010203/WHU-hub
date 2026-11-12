// Real four-scope OAuth API-only Wiki history acceptance, no new Wiki UI or mocked upstream.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyWikiHistoryPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, screenshots: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Wiki history acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'wiki-history-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_WIKI_ENABLED: 'true', WEB_WIKI_HISTORY_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true }); let completed = false, phase = 'startup';
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Wiki history OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage(); page.setDefaultTimeout(25000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, route: string, method = 'GET', data?: unknown, status = 200) => { const r = await s.page.request.fetch(api + route, { method, headers: s.headers, ...(data === undefined ? {} : { data }) }); assert.equal(r.status(), status, `${method} ${route}: ${r.status()} ${(await r.text()).slice(0, 180)}`); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    const repo = await service.create(owner, { name: 'wiki-history-oauth', description: 'PRIVATE-WIKI-HISTORY-REPO', visibility: 'private' }); evidence.repoId = repo.id; await service.setMember(owner, repo, member.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, pages = `/repos/${repo.id}/wiki/pages`, native = async (suffix: string, method = 'GET', data?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
    const refs = async () => (await native('/git/refs')).map((r: any) => [r.ref, r.object.sha]), refsBefore = await refs();
    const input = (title: string, n: number) => ({ title, content_base64: Buffer.from(`# PRIVATE ${title} ${n} 中文`).toString('base64'), message: `History ${title} ${n} 中文` });
    await native('/wiki/new', 'POST', input('Home', 0)); await native('/wiki/new', 'POST', input('Guide', 0));
    for (let n = 1; n <= 51; n++) await native('/wiki/page/Home', 'PATCH', input('Home', n));
    const current = await native('/wiki/page/Home'), historyUrl = pages + '/Home/history', expected = [...(await native('/wiki/revisions/Home?page=1')).commits, ...(await native('/wiki/revisions/Home?page=2')).commits].map((c: any) => ({ sha: c.sha, message: c.message }));
    await step('owner and ordinary reader see complete exact per-page history, without author/email/URL or writes', async () => {
      const expectedKeys = ['commits', 'complete', 'currentCommitSha', 'name', 'nonAtomic'];
      for (const s of [a, b]) { const r = await call(s, historyUrl); assert.deepEqual(Object.keys(r).sort(), expectedKeys); assert.equal(r.name, 'Home'); assert.equal(r.currentCommitSha, current.last_commit.sha); assert.equal(r.complete, true); assert.equal(r.nonAtomic, true); assert.deepEqual(r.commits, expected); assert.equal(r.commits.length, 52); assert.doesNotMatch(JSON.stringify(r), /author|commiter|email|html_url|https?:|@example.invalid/); }
      const guide = await call(b, pages + '/Guide/history'); assert.equal(guide.commits.length, 1); assert.ok(!expected.some((x: any) => x.sha === guide.commits[0].sha));
      evidence.history = { currentCommitSha: current.last_commit.sha, commits: expected, guideCommit: guide.commits[0].sha };
    });
    await step('existing Wiki content remains compatible, HEAD is bodyless, strict read input and write-off stay enforced', async () => {
      assert.equal((await call(b, pages)).pages.length, 2); assert.equal((await call(b, pages + '/Home')).page.body, '# PRIVATE Home 51 中文');
      const head = await b.page.request.head(api + historyUrl, { headers: b.headers }); assert.equal(head.status(), 200); assert.equal(await head.text(), ''); assert.equal(head.headers()['cache-control'], 'no-store, private');
      await call(b, historyUrl + '?page=1', 'GET', undefined, 400); await call(b, pages + '/bad%2Fname/history', 'GET', undefined, 400); await call(b, pages + '/Missing/history', 'GET', undefined, 404);
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(api + historyUrl, { method, headers: { ...b.headers, 'Content-Type': 'application/json' }, data: {} })).status(), 400);
      await call(a, pages, 'POST', {}, 503); await call(a, pages + '/Home', 'POST', {}, 503);
    });
    await step('archive keeps exact history readable; disabled and external Wiki are independently denied', async () => {
      const before = await call(b, historyUrl); await native('', 'PATCH', { archived: true }); assert.deepEqual(await call(b, historyUrl), before); await native('', 'PATCH', { archived: false });
      await native('', 'PATCH', { has_wiki: false }); await call(b, historyUrl, 'GET', undefined, 422);
      await native('', 'PATCH', { has_wiki: true }); assert.deepEqual(await call(b, historyUrl), before);
      const external = await service.create(owner, { name: 'wiki-history-external-oauth', description: '', visibility: 'private' }); await service.setMember(owner, external, member.user.login, 'read');
      await adapter.request(`/api/v1/repos/${external.owner}/${external.name}`, owner, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ has_wiki: true, external_wiki: { external_wiki_url: 'https://example.invalid/wiki' } }) }); await call(b, `/repos/${external.id}/wiki/pages/Home/history`, 'GET', undefined, 422); evidence.externalWikiRejected = true;
    });
    await step('existing mobile reader stays compatible, actual membership revocation clears private data, logout blocks history', async () => {
      await b.page.setViewportSize({ width: 375, height: 812 }); await b.page.goto(origin + `/repo/${repo.id}`); await expect(b.page.locator('.file-panel')).toBeVisible(); await expect(b.page.locator('.file-panel')).toContainText('PRIVATE-WIKI-HISTORY-REPO'); assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await b.page.screenshot({ path: path.join(work, 'wiki-history-existing-reader-mobile.png'), fullPage: true }); screenshots.push('wiki-history-existing-reader-mobile.png');
      await service.setMember(owner, repo, member.user.login, null); await call(b, historyUrl, 'GET', undefined, 404); await b.page.reload(); await expect(b.page.getByRole('alert').first()).toBeVisible(); await expect(b.page.locator('body')).not.toContainText('PRIVATE-WIKI-HISTORY-REPO');
      await a.page.request.post(origin + '/auth/logout', { headers: a.headers }); await call(a, historyUrl, 'GET', undefined, 401); assert.deepEqual(errors, []);
    });
    assert.deepEqual(await native('/wiki/page/Home'), current); assert.deepEqual(await refs(), refsBefore); evidence.refsUnchanged = true; completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event FROM security_audit WHERE event LIKE 'wiki.%'").all(); assert.deepEqual(rows, []); evidence.productWikiWrites = 0; } finally { db.close(); } }
    writeFileSync(path.join(work, 'wiki-history-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, screenshots, realOAuth: true, exactScopes: OAUTH_SCOPES, mocked: false, seededBusinessRows: false, newWikiUi: false, productionEnabled: false }, null, 2));
  }
  return `Wiki history real OAuth: ${checks.length} groups; read-only API plus existing mobile reader`;
}
