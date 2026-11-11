// Real OAuth against fresh fictional repositories; no compare/import/synchronization is used.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyForkAncestryPortal(adapter: GiteaAdapter, service: GiteaCollaboration, alice: Identity, bob: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, prefix = origin + '/api/portal/v1', checks: string[] = [];
  const native = async (suffix: string, actor = alice, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>('/api/v1' + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const upstream = await service.create(alice, { name: 'ancestry-portal-upstream', description: 'Disposable real OAuth ancestry fixture', visibility: 'private' }), root = `/repos/${upstream.owner}/${upstream.name}`;
  await service.setMember(alice, upstream, bob.user.login, 'read'); await service.setMember(alice, upstream, reader.user.login, 'read');
  const base = (await native(root + '/branches/main')).commit.id;
  await native(root + '/branches', alice, { new_branch_name: 'baseline', old_ref_name: base });
  const accepted = await native(root + '/forks', bob, { name: 'ancestry-portal-fork' }), fork = await adapter.repo(bob, accepted.id), source = `/repos/${fork.owner}/${fork.name}`;
  for (let i = 0; i < 40; i++) {
    try { if ((await native(source + '/branches/main', bob)).commit.id === base) break; } catch { /* New fixture readiness only, never retry a write. */ }
    if (i === 39) throw Error('Fresh OAuth Fork not ready'); await new Promise(resolve => setTimeout(resolve, 250));
  }
  await service.setMember(bob, fork, reader.user.login, 'read');
  await native(source + '/branches', bob, { new_branch_name: 'topic/设计', old_ref_name: base });
  const add = async (r: string, actor: Identity, branch: string, name: string) => (await native(r + '/contents/' + name, actor, { branch, message: 'Fictional parent graph', content: Buffer.from('fixture\n').toString('base64') })).commit.sha as string;
  const u = await add(root, alice, 'main', 'upstream-only.txt'), f = await add(source, bob, 'topic/设计', 'fork-only.txt');
  const oauth = await native('/user/applications/oauth2', alice, { name: 'Isolated Fork ancestry portal', redirect_uris: [origin + '/auth/callback'], confidential_client: true });
  const traffic: Array<{ method: string; path: string }> = [];
  // No frontend home feed: its unrelated PR-list reads must not be mistaken for preview traffic.
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', HOST: '127.0.0.1', PORT: new URL(origin).port, PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_FORK_SYNC_PREVIEW_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'ancestry-security.sqlite'), AGENT_ENABLED: 'false' }, staticRoot: false, fetch: async (url, init) => {
    const address = new URL(String(url)); if (/^\/api\/v1\/(repos\/|repositories\/)/.test(address.pathname)) traffic.push({ method: init?.method || 'GET', path: address.pathname }); return fetch(url, init);
  } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS ancestry OAuth: ' + label); };
  const login = async (actor: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage(), start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(prefix + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, csrf: me.csrfToken };
  };
  const endpoint = prefix + `/repos/${upstream.id}/forks/${fork.id}/sync-preview`;
  const query = (upstreamBranch = 'main', upstreamSha = u, forkBranch = 'topic/设计', forkSha = f) => '?' + new URLSearchParams({ upstreamBranch, upstream: upstreamSha, forkBranch, fork: forkSha });
  const foreign = async (r: string, suffix: string, actor: Identity) => { const response = await fetch(adapter.config.giteaUrl + '/api/v1' + r + suffix, { headers: { Authorization: `Bearer ${actor.accessToken}` }, redirect: 'error', signal: AbortSignal.timeout(10000) }); await response.body?.cancel(); return response.status; };
  const refs = async () => ({ upstream: await native(root + '/git/refs'), fork: await native(source + '/git/refs', bob) });
  try {
    await app.listen({ port: Number(new URL(origin).port), host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const owner = await login(alice), contributor = await login(bob), viewer = await login(reader), before = await refs();
    await step('native private foreign objects and files absent before preview; both reader grants are read-only', async () => {
      assert.equal((await adapter.repo(reader, upstream.id)).permissions.write, false); assert.equal((await adapter.repo(reader, fork.id)).permissions.write, false);
      assert.equal(await foreign(root, '/git/commits/' + f, alice), 404); assert.equal(await foreign(source, '/git/commits/' + u, bob), 404);
      assert.equal(await foreign(root, '/contents/fork-only.txt?ref=' + f, alice), 404); assert.equal(await foreign(source, '/contents/upstream-only.txt?ref=' + u, bob), 404);
    });
    await step('all four graph states through exact real OAuth; no owner/write requirement', async () => {
      for (const [suffix, state] of [[query('baseline', base, 'main', base), 'identical'], [query('main', u, 'main', base), 'fork-behind'], [query('baseline', base), 'fork-ahead'], [query(), 'both-have-unique-commits']]) {
        const r = await viewer.page.request.get(endpoint + suffix); assert.equal(r.status(), 200, await r.text()); assert.equal((await r.json()).state, state); assert.equal(r.headers()['cache-control'], 'no-store, private');
      }
      assert.equal((await contributor.page.request.get(endpoint + query())).status(), 200);
    });
    await step('upstream ownership does not grant private Fork access; explicit grant works', async () => {
      assert.equal((await owner.page.request.get(endpoint + query())).status(), 404);
      await service.setMember(bob, fork, alice.user.login, 'read'); assert.equal((await owner.page.request.get(endpoint + query())).status(), 200);
    });
    await step('no compare/import/write, no PR or ref changes and foreign objects still unavailable', async () => {
      assert.ok(traffic.length > 0); assert.ok(traffic.every(r => r.method === 'GET' && !/compare|pulls|forks|mirror|git\/refs/.test(r.path)));
      assert.deepEqual(await refs(), before); assert.deepEqual(await native(root + '/pulls?state=all'), []); assert.deepEqual(await native(source + '/pulls?state=all', bob), []);
      assert.equal(await foreign(root, '/git/commits/' + f, alice), 404); assert.equal(await foreign(source, '/git/commits/' + u, bob), 404);
      assert.equal(await foreign(root, '/contents/fork-only.txt?ref=' + f, alice), 404); assert.equal(await foreign(source, '/contents/upstream-only.txt?ref=' + u, bob), 404);
    });
    await step('same-tree different history remains ahead and stale branch/query input is rejected', async () => {
      const blob = await native(source + '/contents/fork-only.txt?ref=' + f, bob);
      const removed = await native(source + '/contents/fork-only.txt', bob, { branch: 'topic/设计', sha: blob.sha, message: 'Restore tree, not history' }, 'DELETE'), head = removed.commit.sha;
      assert.equal((await native(source + '/git/commits/' + base, bob)).commit.tree.sha, (await native(source + '/git/commits/' + head, bob)).commit.tree.sha);
      const r = await viewer.page.request.get(endpoint + query('baseline', base, 'topic/设计', head)); assert.equal(r.status(), 200, await r.text()); assert.equal((await r.json()).state, 'fork-ahead');
      assert.equal((await viewer.page.request.get(endpoint + query())).status(), 409); assert.equal((await viewer.page.request.get(endpoint + query() + '&upstream=' + u)).status(), 400);
    });
    await step('revocation and logout deny reads; source revocation leaves no upstream copy', async () => {
      await service.setMember(bob, fork, reader.user.login, null); assert.equal((await viewer.page.request.get(endpoint + query())).status(), 404);
      await service.setMember(bob, fork, alice.user.login, null); assert.equal((await owner.page.request.get(endpoint + query())).status(), 404);
      assert.equal(await foreign(root, '/git/commits/' + f, alice), 404); assert.equal(await foreign(root, '/contents/fork-only.txt?ref=' + f, alice), 404);
      assert.equal((await contributor.page.request.post(origin + '/auth/logout', { headers: { Origin: origin, 'X-CSRF-Token': contributor.csrf } })).status(), 200); assert.equal((await contributor.page.request.get(endpoint + query())).status(), 401);
    });
  } finally {
    await browser?.close(); await app.close();
    writeFileSync(path.join(work, 'fork-ancestry-portal-report.json'), JSON.stringify({ isolated: true, realOAuth: true, complete: checks.length === 6, checks, repositoryTraffic: traffic, syncWrites: false, productionDeployment: false }, null, 2));
  }
  return `Fork ancestry real OAuth: ${checks.length} groups; bounded preview, dual authorization and no foreign object import`;
}
