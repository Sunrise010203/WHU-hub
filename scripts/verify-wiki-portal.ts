// Real four-scope OAuth API-only Wiki acceptance, no new Wiki UI or mocked upstream.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyWikiPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, screenshots: string[] = [], writes: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Wiki acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'wiki-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_WIKI_ENABLED: 'true', WEB_WIKI_WRITE_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true }); let completed = false, phase = 'startup';
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Wiki OAuth: ' + name); };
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
    const repo = await service.create(owner, { name: 'wiki-oauth', description: 'PRIVATE-WIKI-REPO', visibility: 'private' }); evidence.repoId = repo.id; await service.setMember(owner, repo, member.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, pages = `/repos/${repo.id}/wiki/pages`, native = async (suffix: string, method = 'GET', data?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
    const refs = async () => (await native('/git/refs')).map((r: any) => [r.ref, r.object.sha]), refsBefore = await refs();
    const confirm = (s: any, extra = {}) => ({ expectedRevision: s.revision, confirm: true, nonAtomic: true, ...extra });
    const create = async (s: typeof a, name: string, body: string, unavailable = false) => { const index = await call(s, pages), r = await call(s, pages, 'POST', confirm(index, { name, body, ...(unavailable ? { confirmUnavailable: true } : {}) }), 201); writes.push('wiki.created'); assert.equal(r.page.body, body); return r; };
    const edit = async (s: typeof a, name: string, body: string) => { const p = await call(s, pages + '/' + name), r = await call(s, pages + '/' + name, 'POST', confirm(p, { body })); writes.push('wiki.edited'); assert.equal(r.page.body, body); return r; };
    const remove = async (s: typeof a, name: string) => { const p = await call(s, pages + '/' + name), r = await call(s, pages + '/' + name + '/delete', 'POST', confirm(p, { confirmHistoryRetained: true })); writes.push('wiki.deleted'); assert.equal(r.historyRetained, true); assert.equal((await adapter.readRepositoryWikiPage(owner, repo, name)).status, 404); };
    let guide: any, homeNative: any, anchorNative: any, editedGuide: any;
    await step('unavailable is not empty; read cannot initialize, owner explicitly creates Home', async () => {
      const s = await call(b, pages); assert.equal(s.available, false); assert.equal(s.complete, false); assert.equal(s.pages, null); await call(b, pages, 'POST', confirm(s, { name: 'Home', body: 'denied', confirmUnavailable: true }), 403);
      const ownerIndex = await call(a, pages); await call(a, pages, 'POST', confirm(ownerIndex, { name: 'Home', body: 'missing confirmation' }), 400); await create(a, 'Home', '# PRIVATE-WIKI-HOME', true); homeNative = await native('/wiki/page/Home');
    });
    await step('reader sees exact Wiki projection; nonadmin writer creates Guide; owner creates independent Anchor', async () => {
      const index = await call(b, pages), p = await call(b, pages + '/Home'); assert.equal(index.complete, true); assert.equal(p.page.body, '# PRIVATE-WIKI-HOME'); assert.deepEqual(Object.keys(p.page).sort(), ['body', 'commitSha', 'name', 'title']); assert.doesNotMatch(JSON.stringify([index, p]), /sandbox-.*@|html_url|https?:|author|sidebar/);
      await service.setMember(owner, repo, member.user.login, 'write'); assert.equal((await adapter.repo(member, repo.id)).permissions.admin, false); guide = await create(b, 'Guide', '# Guide initial'); await create(a, 'Anchor', '# Anchor untouched'); anchorNative = await native('/wiki/page/Anchor');
    });
    await step('writer edits UTF8 body and canonical legacy slug without renaming or changing unrelated pages', async () => {
      editedGuide = await edit(b, 'Guide', '# Guide edited 中文'); assert.equal(Buffer.from((await native('/wiki/page/Guide')).content_base64, 'base64').toString(), '# Guide edited 中文');
      const legacy = await native('/wiki/new', 'POST', { title: 'Legacy Title', content_base64: Buffer.from('# Legacy page').toString('base64'), message: 'Fixture only' }); assert.equal(legacy.sub_url, 'Legacy-Title'); const r = await edit(b, 'Legacy-Title', '# Legacy edited'); assert.equal(r.page.name, 'Legacy-Title'); assert.equal(r.page.title, 'Legacy Title');
      const complex = await native('/wiki/new', 'POST', { title: 'Guide-2_Test', content_base64: Buffer.from('# Complex fixture').toString('base64'), message: 'Fixture only' }), complexPath = '/wiki/page/' + encodeURIComponent(complex.sub_url), complexSnapshot = await call(b, pages + '/' + complex.sub_url); await call(b, pages + '/' + complex.sub_url, 'POST', confirm(complexSnapshot, { body: 'must not rename' }), 422); assert.deepEqual(await native(complexPath), complex); await native(complexPath, 'DELETE'); evidence.complexEditRefusedWithoutChange = true;
      assert.deepEqual(await native('/wiki/page/Home'), homeNative); assert.deepEqual(await native('/wiki/page/Anchor'), anchorNative);
    });
    await step('stale actor/content revisions, no-op, CSRF and read-only edits/deletion are refused', async () => {
      await call(b, pages + '/Guide', 'POST', confirm(guide, { body: 'stale' }), 409); const ownerSnapshot = await call(a, pages + '/Guide'); await call(b, pages + '/Guide', 'POST', confirm(ownerSnapshot, { body: 'borrowed' }), 409);
      const own = await call(b, pages + '/Guide'); await call(b, pages + '/Guide', 'POST', confirm(own, { body: own.page.body }), 409); await call(b, pages + '/Guide/delete', 'POST', confirm(own), 400);
      assert.equal((await b.page.request.post(api + pages, { headers: { ...b.headers, 'X-CSRF-Token': '' }, data: {} })).status(), 403);
      await service.setMember(owner, repo, member.user.login, 'read'); await call(b, pages + '/Guide'); await call(b, pages + '/Guide', 'POST', confirm(own, { body: 'denied' }), 403); await call(b, pages + '/Guide/delete', 'POST', confirm(own, { confirmHistoryRetained: true }), 403); await service.setMember(owner, repo, member.user.login, 'write');
    });
    await step('archived reads allowed; archive, disabled and external Wiki independently stop writes', async () => {
      const s = await call(b, pages), p = await call(b, pages + '/Guide'); await native('', 'PATCH', { archived: true }); await call(b, pages + '/Guide');
      for (const [url, v] of [[pages, confirm(s, { name: 'Denied', body: 'denied' })], [pages + '/Guide', confirm(p, { body: 'denied' })], [pages + '/Guide/delete', confirm(p, { confirmHistoryRetained: true })]] as const) await call(b, url, 'POST', v, 409);
      await native('', 'PATCH', { archived: false }); await native('', 'PATCH', { has_wiki: false }); await call(b, pages, 'GET', undefined, 422); for (const [url, v] of [[pages, confirm(s, { name: 'Denied', body: 'denied' })], [pages + '/Guide', confirm(p, { body: 'denied' })], [pages + '/Guide/delete', confirm(p, { confirmHistoryRetained: true })]] as const) await call(b, url, 'POST', v, 422); await native('', 'PATCH', { has_wiki: true });
      const external = await service.create(owner, { name: 'wiki-external-fixture', description: '', visibility: 'private' }); await service.setMember(owner, external, member.user.login, 'write'); await adapter.request(`/api/v1/repos/${external.owner}/${external.name}`, owner, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ has_wiki: true, external_wiki: { external_wiki_url: 'https://example.invalid/wiki' } }) }); const externalPages = `/repos/${external.id}/wiki/pages`; await call(b, externalPages, 'GET', undefined, 422); for (const [url, v] of [[externalPages, confirm(s, { name: 'Denied', body: 'denied' })], [externalPages + '/Home', confirm(p, { body: 'denied' })], [externalPages + '/Home/delete', confirm(p, { confirmHistoryRetained: true })]] as const) await call(b, url, 'POST', v, 422); evidence.externalWikiRejected = true;
    });
    await step('writer deletes only Guide; native Wiki Git history retains content and main refs remain unchanged', async () => {
      await remove(b, 'Guide'); assert.deepEqual(await native('/wiki/page/Home'), homeNative); assert.deepEqual(await native('/wiki/page/Anchor'), anchorNative); assert.deepEqual(await refs(), refsBefore);
      const retained = execFileSync('git', ['--git-dir', path.join(work, 'repositories', repo.owner, repo.name + '.wiki.git'), 'show', editedGuide.page.commitSha + ':Guide.md'], { encoding: 'utf8', windowsHide: true }); assert.equal(retained, '# Guide edited 中文'); evidence.deletedContentRetained = true;
    });
    await step('owner and writer delete remaining pages; proven initialized empty Wiki differs from unavailable and can create again', async () => {
      await remove(a, 'Legacy-Title'); await remove(a, 'Anchor'); await remove(b, 'Home'); const empty = await call(b, pages); assert.equal(empty.available, true); assert.equal(empty.complete, true); assert.deepEqual(empty.pages, []); await create(b, 'Home', '# Recreated Wiki Home'); assert.deepEqual(await refs(), refsBefore);
    });
    await step('existing mobile code reader stays compatible; private revocation clears content; logout blocks Wiki reads', async () => {
      await b.page.setViewportSize({ width: 375, height: 812 }); await b.page.goto(origin + `/repo/${repo.id}`); await expect(b.page.locator('.file-panel')).toBeVisible(); await expect(b.page.locator('.file-panel')).toContainText('PRIVATE-WIKI-REPO'); assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await b.page.screenshot({ path: path.join(work, 'wiki-existing-reader-mobile.png'), fullPage: true }); screenshots.push('wiki-existing-reader-mobile.png');
      await service.setMember(owner, repo, member.user.login, null); await call(b, pages, 'GET', undefined, 404); await call(b, pages + '/Home', 'GET', undefined, 404); await b.page.reload(); await expect(b.page.getByRole('alert').first()).toBeVisible(); await expect(b.page.locator('body')).not.toContainText('PRIVATE-WIKI-REPO');
      await a.page.request.post(origin + '/auth/logout', { headers: a.headers }); await call(a, pages, 'GET', undefined, 401); assert.deepEqual(errors, []);
    });
    evidence.writeOperations = writes; completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT repo,event,actor,detail FROM security_audit WHERE event IN ('wiki.created','wiki.edited','wiki.deleted') ORDER BY id").all(); assert.equal(rows.length, writes.length); assert.equal(rows.length, 10); for (const row of rows) assert.match(String(row.detail), /^[a-f0-9]{64}:[a-f0-9]{40}:non-atomic$/); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|sandbox-|Guide|Legacy|Home|@/); evidence.audit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'wiki-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, screenshots, realOAuth: true, exactScopes: OAUTH_SCOPES, mocked: false, seededBusinessRows: false, newWikiUi: false, productionEnabled: false }, null, 2));
  }
  return `Wiki real OAuth: ${checks.length} groups; API-only plus existing code read UI`;
}
