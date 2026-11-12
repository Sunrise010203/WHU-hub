// Fictional new repositories and genuine browser OAuth. Fault timing is explicitly injected.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyFixedTreePortal(adapter: GiteaAdapter, service: GiteaCollaboration, alice: Identity, bob: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, prefix = origin + '/api/portal/v1', checks: string[] = [], traffic: Array<{ method: string; path: string }> = [];
  const native = async (suffix: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>('/api/v1' + suffix, alice, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const repo = await service.create(alice, { name: 'fixed-tree-fixture', description: 'Fictional fixed snapshot', visibility: 'private' }), root = `/repos/${repo.owner}/${repo.name}`;
  await service.setMember(alice, repo, bob.user.login, 'read');
  for (const p of ['one/a.txt', 'two/nested/b.txt']) await native(root + '/contents/' + p, { branch: 'main', message: 'Fictional tree fixture', content: Buffer.from(p + '\n').toString('base64') });
  const sha = (await native(root + '/branches/main')).commit.id, endpoint = prefix + `/repos/${repo.id}/fixed-tree?commit=` + sha;
  const oauth = await native('/user/applications/oauth2', { name: 'Isolated fixed tree', redirect_uris: [origin + '/auth/callback'], confidential_client: true });
  let before: undefined | ((p: string) => Promise<Response | void>), after: undefined | ((p: string, r: Response) => Promise<Response | void>);
  const app = await createApp({ staticRoot: false, env: { MODE: 'gitea', NODE_ENV: 'test', PORT: new URL(origin).port, PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, SECURITY_DB_PATH: path.join(work, 'fixed-tree-security.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname; traffic.push({ method: init?.method || 'GET', path: p });
    const override = await before?.(p); if (override) return override; const r = await fetch(url, init); return await after?.(p, r) || r;
  } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS fixed tree OAuth: ' + label); };
  const login = async (actor: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage(), start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(prefix + '/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  try {
    await app.listen({ port: Number(new URL(origin).port), host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const owner = await login(alice), reader = await login(bob); traffic.length = 0;
    await step('native complete recursive tree is readable by owner and ordinary reader, with no branches/contents/blob reads', async () => {
      for (const actor of [owner, reader]) {
        const r = await actor.page.request.get(endpoint); assert.equal(r.status(), 200, await r.text()); const data = await r.json();
        assert.deepEqual(Object.keys(data).sort(), ['commitSha', 'complete', 'entries']); assert.equal(data.commitSha, sha); assert.equal(data.complete, true);
        for (const p of ['one', 'one/a.txt', 'two', 'two/nested', 'two/nested/b.txt']) assert.ok(data.entries.some((e: any) => e.path === p), p);
        assert.equal(r.headers()['cache-control'], 'no-store, private');
      }
      assert.equal(traffic.filter(t => t.path === '/api/v1/user').length, 4); assert.equal(traffic.filter(t => /\/repositories\/\d+$/.test(t.path)).length, 6);
      assert.ok(traffic.every(t => t.method === 'GET')); assert.ok(!traffic.some(t => /\/(branches|contents|blobs)(\/|$)/.test(t.path)));
    });
    await step('actual native revocation after tree read discards all entries and denies the next request', async () => {
      after = async p => { if (p.includes('/git/trees/')) { after = undefined; await service.setMember(alice, repo, bob.user.login, null); } };
      try { for (let i = 0; i < 2; i++) { const r = await reader.page.request.get(endpoint); assert.equal(r.status(), 404, await r.text()); assert.equal((await r.json()).entries, undefined); } }
      finally { after = undefined; await service.setMember(alice, repo, bob.user.login, 'read'); }
    });
    await step('actual native rename while reading rejects a mixed identity snapshot', async () => {
      after = async p => { if (p.includes('/git/trees/')) { after = undefined; await native(root, { name: repo.name + '-renamed' }, 'PATCH'); } };
      try { const r = await owner.page.request.get(endpoint); assert.equal(r.status(), 409, await r.text()); assert.equal((await r.json()).entries, undefined); }
      finally { after = undefined; await native(root + '-renamed', { name: repo.name }, 'PATCH'); }
    });
    await step('injected native truncation and count mismatch never publish a complete response', async () => {
      for (const fault of ['truncated', 'count']) {
        after = async (p, response) => { if (p.includes('/git/trees/')) { const data = await response.json(); return Response.json({ ...data, ...(fault === 'truncated' ? { truncated: true } : { total_count: data.tree.length + 1 }) }); } };
        try { const r = await owner.page.request.get(endpoint); assert.equal(r.status(), 422, await r.text()); assert.equal((await r.json()).entries, undefined); } finally { after = undefined; }
      }
    });
    await step('injected upstream500 returns an error without partial entries, recovery rereads native state', async () => {
      before = async p => { if (p.includes('/git/trees/')) return Response.json({}, { status: 500 }); };
      try { const r = await owner.page.request.get(endpoint); assert.equal(r.status(), 502, await r.text()); assert.equal((await r.json()).entries, undefined); } finally { before = undefined; }
      assert.equal((await owner.page.request.get(endpoint)).status(), 200);
    });
    await step('real logout while a native tree request is paused rejects the response and old cookie', async () => {
      let started!: () => void, release!: () => void; const ready = new Promise<void>(r => { started = r; }), gate = new Promise<void>(r => { release = r; });
      const oldCookie = (await owner.page.context().cookies()).filter(c => c.name.startsWith('luojia_session_')).map(c => c.name + '=' + c.value).join('; ');
      before = async p => { if (p.includes('/git/trees/')) { started(); await gate; } }; const pending = owner.page.request.get(endpoint);
      try { await ready; assert.equal((await owner.page.request.post(origin + '/auth/logout', { headers: owner.headers })).status(), 200); } finally { release(); before = undefined; }
      const r = await pending; assert.equal(r.status(), 401, await r.text()); assert.equal((await r.json()).entries, undefined);
      assert.equal((await owner.page.request.get(endpoint, { headers: { Cookie: oldCookie } })).status(), 401);
    });
  } finally {
    await browser?.close(); await app.close(); writeFileSync(path.join(work, 'fixed-tree-portal-report.json'), JSON.stringify({ isolated: true, realOAuth: true, checks, complete: checks.length === 6, traffic, timingFaults: 'paused tree, native500, truncated/count metadata are injected; revocation/rename/logout are actual writes', noNewUi: true, productionDeployment: false }, null, 2));
  }
  return `Fixed tree snapshot: ${checks.length} real OAuth groups; API verification, not a complete upload/PR/merge/notification workflow`;
}
