// New fictional native instance and real browser OAuth only. Review POSTs prepare explicit fixtures.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyPrReviewCommentsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, alice: Identity, bob: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, prefix = origin + '/api/portal/v1', checks: string[] = [], traffic: Array<{ method: string; path: string }> = [];
  const native = async (suffix: string, actor = alice, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>('/api/v1' + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const repo = await service.create(alice, { name: 'review-comments-portal', description: 'Real OAuth submitted comment fixture', visibility: 'private' }), root = `/repos/${repo.owner}/${repo.name}`;
  await service.setMember(alice, repo, bob.user.login, 'write'); await service.setMember(alice, repo, reader.user.login, 'read');
  const base = (await native(root + '/branches/main')).commit.id;
  await native(root + '/branches', alice, { new_branch_name: 'topic', old_ref_name: base });
  const head = (await native(root + '/contents/review.txt', alice, { branch: 'topic', message: 'Synthetic comment fixture', content: Buffer.from('first\nsecond\nthird\n').toString('base64') })).commit.sha; let currentHead = head;
  const pull = await native(root + '/pulls', alice, { title: 'Submitted OAuth comments', base: 'main', head: 'topic', body: '' });
  const review = await native(root + `/pulls/${pull.number}/reviews`, bob, { event: 'COMMENT', commit_id: head, body: 'Explicit fixture', comments: [1, 2].map(n => ({ path: 'review.txt', new_position: n, old_position: 0, body: 'Submitted fixture ' + n })) });
  const draft = await native(root + `/pulls/${pull.number}/reviews`, reader, { event: 'PENDING', commit_id: head, body: 'UNPUBLISHED-DRAFT', comments: [{ path: 'review.txt', new_position: 3, old_position: 0, body: 'UNPUBLISHED-LINE' }] });
  let draftComments = await native(root + `/pulls/${pull.number}/reviews/${draft.id}/comments`, reader);
  const accepted = await native(root + '/forks', bob, { name: 'review-comments-fork' }), fork = await adapter.repo(bob, accepted.id), source = `/repos/${fork.owner}/${fork.name}`;
  for (let i = 0; i < 40; i++) { try { if ((await native(source + '/branches/main', bob)).commit.id) break; } catch { /* Fresh fixture readiness only. */ } if (i === 39) throw Error('Fresh Fork not ready'); await new Promise(r => setTimeout(r, 250)); }
  const forkHead = (await native(source + '/contents/fork.txt', bob, { branch: 'main', message: 'Fork fixture', content: Buffer.from('fork\n').toString('base64') })).commit.sha;
  await native(source, bob, { has_pull_requests: false }, 'PATCH');
  const fp = await native(root + '/pulls', bob, { title: 'Cross Fork comments', body: '', base: 'main', head: bob.user.login + ':main' });
  const fr = await native(root + `/pulls/${fp.number}/reviews`, alice, { event: 'COMMENT', commit_id: forkHead, body: '', comments: [{ path: 'fork.txt', new_position: 1, old_position: 0, body: 'Fork comment' }] });
  const oauth = await native('/user/applications/oauth2', alice, { name: 'Isolated review comments portal', redirect_uris: [origin + '/auth/callback'], confidential_client: true });
  let loseReply = false;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_PR_REVIEW_COMMENTS_ENABLED: 'true', WEB_PR_REVIEW_RESOLUTION_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'review-comments-security.sqlite'), AGENT_ENABLED: 'false' }, staticRoot: false, fetch: async (url, init) => {
    const address = new URL(String(url)), method = init?.method || 'GET'; if (/^\/api\/v1\/(repos\/|repositories\/)/.test(address.pathname)) traffic.push({ path: address.pathname, method });
    const r = await fetch(url, init); if (loseReply && method === 'POST' && address.pathname.endsWith('/resolve')) { loseReply = false; await r.body?.cancel(); throw Error('Injected lost receipt after actual native resolution'); } return r;
  } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS review comments OAuth: ' + label); };
  const login = async (actor: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage(), start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(prefix + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, csrf: me.csrfToken };
  };
  const endpoint = (cross = false, reviewId = cross ? fr.id : review.id, prNumber = cross ? fp.number : pull.number) => prefix + `/repos/${repo.id}/pulls/${prNumber}/reviews/${reviewId}/line-comments`;
  const query = (cross = false) => '?' + new URLSearchParams({ headRepoId: String(cross ? fork.id : repo.id), base, head: cross ? forkHead : currentHead });
  const preserved = async () => { const r = await native(root + `/pulls/${pull.number}/reviews/${draft.id}`, reader); assert.equal(r.state, 'PENDING'); assert.equal(r.comments_count, 1); assert.deepEqual(await native(root + `/pulls/${pull.number}/reviews/${draft.id}/comments`, reader), draftComments); };
  try {
    await app.listen({ port: Number(new URL(origin).port), host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const owner = await login(alice), contributor = await login(bob), viewer = await login(reader);
    // OAuth login updates native user.language/last_login, not draft content. Establish the full
    // draft baseline after login, first proving every non-profile field and author ID/login unchanged.
    const loggedInDraft = await native(root + `/pulls/${pull.number}/reviews/${draft.id}/comments`, reader);
    const content = (items: any[]) => items.map(({ user, ...c }) => ({ ...c, user: { id: user.id, login: user.login } }));
    assert.deepEqual(content(loggedInDraft), content(draftComments)); draftComments = loggedInDraft;
    const get = async (actor = owner, cross = false) => { const r = await actor.page.request.get(endpoint(cross) + query(cross)); assert.equal(r.status(), 200, await r.text()); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
    const body = (revision: string, action = 'resolve', cross = false) => ({ headRepoId: cross ? fork.id : repo.id, base, head: cross ? forkHead : currentHead, expectedRevision: revision, action, confirm: true, nonAtomic: true });
    const post = async (actor: typeof owner, selected: number, data: unknown, status = 200, cross = false) => { const r = await actor.page.request.post(endpoint(cross) + `/${selected}/resolution`, { headers: { Origin: origin, 'X-CSRF-Token': actor.csrf }, data }); assert.equal(r.status(), status, await r.text()); return r.json(); };
    await step('real OAuth private submitted flat comments exclude draft and native identity extras', async () => {
      const state = await get(viewer); assert.equal(state.items.length, 2); assert.ok(!/UNPUBLISHED|email|html_url|avatar_url/.test(JSON.stringify(state)));
      for (const actor of [owner, viewer]) { const r = await actor.page.request.get(endpoint(false, draft.id) + query()); assert.ok([404, 422].includes(r.status()), await r.text()); }
      const wrong = await owner.page.request.get(endpoint(false, review.id, fp.number) + query()); assert.equal(wrong.status(), 404);
    });
    await step('same-repository exact resolution and reopen preserve other comment and private pending draft', async () => {
      const before = await get(), id = before.items[0].id, after = await post(owner, id, body(before.revision)); assert.equal(after.items[0].resolver.id, alice.user.id); assert.equal(after.items[1].resolved, false);
      await post(owner, id, body(before.revision, 'unresolve'), 409); await post(contributor, id, body(after.revision, 'unresolve'), 409);
      const own = await get(contributor), reopened = await post(contributor, id, body(own.revision, 'unresolve')); assert.ok(reopened.items.every((c: any) => !c.resolved)); await preserved();
    });
    await step('read-only, CSRF, strict confirmation and wrong comment ID deny writes', async () => {
      const state = await get(), id = state.items[0].id; await post(viewer, id, body(state.revision), 403); await post(owner, 999999, body(state.revision), 404);
      await post(owner, id, { ...body(state.revision), nonAtomic: false }, 400);
      assert.equal((await owner.page.request.post(endpoint() + `/${id}/resolution`, { data: body(state.revision) })).status(), 403);
      assert.equal((await owner.page.request.get(endpoint() + query() + '&head=' + currentHead)).status(), 400);
    });
    await step('private direct Fork requires current source grant even for upstream owner', async () => {
      assert.equal((await owner.page.request.get(endpoint(true) + query(true))).status(), 404); await service.setMember(bob, fork, alice.user.login, 'read');
      const state = await get(owner, true), after = await post(owner, state.items[0].id, body(state.revision, 'resolve', true), 200, true); assert.equal(after.items[0].resolved, true);
      await post(owner, state.items[0].id, body(after.revision, 'unresolve', true), 200, true);
      await service.setMember(bob, fork, alice.user.login, null); assert.equal((await owner.page.request.get(endpoint(true) + query(true))).status(), 404);
    });
    await step('advanced head rejects old pin and retains historical native anchors under fresh pin', async () => {
      currentHead = (await native(root + '/contents/later.txt', alice, { branch: 'topic', message: 'Advance fictional head', content: Buffer.from('later\n').toString('base64') })).commit.sha;
      const old = '?' + new URLSearchParams({ headRepoId: String(repo.id), base, head }); assert.equal((await owner.page.request.get(endpoint() + old)).status(), 409);
      const state = await get(); assert.equal(state.context.headSha, currentHead); assert.equal(state.items[0].anchor.commitSha, head); await preserved();
    });
    await step('injected lost receipt is unknown; read-only reconciliation finds one native change without resend', async () => {
      const state = await get(), id = state.items[0].id, before = traffic.filter(t => t.method === 'POST').length; loseReply = true;
      const uncertain = await post(owner, id, body(state.revision), 503); assert.equal(uncertain.error.code, 'WRITE_OUTCOME_UNKNOWN'); assert.equal(traffic.filter(t => t.method === 'POST').length, before + 1);
      assert.equal((await get()).items.find((c: any) => c.id === id).resolved, true); await preserved();
    });
    await step('no portal review submissions/imports, revoked read and logout deny further access', async () => {
      assert.ok(traffic.filter(t => t.method !== 'GET').every(t => t.method === 'POST' && /\/pulls\/comments\/\d+\/(resolve|unresolve)$/.test(t.path))); assert.ok(!traffic.some(t => /\/compare\//.test(t.path)));
      await service.setMember(alice, repo, reader.user.login, null); assert.equal((await viewer.page.request.get(endpoint() + query())).status(), 404);
      assert.equal((await owner.page.request.post(origin + '/auth/logout', { headers: { Origin: origin, 'X-CSRF-Token': owner.csrf } })).status(), 200); assert.equal((await owner.page.request.get(endpoint() + query())).status(), 401);
    });
  } finally {
    await browser?.close(); await app.close(); writeFileSync(path.join(work, 'pr-review-comments-portal-report.json'), JSON.stringify({ isolated: true, realOAuth: true, checks, complete: checks.length === 7, traffic, receiptLoss: 'injected after actual native response; no automatic retry', productionDeployment: false }, null, 2));
  }
  return `Submitted PR line comments: ${checks.length} real OAuth groups; no thread-tree/reply or review submission claim`;
}
