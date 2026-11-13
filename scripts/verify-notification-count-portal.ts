// Real five-scope dual-context OAuth; no new notification UI or notification writes.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { NOTIFICATION_SCOPES } from '../server/notifications';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyNotificationCountPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, memberRead: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/notifications/unread-count', checks: string[] = [], evidence: Record<string, any> = {}, writes: string[] = []; let completed = false, phase = 'startup';
  const native = async (p: string, actor = owner, method = 'GET', body?: unknown) => adapter.request<any>(p, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const { data: oauth } = await native('/api/v1/user/applications/oauth2', owner, 'POST', { name: 'Notification count acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_NOTIFICATIONS_ENABLED: 'true', WEB_NOTIFICATION_COUNT_ENABLED: 'true', WEB_NOTIFICATION_WRITE_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'notification-count-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => { const p = new URL(String(url)).pathname; if (p.startsWith('/api/v1/notifications') && init?.method && init.method !== 'GET') writes.push(init.method + ' ' + p); return fetch(url, init); } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS notification count OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(25000);
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...NOTIFICATION_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const get = async (session: Awaited<ReturnType<typeof login>>, suffix = route, status = 200) => { const r = await session.page.request.get(api + suffix); assert.equal(r.status(), status, `${r.status()} ${(await r.text()).slice(0, 180)}`); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const expectCount = async (session: Awaited<ReturnType<typeof login>>, count: number) => { const result = await get(session); assert.deepEqual(result, { unreadCount: count, coverage: { scope: 'visible-issue-pr', complete: true }, nonAtomic: true }); return result; };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member); evidence.exactScopes = [...NOTIFICATION_SCOPES];
    await step('independent exact-five-scope OAuth starts with real empty recipient counts', async () => { await expectCount(a, 0); await expectCount(b, 0); });
    const repo = await service.create(owner, { name: 'notification-count-oauth', description: 'Synthetic count only', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`; evidence.repoId = repo.id; await service.setMember(owner, repo, member.user.login, 'read'); await native(root + '/subscription', member, 'PUT', { subscribed: true, ignored: false });
    const first = await service.open(owner, repo, 'issues', { title: 'Count Issue 1', body: '' }); await service.comment(member, repo, first.number, 'Independent owner notification'); for (let n = 2; n <= 20; n++) await service.open(owner, repo, 'issues', { title: 'Count Issue ' + n, body: '' });
    await native(root + '/branches', owner, 'POST', { old_branch_name: 'main', new_branch_name: 'count-oauth-topic' }); await native(root + '/contents/count.txt', owner, 'POST', { branch: 'count-oauth-topic', content: Buffer.from('count fixture').toString('base64'), message: 'Count fixture' }); await service.open(owner, repo, 'pulls', { title: 'Count PR', body: '', base: 'main', head: 'count-oauth-topic' });
    let rows: any[] = []; for (let n = 0; n < 40; n++) { const pages = await Promise.all([1, 2].map(page => native(`/api/v1/notifications?all=false&page=${page}&limit=20`, memberRead))); rows = pages.flatMap(p => p.data); if (rows.length === 21) break; await new Promise(resolve => setTimeout(resolve, 200)); } assert.equal(rows.length, 21);
    await step('readonly recipient counts complete21 Issue/PR across windows without exposing titles or native totals', async () => { evidence.member = await expectCount(b, 21); evidence.owner = await expectCount(a, 1); const legacy = await get(b, '/notifications'); assert.equal(legacy.items.length, 20); assert.deepEqual(Object.keys(legacy).sort(), ['hasMore', 'items', 'page']); assert.doesNotMatch(JSON.stringify(evidence.member), /Count Issue|Count PR|repoId|https?:|total|excluded/); });
    await step('HTTP and HEAD are strict and count never enables notification state writes', async () => {
      for (const query of ['page=1', 'view=all', 'user=1', 'coverage=window', 'x=1&x=2']) await get(b, route + '?' + query, 400);
      for (const method of ['GET', 'HEAD']) { const r = await b.page.request.fetch(api + route, { method, headers: { 'Content-Type': 'application/json' }, data: '{}' }); assert.equal(r.status(), 400); }
      const head = await b.page.request.head(api + route, { headers: { 'Content-Length': '0' } }); assert.equal(head.status(), 200); assert.equal((await head.body()).length, 0);
      assert.equal((await b.page.request.post(api + route, { headers: b.headers, data: {} })).status(), 404); assert.equal((await b.page.request.post(api + route, { data: {} })).status(), 403); assert.equal((await b.page.request.post(api + '/notifications/' + rows[0].id + '/read', { headers: b.headers, data: { confirm: true } })).status(), 503);
    });
    await step('archive remains readable and actual revocation excludes retained null-repository threads without leaking their count', async () => {
      await native(root, owner, 'PATCH', { archived: true }); await expectCount(b, 21); await native(root, owner, 'PATCH', { archived: false }); await service.setMember(owner, repo, member.user.login, null);
      const raw = (await native('/api/v1/notifications?all=false&page=1&limit=20', memberRead)).data; assert.equal(raw.length, 20); assert.ok(raw.every((r: any) => r.repository === null)); evidence.afterRevocation = await expectCount(b, 0); await expectCount(a, 1); await service.setMember(owner, repo, member.user.login, 'read'); await expectCount(b, 21);
      const after = (await Promise.all([1, 2].map(page => native(`/api/v1/notifications?all=false&page=${page}&limit=20`, memberRead)))).flatMap(p => p.data); const state = (r: any[]) => r.map(x => [x.id, x.unread, x.pinned, x.updated_at]).sort((x, y) => x[0] - y[0]); assert.deepEqual(state(after), state(rows));
    });
    await step('actual logout ends count access and product performs zero native notification writes', async () => { assert.equal((await b.page.request.post(origin + '/auth/logout', { headers: b.headers })).status(), 200); await get(b, route, 401); assert.deepEqual(writes, []); });
    completed = true; return `Notification count OAuth: ${checks.length} groups`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'notification-count-portal.json'), JSON.stringify({ completed, phase, checks, evidence, nativeNotificationWrites: writes, newUi: false, scope: 'REAL_FIVE_SCOPE_OAUTH_API_ONLY' }, null, 2)); }
}
