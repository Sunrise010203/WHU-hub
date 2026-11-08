import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';
import { GiteaCollaboration } from '../server/collaboration';

export async function verifyRepositoryArchivePortal(adapter: GiteaAdapter, owner: Identity, member: Identity, repo: Repository, passwords: Map<string, string>, work: string) {
  const origin = 'http://127.0.0.1:4492', service = new GiteaCollaboration(adapter), checks: string[] = [];
  const native = `/api/v1/repos/${repo.owner}/${repo.name}`, route = `${origin}/api/portal/v1/repos/${repo.id}/archive`;
  const { data: oauth } = await adapter.request<{ client_id: string; client_secret: string }>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Isolated repository archive OAuth', redirect_uris: [origin + '/auth/callback'], confidential_client: true }) });
  const probe = { patches: 0, lose: false, afterReply: undefined as undefined | (() => Promise<void>) };
  const makeApp = (enabled?: string, maintenance = false) => createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORT: '4492', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_REPOSITORY_ARCHIVE_ENABLED: enabled, MAINTENANCE_MODE: String(maintenance), SECURITY_DB_PATH: path.join(work, 'archive-portal-audit.sqlite') }, staticRoot: false, fetch: async (url, init) => {
    const isPatch = new URL(String(url)).pathname === native && init?.method === 'PATCH';
    if (isPatch) { probe.patches++; assert.deepEqual(Object.keys(JSON.parse(String(init.body))), ['archived']); }
    const response = await fetch(url, init);
    if (isPatch && response.ok) {
      if (probe.afterReply) { const next = probe.afterReply; probe.afterReply = undefined; await next(); }
      if (probe.lose) { probe.lose = false; await response.arrayBuffer(); throw Error('Test layer discarded already-applied native archive PATCH reply'); }
    }
    return response;
  } });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const login = async (page: Page, actor: Identity) => {
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302);
    const url = new URL(start.headers().location); assert.deepEqual(url.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(url.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login);
    await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user?.id, actor.user.id);
    return { origin, 'x-csrf-token': me.csrfToken };
  };
  const data = (archived: boolean) => ({ owner: repo.owner, name: repo.name, expectedArchived: !archived, archived, confirm: true });
  const refs = async () => (await adapter.request<Array<{ name: string; commit: { id: string } }>>(native + '/branches', owner)).data.map(b => ({ name: b.name, sha: b.commit.id }));
  const write = (page: Page, headers: Record<string, string>, archived: boolean, extra = {}) => page.request.post(route, { headers, data: { ...data(archived), ...extra } });
  const app = await makeApp('true'); let complete = false;
  try {
    await app.listen({ host: '127.0.0.1', port: 4492 });
    const ownerContext = await browser.newContext(), memberContext = await browser.newContext(), ownerPage = await ownerContext.newPage(), memberPage = await memberContext.newPage();
    const oh = await login(ownerPage, owner), mh = await login(memberPage, member);
    const read = await ownerPage.request.get(route); assert.equal(read.status(), 200, await read.text()); assert.equal(read.headers()['cache-control'], 'no-store, private');
    assert.deepEqual(await read.json(), { repositoryId: repo.id, owner: repo.owner, name: repo.name, archived: false });
    checks.push('two ordinary browser OAuth identities use exactly original four scopes; owner reads minimal current archive state with private no-store');
    for (const role of ['read', 'write'] as const) {
      await service.setMember(owner, repo, member.user.login, role);
      assert.equal((await memberPage.request.get(route)).status(), 403); assert.equal((await write(memberPage, mh, true)).status(), 403);
    }
    assert.equal(probe.patches, 0);
    checks.push('read and write collaborators both receive403 for portal GET/POST and cause zero native archive PATCHes');
    for (const extra of [{ confirm: false }, { force: true }, { archived: 'true' }, { expectedArchived: 'false' }]) assert.equal((await write(ownerPage, oh, true, extra)).status(), 400);
    assert.equal((await write(ownerPage, oh, true, { name: 'different-displayed-project' })).status(), 409);
    assert.equal((await ownerPage.request.get(route + '?force=true')).status(), 400);
    assert.equal((await ownerPage.request.post(route, { headers: { ...oh, origin: 'https://attacker.invalid' }, data: data(true) })).status(), 403);
    assert.equal((await ownerPage.request.post(route, { headers: { ...oh, 'x-csrf-token': 'wrong' }, data: data(true) })).status(), 403);
    assert.equal((await write(ownerPage, oh, true, { name: 'x'.repeat(8192) })).status(), 413);
    for (const method of ['GET', 'HEAD']) assert.equal((await ownerPage.request.fetch(route, { method, data: '{}' })).status(), 400);
    assert.equal(probe.patches, 0);
    checks.push('real HTTP explicit confirmation, strict fields, displayed identity, query, Origin/CSRF, 8KiB and GET/HEAD body checks stop before PATCH');
    const before = await refs(), archived = await write(ownerPage, oh, true); assert.equal(archived.status(), 200, await archived.text()); assert.equal((await archived.json()).archived, true);
    assert.equal(probe.patches, 1); assert.equal((await adapter.repo(owner, repo.id)).archived, true); assert.deepEqual(await refs(), before);
    const repeated = await write(ownerPage, oh, true); assert.equal(repeated.status(), 409); assert.equal(probe.patches, 1);
    assert.equal((await adapter.repo(owner, repo.id)).visibility, 'private');
    checks.push('owner archive is exactly one real native PATCH; refs/private preserved; duplicate/stale expected-state request409 without retry');
    await service.setMember(owner, repo, member.user.login, 'admin');
    assert.equal((await memberPage.request.get(route)).status(), 200);
    const restored = await write(memberPage, mh, false); assert.equal(restored.status(), 200, await restored.text()); assert.equal((await restored.json()).archived, false);
    assert.deepEqual(await refs(), before); assert.equal(probe.patches, 2);
    checks.push('independent non-site-admin collaborator with native admin explicitly restores through their own OAuth; refs unchanged');
    probe.lose = true;
    const lost = await write(ownerPage, oh, true); assert.equal(lost.status(), 503, await lost.text()); assert.equal((await lost.json()).error.code, 'REPOSITORY_ARCHIVE_OUTCOME_UNKNOWN');
    assert.equal(probe.patches, 3); assert.equal((await (await ownerPage.request.get(route)).json()).archived, true);
    assert.equal((await write(ownerPage, oh, true)).status(), 409); assert.equal(probe.patches, 3); assert.deepEqual(await refs(), before);
    assert.equal((await write(ownerPage, oh, false)).status(), 200); assert.equal(probe.patches, 4);
    checks.push('test layer discards successful applied native archive PATCH response:503, one PATCH, GET sees archived; no retry/compensation, explicit restore only');
    probe.afterReply = () => service.setMember(owner, repo, member.user.login, 'read');
    const revoked = await write(memberPage, mh, true); assert.equal(revoked.status(), 503, await revoked.text()); assert.equal(probe.patches, 5);
    assert.equal((await adapter.repo(owner, repo.id)).archived, true); assert.equal((await memberPage.request.get(route)).status(), 403);
    await service.setMember(owner, repo, member.user.login, null);
    assert.equal((await memberPage.request.get(route)).status(), 404); assert.equal((await write(memberPage, mh, false)).status(), 404); assert.equal(probe.patches, 5);
    assert.equal((await write(ownerPage, oh, false)).status(), 200); assert.equal(probe.patches, 6); assert.deepEqual(await refs(), before);
    checks.push('real native admin downgrade after applied PATCH returns503, preserves archived state; read403/revoked404, no second native write or rollback');
    await app.close();
    for (const [enabled, maintenance] of [[undefined, false], ['false', false], ['true', true]] as const) {
      const disabled = await makeApp(enabled, maintenance);
      try {
        await disabled.listen({ host: '127.0.0.1', port: 4492 }); const ctx = await browser.newContext(), page = await ctx.newPage();
        const headers = await login(page, owner);
        const count: number = probe.patches;
        assert.equal((await write(page, headers, true)).status(), 503); assert.equal(probe.patches, count); assert.equal((await adapter.repo(owner, repo.id)).archived, false);
        assert.equal((await page.request.get(route)).status(), maintenance ? 200 : 503); await ctx.close();
      } finally { await disabled.close(); }
    }
    checks.push('fresh real OAuth sessions with flag absent/false and maintenance produce503 and zero PATCH; maintenance retains read-only state access');
    complete = true;
  } finally {
    await app.close(); await browser.close();
    writeFileSync(path.join(work, 'repository-archive-portal-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), scope: 'REPOSITORY_ARCHIVE_NATIVE_AND_PORTAL', complete, realOAuth: true, productScopes: [...OAUTH_SCOPES], observedPortalPatches: probe.patches, responseLoss: 'TEST_TRANSPORT_DISCARDS_APPLIED_NATIVE_PATCH_REPLY_NOT_TCP_LOSS', checks }, null, 2));
  }
  return `${checks.length} real portal archive groups`;
}
