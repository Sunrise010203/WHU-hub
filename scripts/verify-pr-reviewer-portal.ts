// Fresh fictional accounts; real OAuth. Native draft creation is fixture-only, never a portal review POST.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyPrReviewerPortal(adapter: GiteaAdapter, service: GiteaCollaboration, alice: Identity, bob: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, prefix = origin + '/api/portal/v1', checks: string[] = [], traffic: Array<{ method: string; path: string }> = [];
  const native = async (suffix: string, actor = alice, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>('/api/v1' + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const repo = await service.create(alice, { name: 'reviewer-portal', description: 'Real OAuth reviewer fixture', visibility: 'private' }), root = `/repos/${repo.owner}/${repo.name}`;
  await service.setMember(alice, repo, bob.user.login, 'read'); await service.setMember(alice, repo, reader.user.login, 'read');
  const base = (await native(root + '/branches/main')).commit.id;
  await native(root + '/branches', alice, { new_branch_name: 'topic', old_ref_name: base });
  const head = (await native(root + '/contents/review.txt', alice, { branch: 'topic', message: 'Fictional reviewer fixture', content: Buffer.from('fixture\n').toString('base64') })).commit.sha;
  const pull = await native(root + '/pulls', alice, { title: 'Real OAuth reviewer fixture', base: 'main', head: 'topic', body: '' });
  const draft = await native(root + `/pulls/${pull.number}/reviews`, bob, { event: 'PENDING', commit_id: head, body: 'UNPUBLISHED-FIXTURE', comments: [{ path: 'review.txt', new_position: 1, old_position: 0, body: 'UNPUBLISHED-LINE-FIXTURE' }] });
  assert.equal(draft.state, 'PENDING'); assert.equal(draft.comments_count, 1);
  const accepted = await native(root + '/forks', bob, { name: 'reviewer-portal-fork' }), fork = await adapter.repo(bob, accepted.id), source = `/repos/${fork.owner}/${fork.name}`;
  for (let i = 0; i < 40; i++) { try { if ((await native(source + '/branches/main', bob)).commit.id) break; } catch { /* Fresh fixture readiness only. */ } if (i === 39) throw Error('Fresh reviewer portal Fork not ready'); await new Promise(resolve => setTimeout(resolve, 250)); }
  const forkHead = (await native(source + '/contents/fork.txt', bob, { branch: 'main', message: 'Fork reviewer fixture', content: Buffer.from('fixture\n').toString('base64') })).commit.sha;
  await native(source, bob, { has_pull_requests: false }, 'PATCH');
  const fp = await native(root + '/pulls', bob, { title: 'Cross Fork OAuth fixture', body: '', base: 'main', head: bob.user.login + ':main' });
  const oauth = await native('/user/applications/oauth2', alice, { name: 'Isolated reviewer requests portal', redirect_uris: [origin + '/auth/callback'], confidential_client: true });
  let loseReply = false;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', HOST: '127.0.0.1', PORT: new URL(origin).port, PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_PR_REVIEWER_REQUESTS_ENABLED: 'true', WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'reviewer-security.sqlite'), AGENT_ENABLED: 'false' }, staticRoot: false, fetch: async (url, init) => {
    const address = new URL(String(url)), method = init?.method || 'GET'; if (/^\/api\/v1\/(repos\/|repositories\/)/.test(address.pathname)) traffic.push({ path: address.pathname, method });
    const r = await fetch(url, init); if (loseReply && method === 'POST' && address.pathname.endsWith('/requested_reviewers')) { loseReply = false; await r.body?.cancel(); throw Error('Injected reply loss after actual native reviewer request'); } return r;
  } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS reviewer OAuth: ' + label); };
  const login = async (actor: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage(), start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(prefix + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, csrf: me.csrfToken };
  };
  const endpoint = (cross = false) => prefix + `/repos/${repo.id}/pulls/${cross ? fp.number : pull.number}/reviewer-requests`;
  const query = (cross = false) => '?' + new URLSearchParams({ headRepoId: String(cross ? fork.id : repo.id), base, head: cross ? forkHead : head });
  try {
    await app.listen({ port: Number(new URL(origin).port), host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const owner = await login(alice), contributor = await login(bob), viewer = await login(reader);
    const get = async (actor = owner, cross = false) => { const r = await actor.page.request.get(endpoint(cross) + query(cross)); assert.equal(r.status(), 200, await r.text()); return r.json(); };
    const body = (revision: string, action = 'add', selected = bob, cross = false) => ({ headRepoId: cross ? fork.id : repo.id, base, head: cross ? forkHead : head, expectedRevision: revision, reviewerId: selected.user.id, login: selected.user.login, action, confirm: true, nonAtomic: true });
    const post = async (actor: typeof owner, data: unknown, status = 200, cross = false) => { const r = await actor.page.request.post(endpoint(cross), { headers: { Origin: origin, 'X-CSRF-Token': actor.csrf }, data }); assert.equal(r.status(), status, await r.text()); return r.json(); };
    await step('real OAuth reads private requested/candidate collections, no approval or draft body', async () => {
      const state = await get(viewer); assert.deepEqual(state.items, []); assert.ok(!JSON.stringify(state).includes('UNPUBLISHED'));
      const r = await viewer.page.request.get(endpoint() + '/candidates' + query()); assert.equal(r.status(), 200, await r.text()); const candidates = await r.json(); assert.ok(candidates.items.some((u: any) => u.id === bob.user.id)); assert.ok(!candidates.items.some((u: any) => u.id === alice.user.id)); assert.equal(r.headers()['cache-control'], 'no-store, private');
    });
    await step('same-repository add/remove, exact account and stale revision without submitting existing draft', async () => {
      const state = await get(), added = await post(owner, body(state.revision)); assert.deepEqual(added.items.map((u: any) => u.id), [bob.user.id]); await post(owner, body(state.revision, 'remove'), 409);
      assert.deepEqual((await post(owner, body(added.revision, 'remove'))).items, []);
      const preserved = await native(root + `/pulls/${pull.number}/reviews/${draft.id}`, bob); assert.equal(preserved.state, 'PENDING'); assert.equal(preserved.comments_count, 1);
    });
    await step('portal write permission, CSRF, exact fields and explicit nonAtomic boundaries', async () => {
      const state = await get(); await post(contributor, body(state.revision), 403); await post(viewer, body(state.revision), 403);
      assert.equal((await owner.page.request.post(endpoint(), { data: body(state.revision) })).status(), 403);
      await post(owner, { ...body(state.revision), nonAtomic: false }, 400); await post(owner, { ...body(state.revision), reviewerId: 999999 }, 422);
      assert.equal((await owner.page.request.get(endpoint() + query() + '&head=' + head)).status(), 400);
    });
    await step('cross-Fork upstream owner needs source grant; request/remove on exact target PR', async () => {
      assert.equal((await owner.page.request.get(endpoint(true) + query(true))).status(), 404);
      await service.setMember(bob, fork, alice.user.login, 'read'); const state = await get(owner, true), added = await post(owner, body(state.revision, 'add', reader, true), 200, true); assert.equal(added.context.headRepoId, fork.id); assert.deepEqual(added.items.map((u: any) => u.id), [reader.user.id]);
      await post(owner, body(added.revision, 'remove', reader, true), 200, true);
      await service.setMember(bob, fork, alice.user.login, null); assert.equal((await owner.page.request.get(endpoint(true) + query(true))).status(), 404);
    });
    await step('injected lost reply is unknown; read-only reconciliation finds one actual request, no resend', async () => {
      const state = await get(), before = traffic.filter(t => t.method === 'POST' && t.path.endsWith('/requested_reviewers')).length; loseReply = true;
      const uncertain = await post(owner, body(state.revision), 503); assert.equal(uncertain.error.code, 'WRITE_OUTCOME_UNKNOWN'); assert.equal(traffic.filter(t => t.method === 'POST' && t.path.endsWith('/requested_reviewers')).length, before + 1);
      const actual = await get(); assert.deepEqual(actual.items.map((u: any) => u.id), [bob.user.id]);
      const preserved = await native(root + `/pulls/${pull.number}/reviews/${draft.id}`, bob); assert.equal(preserved.state, 'PENDING'); assert.equal(preserved.comments_count, 1);
    });
    await step('native review submissions remain absent; revocation/logout deny subsequent reads and writes', async () => {
      assert.ok(traffic.filter(t => t.method !== 'GET').every(t => /\/pulls\/\d+\/requested_reviewers$/.test(t.path) && ['POST', 'DELETE'].includes(t.method))); assert.ok(!traffic.some(t => /\/reviews(?:\/|$)|\/compare\//.test(t.path)));
      await service.setMember(alice, repo, reader.user.login, null); assert.equal((await viewer.page.request.get(endpoint() + query())).status(), 404);
      assert.equal((await owner.page.request.post(origin + '/auth/logout', { headers: { Origin: origin, 'X-CSRF-Token': owner.csrf } })).status(), 200); assert.equal((await owner.page.request.get(endpoint() + query())).status(), 401);
    });
  } finally {
    await browser?.close(); await app.close(); writeFileSync(path.join(work, 'pr-reviewer-portal-report.json'), JSON.stringify({ isolated: true, realOAuth: true, checks, complete: checks.length === 6, traffic, receiptLoss: 'injected after actual native response; no automatic retry', productionDeployment: false }, null, 2));
  }
  return `PR reviewer requests: ${checks.length} real OAuth groups; no review submission or production deployment`;
}
