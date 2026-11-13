// Real four-scope OAuth against new disposable fixtures, no new Wiki UI or mocked responses.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareWikiUnicodeFixture } from './verify-wiki-unicode-read-gate';

export async function verifyWikiUnicodeReadPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareWikiUnicodeFixture(adapter, service, owner, reader), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', pages = '/repos/' + f.repo.id + '/wiki/pages', name = '中文指南', selected = pages + '/' + encodeURIComponent(name);
  const checks: string[] = [], errors: string[] = [], writes: string[] = [], nativeWikiReads: string[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', revokeDuringRead = false;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Wiki Unicode read acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_WIKI_ENABLED: 'true', WEB_WIKI_UNICODE_READ_ENABLED: 'true', WEB_WIKI_HISTORY_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'wiki-unicode-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, m = init?.method || 'GET'; if (p.startsWith('/api/') && !['GET', 'HEAD'].includes(m)) writes.push(m + ' ' + p); if (p.includes('/wiki/')) nativeWikiReads.push(p);
    const r = await fetch(url, init); if (revokeDuringRead && m === 'GET' && p === f.root + '/wiki/page/' + encodeURIComponent(name) && r.status === 200) { revokeDuringRead = false; await service.setMember(owner, f.repo, reader.user.login, null); }
    return r;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, route: string, method = 'GET', body?: any, status = 200) => { const r = await s.page.request.fetch(api + route, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }) }); assert.equal(r.status(), status, (await r.text()).slice(0, 160)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Wiki Unicode OAuth: ' + name); };
  const refs = async () => (await f.send('/git/refs')).data.map((r: any) => [r.ref, r.object.sha]), beforeRefs = await refs(); let expectedPage: any;
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(reader);
    await step('four-scope read member gets complete mixed logical-name catalog and exact Unicode pages/history without native identity metadata', async () => {
      assert.equal((await adapter.repo(reader, f.repo.id)).permissions.write, false); const s = await call(b, pages), own = await call(a, pages); assert.notEqual(s.revision, own.revision); assert.equal(s.pages.length, 5); assert.deepEqual(s.pages.map((p: any) => p.name).sort(), ['Home', '中文指南', '日本語-ガイド', 'Café', 'Σημειώσεις'].sort()); assert.doesNotMatch(JSON.stringify(s), /email|author|html_url|sidebar|%E4/);
      for (const p of s.pages) { const page = await call(b, pages + '/' + encodeURIComponent(p.name)), h = await call(b, pages + '/' + encodeURIComponent(p.name) + '/history'); assert.equal(page.page.name, p.name); assert.equal(page.page.body, Buffer.from(f.pages.find(raw => decodeURIComponent(raw.sub_url) === p.name).content_base64, 'base64').toString('utf8')); assert.equal(h.name, p.name); assert.equal(h.commits.length, 1); assert.equal(h.currentCommitSha, p.commitSha); assert.deepEqual(Object.keys(h.commits[0]).sort(), ['message', 'sha']); }
      evidence.logicalNames = s.pages.map((p: any) => p.name); evidence.readMember = true;
    });
    await step('actual Unicode fixture edit changes page revision and bounded history while Home and ordinary Git refs remain intact', async () => {
      const before = await call(b, selected), body = '# Updated 中文指南\r\nExplicit fixture edit.\r\n', r = await f.send('/wiki/page/' + encodeURIComponent(name), 'PATCH', { title: name, content_base64: Buffer.from(body).toString('base64'), message: 'Explicit Unicode fixture edit' }); assert.equal(r.status, 200);
      const after = await call(b, selected), h = await call(b, selected + '/history'); assert.notEqual(after.revision, before.revision); assert.equal(after.page.body, body); assert.equal(h.commits.length, 2); assert.equal(h.commits[0].sha, after.page.commitSha); assert.equal(h.commits[1].sha, before.page.commitSha); assert.deepEqual((await f.send('/wiki/page/Home')).data, f.pages[0]); assert.deepEqual(await refs(), beforeRefs); expectedPage = r.data; evidence.actualPageEdit = true;
    });
    await step('strict HTTP and logical-name codec reject query double encoding and hidden writes while HEAD stays private and empty', async () => {
      for (const p of [pages, selected, selected + '/history']) { await call(b, p + '?page=1', 'GET', undefined, 400); const h = await b.page.request.head(api + p, { headers: b.headers }); assert.equal(h.status(), 200); assert.equal(await h.text(), ''); }
      await call(b, pages + '/' + encodeURIComponent(encodeURIComponent(name)), 'GET', undefined, 400); await call(b, pages, 'POST', {}, 503); await call(b, selected, 'POST', {}, 503); await call(b, selected + '/delete', 'POST', {}, 503); assert.deepEqual(writes, []); assert.ok(nativeWikiReads.some(p => p.endsWith('/wiki/page/' + encodeURIComponent(name)))); assert.ok(!nativeWikiReads.some(p => p.includes('%25'))); evidence.noDoubleEncodedNativePaths = true;
    });
    await step('archive remains readable but actual disabled or external Wiki is denied without external URL access', async () => {
      await f.send('', 'PATCH', { archived: true }); await call(b, pages); await call(b, selected); await call(b, selected + '/history'); await f.send('', 'PATCH', { archived: false }); await f.send('', 'PATCH', { has_wiki: false }); for (const p of [pages, selected, selected + '/history']) await call(b, p, 'GET', undefined, 422); await f.send('', 'PATCH', { has_wiki: true });
      const external = await service.create(owner, { name: 'wiki-unicode-external', description: '', visibility: 'private' }); await service.setMember(owner, external, reader.user.login, 'read'); await adapter.request(`/api/v1/repos/${external.owner}/${external.name}`, owner, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ has_wiki: true, external_wiki: { external_wiki_url: 'https://example.invalid/wiki' } }) }); await call(b, '/repos/' + external.id + '/wiki/pages', 'GET', undefined, 422); evidence.actualLifecycleChecks = true;
    });
    await step('actual native200 page followed by fixture revocation is discarded before private portal response and never triggers a write', async () => {
      revokeDuringRead = true; const r = await call(b, selected, 'GET', undefined, 404); assert.equal(revokeDuringRead, false); assert.doesNotMatch(JSON.stringify(r), /Updated|Synthetic|Explicit fixture/); await call(b, selected + '/history', 'GET', undefined, 404); await call(a, selected); await service.setMember(owner, f.repo, reader.user.login, 'read'); await call(b, selected); evidence.realFixtureRevocationAfterRead200 = true;
    });
    await step('actual revocation logout and independent other-actor access preserve native page state with zero product API writes', async () => {
      await service.setMember(owner, f.repo, reader.user.login, null); for (const p of [pages, selected, selected + '/history']) await call(b, p, 'GET', undefined, 404); await call(a, selected); await service.setMember(owner, f.repo, reader.user.login, 'read'); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); for (const p of [pages, selected, selected + '/history']) await call(b, p, 'GET', undefined, 401); await call(a, pages); assert.deepEqual(writes, []); assert.deepEqual(errors, []); evidence.actualRevocationAndLogout = true;
    });
    assert.deepEqual((await f.send('/wiki/page/' + encodeURIComponent(name))).data, expectedPage); assert.deepEqual((await f.send('/wiki/page/Home')).data, f.pages[0]); assert.deepEqual(await refs(), beforeRefs); evidence.preservedWikiAndRefs = true; completed = true;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'wiki-unicode-read-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiWritesByProduct: writes, nativeWikiReads, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2)); }
  return `Wiki Unicode read real OAuth: ${checks.length} groups`;
}
