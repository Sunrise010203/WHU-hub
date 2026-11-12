// API-only governance, with real OAuth and the existing Issue read/comment UI.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyIssueGovernancePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, screenshots: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Issue governance acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'governance-security.sqlite');
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_RELATIONS_ENABLED: 'true', WEB_ISSUE_GOVERNANCE_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true }); let completed = false, phase = 'startup';
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Issue governance OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, route: string, method = 'GET', data?: unknown, status = 200) => { const r = await s.page.request.fetch(api + route, { method, headers: s.headers, ...(data === undefined ? {} : { data }) }); assert.equal(r.status(), status, `${method} ${route}: ${r.status()} ${(await r.text()).slice(0, 180)}`); return r.json(); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    const repo = await service.create(owner, { name: 'issue-governance-oauth', description: '', visibility: 'private' }); evidence.repoId = repo.id; await service.setMember(owner, repo, member.user.login, 'write');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, portal = `/repos/${repo.id}`, native = async (p: string, method = 'GET', data?: unknown, actor = owner) => (await adapter.request<any>(root + p, actor, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
    const issue = await native('/issues', 'POST', { title: 'Governed issue', body: '# PRIVATE-GOVERNANCE-CONTENT' }, member), dependency = await native('/issues', 'POST', { title: 'Required work', body: 'Dependency body' }), blocked = await native('/issues', 'POST', { title: 'Blocked work', body: 'Blocked body' });
    await native(`/issues/${issue.number}/dependencies`, 'POST', { owner: repo.owner, repo: repo.name, index: dependency.number }); await native(`/issues/${blocked.number}/dependencies`, 'POST', { owner: repo.owner, repo: repo.name, index: issue.number });
    const refs = async () => (await native('/git/refs')).map((r: any) => [r.ref, r.object.sha]), beforeRefs = await refs();
    const invariant = (r: any) => [r.id, r.number, r.title, r.body, r.state, r.user.id, r.labels, r.assignees, r.milestone], original = invariant(await native('/issues/' + issue.number));
    const gp = (n = issue.number) => portal + `/issues/${n}/governance`, change = async (s: typeof a, n: number, action: 'lock' | 'pin', value: boolean) => { const snapshot = await call(s, gp(n)), field = action === 'lock' ? 'locked' : 'pinned'; return call(s, gp(n) + '/' + action, 'POST', { expectedRevision: snapshot.revision, confirm: true, nonAtomic: true, [field]: value }); };
    await step('readonly nonauthor reads exact dependency directions; admin-only governance rejects read and ordinary write', async () => {
      await service.setMember(owner, repo, member.user.login, 'read'); const r = await call(b, portal + `/issues/${issue.number}/relations`); assert.deepEqual(r.dependencies.map((v: any) => v.number), [dependency.number]); assert.deepEqual(r.blocks.map((v: any) => v.number), [blocked.number]); assert.equal(r.complete, true); assert.doesNotMatch(JSON.stringify(r), /PRIVATE-GOVERNANCE-CONTENT|http:|user/);
      for (const role of ['read', 'write'] as const) { await service.setMember(owner, repo, member.user.login, role); await call(b, gp(), 'GET', undefined, 403); const s = await call(a, gp()); await call(b, gp() + '/lock', 'POST', { expectedRevision: s.revision, confirm: true, nonAtomic: true, locked: true }, 403); }
    });
    await step('owner pins two Issues; stale revision refused and native ordered list preserved', async () => {
      await change(a, dependency.number, 'pin', true); const s = await call(a, gp()); const r = await change(a, issue.number, 'pin', true); assert.equal(r.pinned, true); assert.deepEqual(r.pins.map((p: any) => p.number), [dependency.number, issue.number]);
      await call(a, gp() + '/lock', 'POST', { expectedRevision: s.revision, confirm: true, nonAtomic: true, locked: true }, 409); assert.deepEqual((await native('/issues/pinned')).map((r: any) => r.number), [dependency.number, issue.number]);
    });
    await step('nonowner admin locks pinned Issue; read author cannot comment or manage, write member can comment', async () => {
      await service.setMember(owner, repo, member.user.login, 'admin'); assert.equal((await adapter.repo(member, repo.id)).permissions.admin, true); const r = await change(b, issue.number, 'lock', true); assert.equal(r.locked, true); assert.equal((await native('/issues/' + issue.number)).is_locked, true);
      await service.setMember(owner, repo, member.user.login, 'read'); await call(b, gp(), 'GET', undefined, 403);
      const denied = await b.page.request.post(api + portal + `/issues/${issue.number}/comments`, { headers: b.headers, data: { body: 'Locked read author denied' } }); assert.equal(denied.status(), 404);
      await service.setMember(owner, repo, member.user.login, 'write'); await call(b, portal + `/issues/${issue.number}/comments`, 'POST', { body: 'Writer may discuss while locked' });
      await change(a, issue.number, 'lock', false); assert.equal((await native('/issues/' + issue.number)).is_locked, false); await service.setMember(owner, repo, member.user.login, 'read'); await call(b, portal + `/issues/${issue.number}/comments`, 'POST', { body: 'Read author after unlock' });
    });
    await step('owner unpins subject, nonowner admin unpins anchor; content, other pins and Git refs preserved', async () => {
      const r = await change(a, issue.number, 'pin', false); assert.deepEqual(r.pins.map((p: any) => p.number), [dependency.number]); await service.setMember(owner, repo, member.user.login, 'admin'); await change(b, dependency.number, 'pin', false);
      assert.deepEqual(await native('/issues/pinned'), []); assert.deepEqual(invariant(await native('/issues/' + issue.number)), original); assert.deepEqual(await refs(), beforeRefs);
    });
    await step('disabled Issue unit and archived repository cannot dispatch governance writes; archived relation reads remain valid', async () => {
      let s = await call(a, gp()); await native('', 'PATCH', { has_issues: false }); await call(a, portal + `/issues/${issue.number}/relations`, 'GET', undefined, 422); await call(a, gp() + '/pin', 'POST', { expectedRevision: s.revision, confirm: true, nonAtomic: true, pinned: true }, 422); await native('', 'PATCH', { has_issues: true });
      s = await call(a, gp()); await native('', 'PATCH', { archived: true }); await call(a, gp() + '/lock', 'POST', { expectedRevision: s.revision, confirm: true, nonAtomic: true, locked: true }, 409); const rel = await call(a, portal + `/issues/${issue.number}/relations`); assert.equal(rel.dependencies.length, 1); await native('', 'PATCH', { archived: false });
      assert.equal((await native('/issues/' + issue.number)).is_locked, false); assert.deepEqual(await native('/issues/pinned'), []);
    });
    await step('existing narrow read UI renders original Issue and comments; revocation clears private content and logout rejects reads', async () => {
      await b.page.setViewportSize({ width: 375, height: 812 }); await b.page.goto(origin + `/repo/${repo.id}/issues/${issue.number}`); await expect(b.page.getByRole('heading', { name: /^Governed issue/ })).toBeVisible(); await expect(b.page.locator('.collab-markdown').first()).toContainText('PRIVATE-GOVERNANCE-CONTENT'); await expect(b.page.getByText('Read author after unlock', { exact: true })).toBeVisible();
      assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await b.page.screenshot({ path: path.join(work, 'governance-existing-issue-mobile.png'), fullPage: true }); screenshots.push('governance-existing-issue-mobile.png');
      await service.setMember(owner, repo, member.user.login, null); await call(b, portal + `/issues/${issue.number}/relations`, 'GET', undefined, 404); await call(b, gp(), 'GET', undefined, 404); await b.page.reload(); await expect(b.page.getByRole('alert').first()).toBeVisible(); await expect(b.page.locator('body')).not.toContainText('PRIVATE-GOVERNANCE-CONTENT');
      await a.page.getByRole('button', { name: '退出登录', exact: true }).click(); await call(a, portal + `/issues/${issue.number}/relations`, 'GET', undefined, 401); assert.deepEqual(errors, []);
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,actor,detail FROM security_audit WHERE repo=? AND event IN ('issue.governance.lock','issue.governance.pin') ORDER BY id").all(evidence.repoId); assert.equal(rows.length, 6); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE-GOVERNANCE-CONTENT|Governed issue/); evidence.audit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'issue-governance-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, screenshots, realOAuth: true, exactScopes: OAUTH_SCOPES, mocked: false, seededBusinessRows: false, newGovernanceUi: false, dependencyWritesImplemented: false, productionEnabled: false }, null, 2));
  }
  return `Issue governance real OAuth: ${checks.length} groups; API-only plus existing read/comment UI`;
}
