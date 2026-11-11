// Disposable fictional repositories and real OAuth; fault timing is explicitly injected.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';

export async function verifyWorkspacePortal(adapter: GiteaAdapter, service: GiteaCollaboration, alice: Identity, bob: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, endpoint = origin + '/api/portal/v1/workspace/repos?query=workspace-fixture-&limit=12&sort=alpha';
  const checks: string[] = [], traffic: Array<{ method: string; path: string }> = [];
  const native = async (suffix: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>('/api/v1' + suffix, alice, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const repos: Repository[] = [];
  for (let i = 1; i <= 8; i++) {
    const repo = await service.create(alice, { name: 'workspace-fixture-' + i, description: 'Fictional private aggregation fixture', visibility: 'private' });
    await service.setMember(alice, repo, bob.user.login, 'read'); repos.push(repo);
  }
  const first = repos[0], last = repos[7], firstRoot = `/repos/${first.owner}/${first.name}`, lastPulls = `/api/v1/repos/${last.owner}/${last.name}/pulls`;
  const oauth = await native('/user/applications/oauth2', { name: 'Isolated workspace aggregation', redirect_uris: [origin + '/auth/callback'], confidential_client: true });
  let active = 0, collections = 0, maxCollections = 0;
  let before: undefined | ((p: string) => Promise<Response | void>), after: undefined | ((p: string) => Promise<void>);
  const app = await createApp({ staticRoot: false, env: { MODE: 'gitea', NODE_ENV: 'test', PORT: new URL(origin).port, PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, SECURITY_DB_PATH: path.join(work, 'workspace-security.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; traffic.push({ method, path: p });
    const collection = /\/(topics|commits|collaborators|pulls)$/.test(p);
    active++; if (collection) { collections++; maxCollections = Math.max(maxCollections, collections); }
    try { const override = await before?.(p); if (override) return override; const response = await fetch(url, init); await after?.(p); return response; }
    finally { active--; if (collection) collections--; }
  } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS workspace OAuth: ' + label); };
  const login = async (actor: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage(), start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  try {
    await app.listen({ port: Number(new URL(origin).port), host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const owner = await login(alice), reader = await login(bob);
    await step('owner private cards preserve order and 3N repository checks with only two native identity reads per request', async () => {
      for (let i = 0; i < 2; i++) {
        traffic.length = 0; maxCollections = 0; const r = await owner.page.request.get(endpoint); assert.equal(r.status(), 200, await r.text()); const data = await r.json();
        assert.deepEqual(data.items.map((item: any) => item.repository.id), repos.map(r => r.id)); assert.ok(data.items.every((item: any) => Array.isArray(item.collaborators) && item.branch.commitSha === item.latestCommit.sha));
        assert.equal(traffic.filter(t => t.path === '/api/v1/user').length, 2); assert.equal(traffic.filter(t => /\/repositories\/\d+$/.test(t.path)).length, 24); assert.equal(traffic.length, 59);
        assert.ok(maxCollections > 1 && maxCollections <= 4); assert.equal(r.headers()['cache-control'], 'no-store, private'); assert.ok(traffic.every(t => t.method === 'GET'));
      }
    });
    traffic.length = 0;
    await step('ordinary reader sees real private commits but no collaborator collection or invented counts', async () => {
      const r = await reader.page.request.get(endpoint); assert.equal(r.status(), 200, await r.text()); const data = await r.json(); assert.equal(data.items.length, 8);
      assert.ok(data.items.every((item: any) => item.collaborators === null && item.latestCommit.sha)); assert.ok(!traffic.some(t => t.path.endsWith('/collaborators'))); assert.equal(traffic.filter(t => t.path === '/api/v1/user').length, 2);
    });
    await step('actual native revocation after a later card read discards the entire earlier private page, next request has no cached grant', async () => {
      after = async p => { if (p === lastPulls) { after = undefined; await service.setMember(alice, first, bob.user.login, null); } };
      try {
        const r = await reader.page.request.get(endpoint); assert.equal(r.status(), 404, await r.text()); const data = await r.json(); assert.equal(data.items, undefined); assert.ok(!JSON.stringify(data).includes('latestCommit')); assert.equal(active, 0);
        const fresh = await reader.page.request.get(endpoint); assert.equal(fresh.status(), 200); assert.ok(!(await fresh.json()).items.some((item: any) => item.repository.id === first.id));
      } finally { after = undefined; await service.setMember(alice, first, bob.user.login, 'read'); }
    });
    await step('actual native rename after card reads rejects stale owner/name metadata instead of returning a mixed page', async () => {
      after = async p => { if (p === lastPulls) { after = undefined; await native(firstRoot, { name: first.name + '-renamed' }, 'PATCH'); } };
      try { const r = await owner.page.request.get(endpoint); assert.equal(r.status(), 409, await r.text()); assert.equal((await r.json()).items, undefined); assert.equal(active, 0); }
      finally { after = undefined; await native(firstRoot + '-renamed', { name: first.name }, 'PATCH'); }
    });
    await step('injected upstream failure drains actual in-flight reads and never returns partial cards', async () => {
      before = async p => { if (p === `/api/v1/repos/${first.owner}/${first.name}/commits`) return Response.json({}, { status: 500 }); };
      try { const r = await owner.page.request.get(endpoint); assert.equal(r.status(), 502, await r.text()); assert.equal((await r.json()).items, undefined); assert.equal(active, 0); }
      finally { before = undefined; }
    });
    await step('real logout while a native collection is paused rejects the whole response and the old cookie', async () => {
      let started!: () => void, release!: () => void; const ready = new Promise<void>(r => { started = r; }), gate = new Promise<void>(r => { release = r; });
      const oldCookie = (await owner.page.context().cookies()).filter(c => c.name.startsWith('luojia_session_')).map(c => c.name + '=' + c.value).join('; ');
      before = async p => { if (p === `/api/v1/repos/${first.owner}/${first.name}/collaborators`) { started(); await gate; } };
      const pending = owner.page.request.get(endpoint);
      try {
        await ready; assert.equal((await owner.page.request.post(origin + '/auth/logout', { headers: owner.headers })).status(), 200);
      } finally { release(); before = undefined; }
      const r = await pending; assert.equal(r.status(), 401, await r.text()); assert.equal((await r.json()).items, undefined); assert.equal(active, 0);
      assert.equal((await owner.page.request.get(endpoint, { headers: { Cookie: oldCookie } })).status(), 401);
    });
  } finally {
    await browser?.close(); await app.close(); writeFileSync(path.join(work, 'workspace-portal-report.json'), JSON.stringify({ isolated: true, realOAuth: true, checks, complete: checks.length === 6, lastScenarioTraffic: traffic, maxCollectionInflight: maxCollections, timingFaults: 'upstream500 and paused collection injected; revocation/rename/logout actual native or portal writes', fixtureWrites: 'outside portal traffic, only disposable repositories', productionDeployment: false }, null, 2));
  }
  return `Workspace aggregation: ${checks.length} real OAuth groups; no new UI or production deployment`;
}
