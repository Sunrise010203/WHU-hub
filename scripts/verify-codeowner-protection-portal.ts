// Fresh fictional accounts and real browser OAuth. Native fixtures never enable a portal review POST.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyCodeownerProtectionPortal(adapter: GiteaAdapter, service: GiteaCollaboration, alice: Identity, bob: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, prefix = origin + '/api/portal/v1', checks: string[] = [], traffic: Array<{ method: string; path: string; body?: unknown }> = [];
  const native = async (suffix: string, actor = alice, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>('/api/v1' + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const repo = await service.create(alice, { name: 'codeowner-protection-portal', description: 'Real OAuth rule fixture', visibility: 'private' }), root = `/repos/${repo.owner}/${repo.name}`;
  await service.setMember(alice, repo, bob.user.login, 'write'); await service.setMember(alice, repo, reader.user.login, 'read');
  let head = (await native(root + '/contents/.gitea/CODEOWNERS', alice, { branch: 'main', message: 'Synthetic codeowners source', content: Buffer.from('* @' + bob.user.login + '\n').toString('base64') })).commit.sha;
  await native(root + '/branch_protections', alice, { rule_name: 'main', enable_push: false, enable_force_push: false, enable_status_check: true, status_check_contexts: ['ci/fixture'], required_approvals: 1, dismiss_stale_approvals: true, block_on_rejected_reviews: true, block_on_outdated_branch: true, block_admin_merge_override: true, block_on_codeowner_reviews: false, require_signed_commits: false });
  const initialRule = await native(root + '/branch_protections/main');
  const oauth = await native('/user/applications/oauth2', alice, { name: 'Isolated CODEOWNERS portal', redirect_uris: [origin + '/auth/callback'], confidential_client: true });
  let loseReply = false;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_CODEOWNER_PROTECTION_ENABLED: 'true', WEB_CODEOWNER_PROTECTION_WRITE_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'codeowner-security.sqlite'), AGENT_ENABLED: 'false' }, staticRoot: false, fetch: async (url, init) => {
    const address = new URL(String(url)), method = init?.method || 'GET'; if (/^\/api\/v1\/(repos\/|repositories\/)/.test(address.pathname)) traffic.push({ path: address.pathname, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    const r = await fetch(url, init); if (loseReply && method === 'PATCH' && address.pathname.endsWith('/branch_protections/main')) { loseReply = false; await r.body?.cancel(); throw Error('Injected lost receipt after actual native rule PATCH'); } return r;
  } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS CODEOWNERS OAuth: ' + label); };
  const login = async (actor: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage(), start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(prefix + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, csrf: me.csrfToken };
  };
  const endpoint = prefix + `/repos/${repo.id}/security/codeowner-protection`, query = '?branch=main';
  try {
    await app.listen({ port: Number(new URL(origin).port), host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const owner = await login(alice), writer = await login(bob), viewer = await login(reader);
    const get = async () => { const r = await owner.page.request.get(endpoint + query); assert.equal(r.status(), 200, await r.text()); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
    const body = (revision: string, enabled = true) => ({ branch: 'main', head, codeOwnerReviews: enabled, expectedRevision: revision, nonAtomic: true, confirm: true });
    const post = async (actor: typeof owner, data: unknown, status = 200) => { const r = await actor.page.request.post(endpoint, { headers: { Origin: origin, 'X-CSRF-Token': actor.csrf }, data }); assert.equal(r.status(), status, await r.text()); return r.json(); };
    await step('real OAuth admin reads immutable CODEOWNERS text and precise native rule safeguards', async () => {
      const r = await get(); assert.equal(r.head, head); assert.equal(r.codeowners.content, '* @' + bob.user.login + '\n'); assert.deepEqual(r.safeguards.contexts, ['ci/fixture']); assert.equal(r.safeguards.approvals, 1); assert.equal(r.safeguards.blockOutdatedBranch, true); assert.equal(r.requireSignedCommits, false);
      for (const actor of [writer, viewer]) assert.equal((await actor.page.request.get(endpoint + query)).status(), 403);
    });
    await step('enable/disable exactly one native option preserving status/review/push/signature safeguards', async () => {
      const before = await get(), enabled = await post(owner, body(before.revision)); assert.equal(enabled.codeOwnerReviews, true);
      const nativeEnabled = await native(root + '/branch_protections/main'); assert.deepEqual({ ...nativeEnabled, block_on_codeowner_reviews: initialRule.block_on_codeowner_reviews, updated_at: initialRule.updated_at }, initialRule);
      const basicResponse = await owner.page.request.get(prefix + `/repos/${repo.id}/security/protections`); assert.equal(basicResponse.status(), 200); const basic = (await basicResponse.json()).items[0]; assert.equal(basic.advanced, true);
      const overwrite = await owner.page.request.put(prefix + `/repos/${repo.id}/security/protection`, { headers: { Origin: origin, 'X-CSRF-Token': owner.csrf }, data: { branch: 'main', contexts: ['ci/fixture'], approvals: 1, expected: basic.revision } }); assert.equal(overwrite.status(), 409);
      await post(owner, body(before.revision, false), 409); assert.equal((await post(owner, body(enabled.revision, false))).codeOwnerReviews, false);
    });
    await step('nonadmin/CSRF/unconfirmed/signature mutations and duplicate query are rejected', async () => {
      const state = await get(); for (const actor of [writer, viewer]) await post(actor, body(state.revision), 403);
      assert.equal((await owner.page.request.post(endpoint, { data: body(state.revision) })).status(), 403);
      await post(owner, { ...body(state.revision), nonAtomic: false }, 400); await post(owner, { ...body(state.revision), requireSignedCommits: true }, 400);
      assert.equal((await owner.page.request.get(endpoint + query + '&branch=main')).status(), 400);
    });
    await step('changed rule revision and overlapping rule reject writes without removing existing policies', async () => {
      const before = await get(); await native(root + '/branch_protections/main', alice, { required_approvals: 2 }, 'PATCH'); await post(owner, body(before.revision), 409); assert.equal((await get()).safeguards.approvals, 2);
      await native(root + '/branch_protections', alice, { rule_name: 'release/*', enable_push: false }); assert.equal((await owner.page.request.get(endpoint + query)).status(), 422);
      await native(root + '/branch_protections/' + encodeURIComponent('release/*'), alice, undefined, 'DELETE');
    });
    await step('lost PATCH receipt returns unknown once and read-only reconciliation proves actual flag', async () => {
      const state = await get(), count = traffic.filter(t => t.method === 'PATCH').length; loseReply = true; const r = await post(owner, body(state.revision), 503); assert.equal(r.error.code, 'WRITE_OUTCOME_UNKNOWN'); assert.equal(traffic.filter(t => t.method === 'PATCH').length, count + 1); assert.equal((await get()).codeOwnerReviews, true);
    });
    await step('revocation/logout deny further access and all portal native writes contain only one field', async () => {
      assert.ok(traffic.filter(t => t.method !== 'GET').every(t => t.method === 'PATCH' && t.path.endsWith('/branch_protections/main') && JSON.stringify(Object.keys(t.body as object)) === '["block_on_codeowner_reviews"]'));
      assert.ok(!traffic.some(t => /\/reviews|\/merge|\/compare\//.test(t.path)));
      await service.setMember(alice, repo, bob.user.login, null); assert.equal((await writer.page.request.get(endpoint + query)).status(), 404);
      assert.equal((await owner.page.request.post(origin + '/auth/logout', { headers: { Origin: origin, 'X-CSRF-Token': owner.csrf } })).status(), 200); assert.equal((await owner.page.request.get(endpoint + query)).status(), 401);
    });
  } finally {
    await browser?.close(); await app.close(); writeFileSync(path.join(work, 'codeowner-protection-portal-report.json'), JSON.stringify({ isolated: true, realOAuth: true, checks, complete: checks.length === 6, traffic, receiptLoss: 'injected after actual native PATCH; no automatic retry', productionDeployment: false }, null, 2));
  }
  return `CODEOWNERS protection: ${checks.length} real OAuth groups; no signature-policy write or review/merge endpoint`;
}
