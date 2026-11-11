import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { GiteaAdapter, OAUTH_SCOPES } from '../server/gitea';
import type { Identity } from '../server/domain';
import { accountFixtureGpg, accountFixtureKey } from './verify-account-capabilities';

export async function verifyAccountPortal(adapter: GiteaAdapter, alice: Identity, bob: Identity, passwords: Map<string, string>, work: string, git: string) {
  const origin = adapter.config.portalOrigin, root = origin + '/api/portal/v1/account', checks: string[] = [], limitations: Record<string, unknown> = {};
  const native = async (suffix: string, actor = alice) => (await adapter.request<any>('/api/v1/user/' + suffix, actor)).data;
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', alice, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Isolated account portal', redirect_uris: [origin + '/auth/callback'], confidential_client: true }) })).data;
  const accessTokens: string[] = []; // Memory only; never persisted in evidence or logs.
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', HOST: '127.0.0.1', PORT: new URL(origin).port, PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ACCOUNT_ENABLED: 'true', WEB_ACCOUNT_WRITE_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'account-security.sqlite'), AGENT_ENABLED: 'false' }, staticRoot: path.resolve('dist'), fetch: async (url, init) => {
    const response = await fetch(url, init);
    if (String(url).endsWith('/login/oauth/access_token') && response.ok) accessTokens.push((await response.clone().json()).access_token);
    return response;
  } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (label: string, run: () => Promise<void>) => { await run(); checks.push(label); console.log('PASS account portal: ' + label); };
  const login = async (actor: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage();
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location);
    assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, csrf: me.csrfToken };
  };
  const get = async (page: Page, suffix: string) => { const r = await page.request.get(root + suffix); assert.equal(r.status(), 200, await r.text()); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const send = async (page: Page, csrf: string, suffix: string, method: string, data: unknown, expected = 200) => {
    const r = await page.request.fetch(root + suffix, { method, headers: { Origin: origin, 'X-CSRF-Token': csrf }, data }); assert.equal(r.status(), expected, await r.text()); return r.json();
  };
  try {
    await app.listen({ port: Number(new URL(origin).port), host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const owner = await login(alice), second = await login(alice), member = await login(bob);
    await step('real OAuth exact grants; native PAT management remains unavailable', async () => {
      assert.equal(accessTokens.length, 3);
      const headers = { Authorization: `Bearer ${accessTokens[0]}` };
      const list = await fetch(adapter.config.giteaUrl + `/api/v1/users/${alice.user.login}/tokens`, { headers, redirect: 'error' }); limitations.patOAuthListStatus = list.status; await list.body?.cancel();
      const create = await fetch(adapter.config.giteaUrl + `/api/v1/users/${alice.user.login}/tokens`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'account-oauth-probe', scopes: ['read:user'] }), redirect: 'error' }); limitations.patOAuthCreateStatus = create.status; await create.body?.cancel();
      assert.equal(list.status, 401); assert.equal(create.status, 401); limitations.patOAuthGo = false;
    });
    await step('own profile six fields, native readback, stale conflict and field/CSRF denial', async () => {
      const before = await get(owner.page, '/profile'), changes = { fullName: 'Portal fixture', description: 'Isolated account OAuth test', location: 'Local fixture', website: 'https://example.invalid', hideEmail: false, hideActivity: false };
      const changed = await send(owner.page, owner.csrf, '/profile', 'PATCH', { expectedRevision: before.revision, changes, confirm: true });
      for (const [key, value] of Object.entries(changes)) assert.equal(changed[key], value);
      assert.equal((await native('settings')).full_name, changes.fullName); assert.notEqual((await get(member.page, '/profile')).fullName, changes.fullName);
      await send(owner.page, owner.csrf, '/profile', 'PATCH', { expectedRevision: before.revision, changes, confirm: true }, 409);
      await send(owner.page, owner.csrf, '/profile', 'PATCH', { expectedRevision: changed.revision, changes: { email: 'forbidden@example.invalid' }, confirm: true }, 400);
      assert.equal((await owner.page.request.patch(root + '/profile', { data: {} })).status(), 403);
    });
    await step('SSH own creation/list/revoke; foreign deletion rejected before native call', async () => {
      const key = await send(owner.page, owner.csrf, '/keys/ssh', 'POST', { title: 'Portal SSH fixture', publicKey: accountFixtureKey(), access: 'account', confirm: true }, 201);
      assert.match(key.sshFingerprint, /^SHA256:/); assert.ok((await get(owner.page, '/keys/ssh')).items.some((v: any) => v.id === key.id));
      await send(member.page, member.csrf, '/keys/ssh/' + key.id, 'DELETE', { expectedRevision: key.revision, confirm: true }, 404);
      assert.ok((await native('keys')).some((v: any) => v.id === key.id));
      await send(owner.page, owner.csrf, '/keys/ssh/' + key.id, 'DELETE', { expectedRevision: key.revision, confirm: true }); assert.ok(!(await native('keys')).some((v: any) => v.id === key.id));
    });
    await step('GPG public-only import, matching key ID and own-collection revocation', async () => {
      const publicKey = accountFixtureGpg(alice.user.login, git);
      await send(owner.page, owner.csrf, '/keys/gpg', 'POST', { publicKey: '-----BEGIN PGP PRIVATE KEY BLOCK-----\nsecret', confirm: true }, 400);
      const key = await send(owner.page, owner.csrf, '/keys/gpg', 'POST', { publicKey, confirm: true }, 201); assert.match(key.keyId, /^[A-F0-9]{16}$/);
      assert.ok((await get(owner.page, '/keys/gpg')).items.some((v: any) => v.id === key.id));
      await send(member.page, member.csrf, '/keys/gpg/' + key.id, 'DELETE', { expectedRevision: key.revision, confirm: true }, 404);
      assert.ok((await native('gpg_keys')).some((v: any) => v.id === key.id));
      await send(owner.page, owner.csrf, '/keys/gpg/' + key.id, 'DELETE', { expectedRevision: key.revision, confirm: true }); assert.ok(!(await native('gpg_keys')).some((v: any) => v.id === key.id));
    });
    await step('own portal sessions only, independent handles and single-session revocation', async () => {
      const sessions = await get(owner.page, '/sessions'); assert.equal(sessions.items.length, 2); assert.equal((await get(member.page, '/sessions')).items.length, 1);
      const cookie = (await owner.page.context().cookies(origin)).find(c => c.name.startsWith('luojia_session_'))!;
      for (const session of sessions.items) { assert.deepEqual(Object.keys(session).sort(), ['createdAt', 'current', 'expiresAt', 'id']); assert.notEqual(session.id, cookie.value); }
      const target = sessions.items.find((v: any) => !v.current);
      await send(member.page, member.csrf, '/sessions/' + target.id, 'DELETE', { confirm: true }, 404);
      await send(owner.page, owner.csrf, '/sessions/' + target.id, 'DELETE', { confirm: true });
      assert.equal((await second.page.request.get(root + '/profile')).status(), 401); assert.equal((await (await second.page.request.get(origin + '/api/portal/v1/me')).json()).user, null);
      assert.equal((await member.page.request.get(root + '/profile')).status(), 200);
    });
    await step('revoke other sessions and self; native Gitea session is explicitly unaffected', async () => {
      const third = await login(alice); assert.equal((await send(owner.page, owner.csrf, '/sessions/revoke-others', 'POST', { confirm: true })).revoked, 1);
      assert.equal((await third.page.request.get(root + '/profile')).status(), 401);
      const current = (await get(owner.page, '/sessions')).items.find((v: any) => v.current);
      assert.equal((await send(owner.page, owner.csrf, '/sessions/' + current.id, 'DELETE', { confirm: true })).currentRevoked, true);
      assert.equal((await owner.page.request.get(root + '/profile')).status(), 401);
      assert.equal((await owner.page.request.get(adapter.config.giteaUrl + '/user/settings', { maxRedirects: 0 })).status(), 200);
    });
  } finally {
    await browser?.close(); await app.close(); accessTokens.length = 0;
    writeFileSync(path.join(work, 'account-portal-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: true, checks, limitations, complete: checks.length === 6, productionDeployment: false, nativeSessionRevocation: false }, null, 2));
  }
  return `Account real OAuth: ${checks.length} groups; PAT limitation verified, native sessions unchanged`;
}
