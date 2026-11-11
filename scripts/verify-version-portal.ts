import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyVersionPortal(adapter: GiteaAdapter, service: GiteaCollaboration, alice: Identity, bob: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, prefix = origin + '/api/portal/v1', checks: string[] = [];
  const native = async (path: string, method = 'GET', body?: unknown, actor = alice) => (await adapter.request<any>('/api/v1' + path, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const repo = await service.create(alice, { name: 'portal-version', description: 'Version portal fixture', visibility: 'private' });
  const transferRepo = await service.create(alice, { name: 'portal-org-transfer', description: 'Organization portal fixture', visibility: 'private' });
  const nativeRoot = `/repos/${repo.owner}/${repo.name}`, transferRoot = `/repos/${transferRepo.owner}/${transferRepo.name}`;
  const base = (await native(nativeRoot + '/branches/main')).commit.id;
  const org = await native('/orgs/version-org');
  const oauth = await native('/user/applications/oauth2', 'POST', { name: 'Isolated version lifecycle portal', redirect_uris: [origin + '/auth/callback'], confidential_client: true });
  let loseTransferReply = false;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', HOST: '127.0.0.1', PORT: new URL(origin).port, PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret,
    WEB_WRITE_ENABLED: 'true', WEB_BINARY_WRITE_ENABLED: 'true', WEB_REFS_ENABLED: 'true', WEB_REF_MANAGEMENT_ENABLED: 'true', WEB_REPOSITORY_LIFECYCLE_ENABLED: 'true', WEB_ORGANIZATION_TRANSFER_ENABLED: 'true', REPOSITORY_LIFECYCLE_DB_PATH: path.join(work, 'version-operations.sqlite'), SECURITY_DB_PATH: path.join(work, 'version-security.sqlite'), AGENT_ENABLED: 'false' },
    staticRoot: path.resolve('dist'), fetch: async (url, init) => {
      const r = await fetch(url, init);
      if (loseTransferReply && init?.method === 'POST' && String(url).endsWith('/portal-org-transfer/transfer')) { loseTransferReply = false; await r.body?.cancel(); throw Error('Injected receipt loss after actual native transfer response'); }
      return r;
    } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS version portal: ' + label); };
  const login = async (actor: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage(), start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]); if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(prefix + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, csrf: me.csrfToken };
  };
  const post = async (p: { page: Page; csrf: string }, suffix: string, data: unknown, status = 200) => { const r = await p.page.request.post(prefix + suffix, { headers: { Origin: origin, 'X-CSRF-Token': p.csrf }, data }); assert.equal(r.status(), status, await r.text()); return r.json(); };
  const get = async (page: Page, suffix: string) => { const r = await page.request.get(prefix + suffix); assert.equal(r.status(), 200, await r.text()); return r.json(); };
  try {
    await app.listen({ port: Number(new URL(origin).port), host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const owner = await login(alice), member = await login(bob), portalRepo = `/repos/${repo.id}`;
    let binary: any;
    await step('real OAuth binary bytes, empty file and single-parent atomic update/delete without touching main', async () => {
      binary = await post(owner, portalRepo + '/binary-changes', { baseBranch: 'main', baseSha: base, newBranch: 'binary/first', message: 'Real binary fixture', confirm: true, files: [{ operation: 'create', path: 'data.bin', contentBase64: 'AP+ADQo=' }, { operation: 'create', path: 'empty.bin', contentBase64: '' }] }, 201);
      const content = await native(nativeRoot + '/contents/data.bin?ref=' + binary.commitSha), blob = await native(nativeRoot + '/git/blobs/' + content.sha); assert.equal(Buffer.from(blob.content, 'base64').toString('base64'), 'AP+ADQo=');
      const second = await post(owner, portalRepo + '/binary-changes', { baseBranch: binary.branch, baseSha: binary.commitSha, newBranch: 'binary/second', message: 'Update binary fixture', confirm: true, files: [{ operation: 'update', path: 'data.bin', contentBase64: '/wAB' }, { operation: 'delete', path: 'empty.bin' }] }, 201);
      assert.deepEqual((await native(nativeRoot + '/git/commits/' + second.commitSha)).parents.map((p: any) => p.sha), [binary.commitSha]); assert.equal((await native(nativeRoot + '/branches/main')).commit.id, base);
    });
    await step('strict binary contract, old text boundary, CSRF/read-only/revoked repository denial', async () => {
      const payload = { baseBranch: binary.branch, baseSha: binary.commitSha, newBranch: 'binary/denied', message: 'Denied fixture', files: [{ operation: 'create', path: 'bad.bin', contentBase64: 'AA==' }], confirm: true };
      assert.equal((await owner.page.request.post(prefix + portalRepo + '/binary-changes', { data: payload })).status(), 403);
      await post(owner, portalRepo + '/binary-changes', { ...payload, files: [{ operation: 'create', path: 'bad.bin', contentBase64: 'AB==' }] }, 400);
      await post(owner, portalRepo + '/changes', { baseBranch: binary.branch, baseSha: binary.commitSha, newBranch: 'text/denied', message: 'Text must not edit binary', files: [{ operation: 'update', path: 'data.bin', content: 'forbidden' }] }, 422);
      await service.setMember(alice, repo, bob.user.login, 'read'); await post(member, portalRepo + '/binary-changes', payload, 403);
      await service.setMember(alice, repo, bob.user.login, null); await post(member, portalRepo + '/binary-changes', payload, 404);
    });
    const observation = async (kind: string, name: string) => get(owner.page, portalRepo + '/refs/resolve?' + new URLSearchParams({ kind, name }));
    const manage = async (ref: any, extra: any = {}, actor = owner, status = 200) => post(actor, portalRepo + '/refs/manage', { action: 'delete', kind: ref.kind, name: ref.name, objectSha: ref.objectSha, commitSha: ref.commitSha, nonAtomic: true, confirm: true, ...extra }, status);
    await step('native rename, default branch change and typed branch/annotated-tag deletion via portal', async () => {
      await post(owner, portalRepo + '/refs', { kind: 'branch', name: 'manage/topic', baseBranch: 'main', baseSha: base }, 201);
      const ref = await observation('branch', 'manage/topic'); await manage(ref, { action: 'rename', newName: 'manage/设计' });
      const renamed = await observation('branch', 'manage/设计'); assert.equal(renamed.commitSha, base);
      await manage(renamed, { action: 'default', expectedDefault: 'main' }); assert.equal((await native(nativeRoot)).default_branch, renamed.name);
      await manage(renamed, {}, owner, 409);
      await manage(await observation('branch', 'main'), { action: 'default', expectedDefault: renamed.name });
      await post(owner, portalRepo + '/refs', { kind: 'tag', name: renamed.name, baseBranch: 'main', baseSha: base, message: 'Portal annotated tag' }, 201);
      const tag = await observation('tag', renamed.name); assert.notEqual(tag.objectSha, tag.commitSha); await manage(tag);
      assert.equal((await observation('branch', renamed.name)).commitSha, base); await manage(renamed);
    });
    await step('stale refs and protected branch never mutate; native tag protection remains authoritative', async () => {
      await post(owner, portalRepo + '/refs', { kind: 'branch', name: 'protected/topic', baseBranch: 'main', baseSha: base }, 201);
      const ref = await observation('branch', 'protected/topic'); await manage(ref, { objectSha: '0'.repeat(40) }, owner, 409);
      await native(nativeRoot + '/branch_protections', 'POST', { rule_name: ref.name, enable_push: false, enable_force_push: false, block_admin_merge_override: true }); await manage(ref, {}, owner, 403);
      await post(owner, portalRepo + '/refs', { kind: 'tag', name: 'protected-tag', baseBranch: 'main', baseSha: base }, 201);
      const tag = await observation('tag', 'protected-tag'); await native(nativeRoot + '/tag_protections', 'POST', { name_pattern: tag.name, whitelist_usernames: [alice.user.login], whitelist_teams: [] });
      await service.setMember(alice, repo, bob.user.login, 'write'); await manage(tag, {}, member, 503); assert.equal((await observation('tag', tag.name)).objectSha, tag.objectSha);
      await service.setMember(alice, repo, bob.user.login, null);
    });
    await step('real OAuth personal-to-own-organization transfer; injected lost receipt is only read-reconciled', async () => {
      const issue = await native(transferRoot + '/issues', 'POST', { title: 'Portal transfer retained issue' }), operationId = randomUUID();
      const payload = { operationId, owner: alice.user.login, name: transferRepo.name, organization: 'version-org', organizationId: org.id, expectedPrivate: true, confirm: true };
      loseTransferReply = true; const unknown = await post(owner, `/repos/${transferRepo.id}/transfer-organization`, payload, 503); assert.equal(unknown.error.code, 'REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN');
      assert.equal((await get(owner.page, '/repository-operations/' + operationId)).state, 'uncertain');
      assert.equal((await member.page.request.get(prefix + '/repository-operations/' + operationId)).status(), 404);
      await post(owner, `/repos/${transferRepo.id}/transfer-organization`, payload, 409);
      const stored = await native('/repositories/' + transferRepo.id); assert.equal(stored.id, transferRepo.id); assert.equal(stored.owner.id, org.id); assert.equal(stored.private, true);
      assert.equal((await native(`/repos/version-org/${transferRepo.name}/issues/${issue.number}`)).id, issue.id);
      assert.equal((await post(owner, '/repository-operations/' + operationId + '/reconcile', { confirm: true })).state, 'completed');
    });
    await step('metadata-only audit and logout denial; no model, Runner or repository code execution', async () => {
      const audit = await get(owner.page, portalRepo + '/security/audit'); assert.ok(audit.items.some((r: any) => r.event === 'ref.delete.completed')); assert.ok(!JSON.stringify(audit).includes('AP+ADQo='));
      assert.equal((await owner.page.request.post(origin + '/auth/logout', { headers: { Origin: origin, 'X-CSRF-Token': owner.csrf } })).status(), 200);
      assert.equal((await owner.page.request.get(prefix + portalRepo + '/refs?kind=branch')).status(), 401);
    });
  } finally {
    await browser?.close(); await app.close(); writeFileSync(path.join(work, 'version-portal-report.json'), JSON.stringify({ isolated: true, realOAuth: true, checks, complete: checks.length === 6, organizationReceiptLoss: 'injected after real upstream response; not a natural network failure', productionDeployment: false }, null, 2));
  }
  return `Version real OAuth: ${checks.length} groups; binary, refs, organization transfer and injected receipt recovery`;
}
