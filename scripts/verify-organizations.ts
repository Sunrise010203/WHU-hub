// Actual product OAuth against new fictional memberships only; no organization UI or execution.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';

export async function verifyOrganizations(adapter: GiteaAdapter, alice: Identity, bob: Identity, outsider: Identity, provisioner: Identity, passwords: Map<string, string>, orgs: any[], teams: any[], hidden: any, work: string) {
  const origin = 'http://127.0.0.1:4491', checks: string[] = [], writes: string[] = []; let completed = false;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', alice, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Isolated organization product OAuth', redirect_uris: [origin + '/auth/callback'], confidential_client: true }) });
  const makeApp = (enabled: boolean, notifications = false) => createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', HOST: '127.0.0.1', PORT: '4491', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ORGANIZATION_READ_ENABLED: String(enabled), WEB_NOTIFICATIONS_ENABLED: String(notifications), SECURITY_DB_PATH: path.join(work, `organization-security-${enabled}-${notifications}.sqlite`) }, staticRoot: false, fetch: async (url, init) => {
    if (/^\/api\/v1\/(user\/(orgs|teams)|orgs(?:\/|$)|teams(?:\/|$))/.test(new URL(String(url)).pathname) && init?.method && init.method !== 'GET') writes.push(init.method);
    return fetch(url, init);
  } });
  const app = await makeApp(true); let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('PASS B organizations real OAuth: ' + name); };
  const login = async (page: Page, actor: Identity, notifications = false) => {
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location);
    assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES, ...(notifications ? ['read:notification'] : [])]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302, 'Exact-scope product OAuth callback'); await page.waitForURL(origin + '/'); const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user?.id, actor.user.id); return me;
  };
  const read = async (page: Page, kind: 'orgs' | 'teams', p = 1) => { const r = await page.request.get(`${origin}/api/portal/v1/${kind}?page=${p}`); assert.equal(r.status(), 200, await r.text()); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const mutate = (url: string, method: string, data?: unknown) => adapter.request(url, provisioner, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) });
  try {
    await app.listen({ port: 4491, host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const readerContext = await browser.newContext(), reader = await readerContext.newPage(), ownerContext = await browser.newContext(), owner = await ownerContext.newPage(), outsideContext = await browser.newContext(), outside = await outsideContext.newPage();
    const me = await login(reader, bob);
    await step('exact original four-scope product login reads private personal orgs and minimal teams without URLs/email/roles', async () => {
      const a = await read(reader, 'orgs'), b = await read(reader, 'teams'); assert.equal(a.items.length, 20); assert.equal(b.items.length, 20);
      for (const o of a.items) assert.deepEqual(Object.keys(o).sort(), ['id', 'login', 'name']); for (const t of b.items) assert.deepEqual(Object.keys(t).sort(), ['id', 'name', 'orgId']);
      assert.doesNotMatch(JSON.stringify([a, b]), /https?:|access_token|permission|email|units|member_count/);
    });
    await step('both personal lists paginate20/1/0 with complete known IDs, no total or snapshot promise', async () => {
      for (const [kind, expected] of [['orgs', orgs], ['teams', teams]] as const) { const pages = []; for (const p of [1, 2, 3]) pages.push(await read(reader, kind, p)); assert.deepEqual(pages.map(r => r.items.length), [20, 1, 0]); assert.deepEqual(pages.map(r => r.hasMore), [true, false, false]); assert.deepEqual(pages.flatMap(p => p.items.map((r: any) => r.id)).sort(), expected.map(r => r.id).sort()); for (const p of pages) assert.deepEqual(Object.keys(p).sort(), ['hasMore', 'items', 'page']); }
    });
    await step('independent owner and outsider actual OAuth receive only their personal memberships, never hidden private team', async () => {
      await login(owner, alice); await login(outside, outsider); assert.deepEqual((await read(owner, 'orgs')).items.map((r: any) => r.id), [orgs[0].id]);
      const ownerTeams = (await read(owner, 'teams')).items; assert.equal(ownerTeams.length, 1); assert.equal(ownerTeams[0].name, 'Owners'); assert.ok(!ownerTeams.some((r: any) => r.id === hidden.id));
      for (const kind of ['orgs', 'teams'] as const) assert.deepEqual((await read(outside, kind)).items, []);
    });
    await step('real HTTP query/body guards and HEAD length0; organization write management stays disabled in read-only profile', async () => {
      for (const kind of ['orgs', 'teams']) {
        for (const query of ['user=1', 'page=1&page=2', 'limit=100', 'url=https://evil.invalid']) assert.equal((await reader.request.get(`${origin}/api/portal/v1/${kind}?${query}`)).status(), 400);
        for (const method of ['GET', 'HEAD']) assert.equal((await reader.request.fetch(`${origin}/api/portal/v1/${kind}`, { method, data: '{}', headers: { 'Content-Type': 'application/json' } })).status(), 400);
        assert.equal((await reader.request.head(`${origin}/api/portal/v1/${kind}`, { headers: { 'Content-Length': '0' } })).status(), 200);
        const denied = await reader.request.post(`${origin}/api/portal/v1/${kind}`, { headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken }, data: {} });
        // Organization management was subsequently delivered behind its own default-off flag.
        // There is still no top-level team-create route; neither request may reach native writes.
        assert.equal(denied.status(), kind === 'orgs' ? 503 : 404);
        if (kind === 'orgs') assert.equal((await denied.json()).error.code, 'ORGANIZATION_WRITE_DISABLED');
      }
      assert.deepEqual(writes, []);
    });
    await step('current renamed organization display and team label replace old values without cached fallback', async () => {
      await mutate(`/api/v1/teams/${teams[0].id}`, 'PATCH', { name: 'renamed-members' }); await mutate(`/api/v1/orgs/${orgs[0].name}`, 'PATCH', { full_name: 'Current renamed organization' });
      const all = async (kind: 'orgs' | 'teams') => [...(await read(reader, kind)).items, ...(await read(reader, kind, 2)).items];
      assert.equal((await all('teams')).find((r: any) => r.id === teams[0].id)?.name, 'renamed-members'); assert.equal((await all('orgs')).find((r: any) => r.id === orgs[0].id)?.name, 'Current renamed organization');
      await mutate(`/api/v1/teams/${teams[0].id}`, 'PATCH', { name: teams[0].name }); await mutate(`/api/v1/orgs/${orgs[0].name}`, 'PATCH', { full_name: orgs[0].full_name });
    });
    await step('team and organization revocation remove current private records; restoration only by separate fixture provisioner', async () => {
      const root = `/api/v1/teams/${teams[0].id}/members/${bob.user.login}`;
      await mutate(root, 'DELETE'); assert.ok(!(await read(reader, 'teams')).items.some((r: any) => r.id === teams[0].id)); assert.ok(!(await read(reader, 'orgs')).items.some((r: any) => r.id === orgs[0].id)); await mutate(root, 'PUT');
      assert.ok([...(await read(reader, 'teams')).items, ...(await read(reader, 'teams', 2)).items].some((r: any) => r.id === teams[0].id));
      await mutate(`/api/v1/orgs/${orgs[0].name}/members/${bob.user.login}`, 'DELETE'); assert.ok(!(await read(reader, 'orgs')).items.some((r: any) => r.id === orgs[0].id)); assert.ok(!(await read(reader, 'teams')).items.some((r: any) => r.orgId === orgs[0].id)); await mutate(root, 'PUT');
    });
    await step('logout invalidates both personal list reads; no native product organization writes occurred', async () => {
      assert.equal((await reader.request.post(origin + '/auth/logout', { headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } })).status(), 200);
      for (const kind of ['orgs', 'teams']) assert.equal((await reader.request.get(`${origin}/api/portal/v1/${kind}`)).status(), 401); assert.deepEqual(writes, []);
    });
    await app.close();
    for (const [enabled, notifications] of [[true, true], [false, false]] as const) await step(`same client ${enabled ? 'enabled organization lists with exact notification five scopes' : 'disabled organization lists with exact original four scopes'} preserves old repository access`, async () => {
      const switched = await makeApp(enabled, notifications);
      try {
        await switched.listen({ port: 4491, host: '127.0.0.1' }); const ctx = await browser!.newContext(), page = await ctx.newPage(); await login(page, bob, notifications);
        assert.equal((await page.request.get(origin + '/api/portal/v1/repos?scope=mine')).status(), 200);
        for (const kind of ['orgs', 'teams']) { const r = await page.request.get(`${origin}/api/portal/v1/${kind}`); assert.equal(r.status(), enabled ? 200 : 503, await r.text()); }
        await ctx.close();
      } finally { await switched.close(); }
    });
    assert.deepEqual(writes, []); completed = true;
  } finally {
    await browser?.close(); await app.close(); writeFileSync(path.join(work, 'portal-organizations-report.json'), JSON.stringify({ completed, realOAuth: true, realGitea: true, checks, endpointCount: 2, productionEnabled: false, frontendImplemented: false, nativeProductOrganizationWrites: writes.length, productOrganizationScope: 'read:organization', fixtureProvisionerSeparate: true, realModelOrRunnerUsed: false }, null, 2));
  }
  return { completed, checks };
}
