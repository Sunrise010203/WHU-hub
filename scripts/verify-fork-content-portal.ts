// Real dual-context OAuth. Fixture operations are separate from product fetch instrumentation.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareForkContentFixture, forkContentInvariant } from './verify-fork-content-gate';

export async function verifyForkContentPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareForkContentFixture(adapter, service, owner, member); await service.setMember(member, f.head, owner.user.login, 'read');
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', endpoint = `/repos/${f.base.id}/pulls/${f.pull.number}/fork-content`, checks: string[] = [], errors: string[] = [], writes: any[] = [], evidence: Record<string, any> = {};
  let completed = false, phase = 'startup', inject: '' | 'head-revoke' | 'base-revoke' = '';
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Cross Fork content acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'fork-content-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_DISCUSSION_CONTENT_ENABLED: 'true', WEB_FORK_PULL_CONTENT_ENABLED: 'true', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; if (p.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) writes.push({ method, path: p, fields: Object.keys(JSON.parse(String(init?.body))).sort() });
    const r = await fetch(url, init);
    if (inject && method === 'PATCH' && p === f.pullPath) { const mode = inject; inject = ''; assert.equal(r.status, 201); if (mode === 'head-revoke') await service.setMember(member, f.head, owner.user.login, null); else await service.setMember(owner, f.base, member.user.login, null); (evidence.uncertainApplied ??= []).push({ mode, nativeStatus: 201 }); }
    return r;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(25000); page.on('pageerror', e => errors.push(e.message));
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, method = 'GET', data?: unknown, status = 200, suffix = endpoint) => { const r = await s.page.request.fetch(api + suffix, { method, headers: s.headers, ...(data === undefined ? {} : { data }) }); assert.equal(r.status(), status, `${method} ${r.status()} ${(await r.text()).slice(0, 180)}`); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const edit = (revision: string, title: string) => ({ expectedRevision: revision, confirm: true, nonAtomic: true, title, body: 'PRIVATE-EDITED-FORK-BODY' });
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS cross-Fork content OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member), original = forkContentInvariant(f.pull), refs = await f.refs();
    await step('independent original-four-scope OAuth readonly-base author and base writer edit only PR title body plus bound native version', async () => {
      const author = await call(b); assert.equal(author.discussion.headRepoId, f.head.id); await call(b, 'PATCH', edit(author.revision, 'Author edit'));
      const writer = await call(a); await call(a, 'PATCH', edit(writer.revision, 'Maintainer edit')); assert.deepEqual(forkContentInvariant((await f.send(f.pullPath)).data), original); assert.deepEqual(await f.refs(), refs);
      await call(b, 'GET', undefined, 422, endpoint.replace('/fork-content', '/content')); assert.ok(writes.every(w => w.method === 'PATCH' && w.path === f.pullPath && JSON.stringify(w.fields) === JSON.stringify(['body', 'content_version', 'title'])));
    });
    await step('actual source-read removal hides still-visible base PR and base-read revocation blocks author; native visibility is not substituted for dual authorization', async () => {
      await service.setMember(member, f.head, owner.user.login, null); assert.equal((await f.send(f.pullPath, owner)).status, 200); await call(a, 'GET', undefined, 404); await service.setMember(member, f.head, owner.user.login, 'read');
      await service.setMember(owner, f.base, member.user.login, null); await call(b, 'GET', undefined, 404); await service.setMember(owner, f.base, member.user.login, 'read'); await call(b);
    });
    await step('source/base archive unit disable and closed-unmerged PR restore safely without changing refs or merged state', async () => {
      for (const [repo, actor] of [[f.head, member], [f.base, owner]] as const) { assert.equal((await f.send(f.root(repo), actor, 'PATCH', { archived: true })).status, 200); await call(b, 'GET', undefined, 409); assert.equal((await f.send(f.root(repo), actor, 'PATCH', { archived: false })).status, 200); }
      await f.send(f.root(f.base), owner, 'PATCH', { has_pull_requests: false }); await call(b, 'GET', undefined, 422); await f.send(f.root(f.base), owner, 'PATCH', { has_pull_requests: true });
      await f.send(f.pullPath, owner, 'PATCH', { state: 'closed' }); const closed = await call(b); assert.equal(closed.discussion.state, 'closed'); const edited = await call(b, 'PATCH', edit(closed.revision, 'Closed author edit')); assert.equal(edited.discussion.state, 'closed'); await f.send(f.pullPath, owner, 'PATCH', { state: 'open' }); assert.deepEqual(await f.refs(), refs);
    });
    await step('real native content change rejects old portal revision before product dispatch; no CAS guarantee inferred from version checks', async () => {
      const before = await call(b), n = writes.length; assert.equal((await f.send(f.pullPath, owner, 'PATCH', { body: 'Concurrent native body' })).status, 201); await call(b, 'PATCH', edit(before.revision, 'Must not write'), 409); assert.equal(writes.length, n); evidence.atomicContentVersionGate = 'NO_GO';
    });
    await step('native201 followed by actual head or base revocation yields503 one applied edit no retry or compensation then authorized read confirms retention', async () => {
      for (const [session, mode] of [[a, 'head-revoke'], [b, 'base-revoke']] as const) { const s = await call(session), n = writes.length; inject = mode; await call(session, 'PATCH', edit(s.revision, mode), 503); assert.equal(inject, ''); assert.equal(writes.length, n + 1); const retained = (await f.send(f.pullPath)).data; assert.equal(retained.title, mode); assert.equal(retained.body, 'PRIVATE-EDITED-FORK-BODY'); if (mode === 'head-revoke') await service.setMember(member, f.head, owner.user.login, 'read'); else await service.setMember(owner, f.base, member.user.login, 'read'); assert.equal((await call(session)).discussion.title, mode); }
      assert.deepEqual(forkContentInvariant((await f.send(f.pullPath)).data), original); assert.deepEqual(await f.refs(), refs); evidence.refsAndMetadataPreserved = true;
    });
    await step('strict HTTP no extra fields invalid body query HEAD CSRF and actual logout preserve independent actor and ID-only audit', async () => {
      const s = await call(a); await call(a, 'PATCH', { ...edit(s.revision, 'Invalid'), state: 'closed' }, 400); await call(a, 'GET', undefined, 400, endpoint + '?force=true');
      assert.equal((await a.page.request.patch(api + endpoint, { data: edit(s.revision, 'CSRF denied') })).status(), 403); assert.equal((await a.page.request.get(api + endpoint, { data: '{}' })).status(), 400); const head = await a.page.request.head(api + endpoint); assert.equal(head.status(), 200); assert.equal((await head.body()).length, 0);
      assert.equal((await a.page.request.post(origin + '/auth/logout', { headers: a.headers })).status(), 200); await call(a, 'GET', undefined, 401); await call(b); assert.deepEqual(errors, []); assert.equal(writes.length, 5);
      const db = new DatabaseSync(dbPath, { readOnly: true }); try { evidence.audit = db.prepare("SELECT event,actor,detail FROM security_audit WHERE repo=? AND event='discussion.content.edited' ORDER BY id").all(f.base.id); assert.equal(evidence.audit.length, 3); assert.deepEqual(evidence.audit.map((r: any) => r.detail), Array(3).fill('pulls:' + f.pull.number + ':non-atomic')); assert.doesNotMatch(JSON.stringify(evidence.audit), /PRIVATE|Author edit|Maintainer edit|Closed author edit|head-revoke|base-revoke/); } finally { db.close(); }
    });
    completed = true; return `Cross-Fork PR content real OAuth: ${checks.length} groups`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'fork-content-portal.json'), JSON.stringify({ completed, phase, checks, evidence, exactScopes: OAUTH_SCOPES, productNativeWrites: writes, errors, realOAuth: true, newUi: false, mockedResponses: false, fixtureMutationsAfterRealResponse: true, seededBusinessRows: false, scope: 'REAL_FOUR_SCOPE_OAUTH_API_ONLY' }, null, 2)); }
}
