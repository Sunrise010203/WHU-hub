// Real four-scope OAuth, isolated synthetic native writes; no new Wiki UI.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareWikiUnicodeFixture } from './verify-wiki-unicode-read-gate';

export async function verifyWikiUnicodeWritePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareWikiUnicodeFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', pages = '/repos/' + f.repo.id + '/wiki/pages', dbPath = path.join(work, 'wiki-unicode-write-security.sqlite');
  const checks: string[] = [], errors: string[] = [], writes: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', revokeAfterWrite = false;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Wiki Unicode lifecycle acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_WIKI_ENABLED: 'true', WEB_WIKI_WRITE_ENABLED: 'true', WEB_WIKI_UNICODE_READ_ENABLED: 'true', WEB_WIKI_UNICODE_WRITE_ENABLED: 'true', WEB_WIKI_HISTORY_ENABLED: 'true', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, m = init?.method || 'GET', r = await fetch(url, init);
    if (p.startsWith('/api/') && !['GET', 'HEAD'].includes(m)) {
      assert.ok(p.startsWith(f.root + '/wiki/')); assert.ok(['POST', 'PATCH', 'DELETE'].includes(m)); const body = init?.body === undefined ? null : JSON.parse(String(init.body)); if (body) assert.deepEqual(Object.keys(body).sort(), ['content_base64', 'message', 'title']);
      writes.push({ method: m, path: p, status: r.status, keys: body ? Object.keys(body).sort() : [] });
      if (revokeAfterWrite && [200, 201, 204].includes(r.status)) { revokeAfterWrite = false; await service.setMember(owner, f.repo, member.user.login, null); }
    }
    return r;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const route = (name = '', remove = false) => pages + (name ? '/' + encodeURIComponent(name) : '') + (remove ? '/delete' : '');
  const call = async (s: Session, p: string, method = 'GET', body?: any, status = 200) => { const r = await s.page.request.fetch(api + p, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }) }); assert.equal(r.status(), status, (await r.text()).slice(0, 200)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const confirm = (s: any, v = {}) => ({ expectedRevision: s.revision, confirm: true, nonAtomic: true, ...v });
  const create = async (s: Session, name: string, body: string) => call(s, pages, 'POST', confirm(await call(s, pages), { name, body }), 201);
  const edit = async (s: Session, name: string, body: string) => call(s, route(name), 'POST', confirm(await call(s, route(name)), { body }));
  const remove = async (s: Session, name: string) => call(s, route(name, true), 'POST', confirm(await call(s, route(name)), { confirmHistoryRetained: true }));
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Wiki Unicode write OAuth: ' + name); };
  const nativePage = async (name: string) => f.send('/wiki/page/' + encodeURIComponent(name));
  const refs = async () => (await f.send('/git/refs')).data.map((r: any) => [r.ref, r.object.sha]), beforeRefs = await refs(), expectedOriginal = new Map(f.pages.map(p => [decodeURIComponent(p.sub_url), p]));
  let created: any, edited: any;
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    await step('exact four-scope read member sees mixed logical catalog but cannot create edit or delete Unicode pages', async () => {
      const i = await call(b, pages), s = await call(b, route('中文指南')); assert.equal(i.pages.length, 5); assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false);
      for (const [p, v] of [[pages, confirm(i, { name: '新页', body: 'Denied' })], [route('中文指南'), confirm(s, { body: 'Denied' })], [route('中文指南', true), confirm(s, { confirmHistoryRetained: true })]] as const) await call(b, p, 'POST', v, 403); assert.equal(writes.length, 0);
    });
    await service.setMember(owner, f.repo, member.user.login, 'write');
    await step('ordinary nonadmin writer creates two Unicode pages and edits exact UTF8 body plus unchanged existing spaced title', async () => {
      assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, false); created = await create(b, '新增指南', '# Explicit 中文\r\n'); await create(b, 'किताब', '# Explicit किताब\r\n'); edited = await edit(b, '新增指南', '# Edited 中文\r\n'); assert.notEqual(edited.page.commitSha, created.page.commitSha); assert.equal(edited.page.body, '# Edited 中文\r\n');
      const jp = await edit(b, '日本語-ガイド', '# Edited 日本語\r\n'); assert.equal(jp.page.title, '日本語 ガイド'); assert.equal(jp.page.name, '日本語-ガイド'); expectedOriginal.set('日本語-ガイド', (await nativePage('日本語-ガイド')).data);
      for (const name of ['新增指南', 'किताब']) { const r = await nativePage(name); assert.equal(r.status, 200); assert.equal(decodeURIComponent(r.data.sub_url), name); }
      assert.doesNotMatch(JSON.stringify(edited), /email|author|sidebar|html_url/); evidence.ordinaryWriterLifecycle = true;
    });
    await step('Unicode delete removes current page yet native Git retains exact edited bytes and ASCII lifecycle works inside mixed catalog', async () => {
      const d = await remove(b, '新增指南'); assert.equal(d.historyRetained, true); assert.equal((await nativePage('新增指南')).status, 404);
      const bytes = execFileSync('git', ['--git-dir', path.join(work, 'repositories', f.repo.owner, f.repo.name + '.wiki.git'), 'show', edited.page.commitSha + ':' + encodeURIComponent('新增指南') + '.md'], { windowsHide: true }); assert.equal(bytes.toString('utf8'), edited.page.body); evidence.deletedHistoryBytesRetained = true;
      await create(b, 'AsciiNew', 'ASCII created'); await edit(b, 'AsciiNew', 'ASCII edited'); await remove(b, 'AsciiNew'); assert.deepEqual(await refs(), beforeRefs);
    });
    await step('stale or cross-actor confirmations unsupported names forged rename query and actual unrelated page changes never dispatch', async () => {
      const i = await call(b, pages), s = await call(b, route('किताब')), ownerIndex = await call(a, pages), before = writes.length;
      await call(b, pages, 'POST', confirm(ownerIndex, { name: '借用拒绝', body: 'Denied' }), 409);
      for (const name of ['Cafe\u0301', '文档-标题', '文/档', '文'.repeat(67)]) await call(b, pages, 'POST', confirm(i, { name, body: 'Denied' }), 400);
      await call(b, route('किताब'), 'POST', confirm(s, { body: 'Denied', title: 'Rename' }), 400); await call(b, route('किताब', true), 'POST', confirm(s), 400); await call(b, route('किताब') + '?page=1', 'POST', confirm(s, { body: 'Denied' }), 400);
      await f.send('/wiki/page/' + encodeURIComponent('Café'), 'PATCH', { title: 'Café', content_base64: Buffer.from('Explicit fixture candidate edit').toString('base64'), message: 'Fixture change' }); expectedOriginal.set('Café', (await nativePage('Café')).data);
      await call(b, pages, 'POST', confirm(i, { name: '旧版拒绝', body: 'Denied' }), 409); await call(b, route('किताब'), 'POST', confirm(s, { body: 'Denied' }), 409); await call(b, route('किताब', true), 'POST', confirm(s, { confirmHistoryRetained: true }), 409); assert.equal(writes.length, before); evidence.actualPageChangeInvalidatesProof = true;
    });
    await step('real archive disabled Wiki and write downgrade refuse Unicode operations without hiding readable archived content', async () => {
      const i = await call(b, pages), s = await call(b, route('किताब')), requests = [[pages, confirm(i, { name: '拒绝', body: 'Denied' })], [route('किताब'), confirm(s, { body: 'Denied' })], [route('किताब', true), confirm(s, { confirmHistoryRetained: true })]] as const;
      for (const kind of ['archive', 'unit', 'read']) { if (kind === 'archive') await f.send('', 'PATCH', { archived: true }); if (kind === 'unit') await f.send('', 'PATCH', { has_wiki: false }); if (kind === 'read') await service.setMember(owner, f.repo, member.user.login, 'read');
        for (const [p, v] of requests) await call(b, p, 'POST', v, kind === 'archive' ? 409 : kind === 'unit' ? 422 : 403);
        if (kind === 'archive') { await call(b, route('किताब')); await f.send('', 'PATCH', { archived: false }); } if (kind === 'unit') await f.send('', 'PATCH', { has_wiki: true }); if (kind === 'read') await service.setMember(owner, f.repo, member.user.login, 'write');
      }
    });
    await step('native201200204 followed by real fixture revocation yields single-write uncertain503 and preserves each applied state without compensation', async () => {
      evidence.uncertainApplied = [];
      for (const op of ['create', 'edit', 'delete']) { const name = op === 'create' ? '未知新页' : 'किताब', snapshot = await call(b, op === 'create' ? pages : route(name)), v = confirm(snapshot, op === 'create' ? { name, body: 'Applied uncertain create' } : op === 'edit' ? { body: 'Applied uncertain edit' } : { confirmHistoryRetained: true }), before = writes.length;
        revokeAfterWrite = true; const r = await call(b, op === 'create' ? pages : route(name, op === 'delete'), 'POST', v, 503); assert.equal(r.error.code, 'WIKI_WRITE_UNCERTAIN'); assert.equal(writes.length, before + 1); assert.equal(revokeAfterWrite, false); const raw = await nativePage(name); assert.equal(raw.status, op === 'delete' ? 404 : 200); if (op !== 'delete') assert.equal(Buffer.from(raw.data.content_base64, 'base64').toString(), 'Applied uncertain ' + op);
        evidence.uncertainApplied.push({ operation: op, nativeStatus: writes.at(-1).status, persistedState: op === 'delete' ? 'absent-current-page' : 'exact-body' }); await service.setMember(owner, f.repo, member.user.login, 'write');
      }
    });
    await step('actual private revocation logout and independent actor access preserve unrelated original pages and ordinary refs', async () => {
      await service.setMember(owner, f.repo, member.user.login, null); await call(b, pages, 'GET', undefined, 404); await call(b, route('中文指南'), 'GET', undefined, 404); await call(a, route('中文指南')); await service.setMember(owner, f.repo, member.user.login, 'write'); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, pages, 'GET', undefined, 401); const anonymous = await (await b.page.request.get(api + '/me')).json(); await call({ ...b, headers: { ...b.headers, 'X-CSRF-Token': anonymous.csrfToken } }, pages, 'POST', {}, 401);
      for (const [name, data] of expectedOriginal) assert.deepEqual((await nativePage(name)).data, data); assert.deepEqual(await refs(), beforeRefs); assert.deepEqual(errors, []); assert.equal(writes.length, 11); assert.equal(writes.filter(w => w.method === 'POST').length, 4); assert.equal(writes.filter(w => w.method === 'PATCH').length, 4); assert.equal(writes.filter(w => w.method === 'DELETE').length, 3); evidence.preservedPagesAndRefs = true;
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event IN ('wiki.created','wiki.edited','wiki.deleted') ORDER BY id").all(); assert.equal(rows.length, 8); for (const r of rows) assert.match(String(r.detail), /^[a-f0-9]{64}:[a-f0-9]{40}:non-atomic$/); evidence.digestOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'wiki-unicode-write-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, productNativeWrites: writes, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Wiki Unicode write real OAuth: ${checks.length} groups`;
}
