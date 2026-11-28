import assert from 'node:assert/strict';
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueBatchFixture } from './verify-issue-batch-gate';

export async function verifyDiscussionsGovernancePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueBatchFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/discussions';
  const checks: string[] = [], errors: string[] = [], nativeApiRequests: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', repoReads = 0, revokeAt = 0;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Discussions governance acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const file = path.join(work, 'discussions-governance.sqlite'), auditFile = path.join(work, 'discussions-governance-security.sqlite');
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', DISCUSSIONS_DB_PATH: file, AGENT_ENABLED: 'false', SECURITY_DB_PATH: auditFile, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin);
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && ++repoReads === revokeAt) { revokeAt = 0; await service.setMember(owner, f.repo, member.user.login, null); evidence.actualRevocations = (evidence.actualRevocations ?? 0) + 1; }
    const r = await fetch(url, init); if (u.pathname.startsWith('/api/')) { assert.equal(method, 'GET'); nativeApiRequests.push({ method, path: u.pathname, status: r.status }); } return r;
  };
  const open = (governance = true, upgrade = false, target = file) => createApp({ env: { ...env, DISCUSSIONS_DB_PATH: target, WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: String(governance), DISCUSSIONS_SCHEMA_UPGRADE_ENABLED: String(upgrade) }, fetch: fetcher });
  let app = await open(false); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const stopPortal = async () => { for (const context of browser.contexts()) await context.close(); assert.equal(browser.contexts().length, 0); await app.close(); evidence.quiescedPortalStops = (evidence.quiescedPortalStops ?? 0) + 1; };
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); await page.waitForLoadState('networkidle'); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, method: 'GET' | 'POST', suffix = '', body?: any, status = 200) => {
    const r = method === 'GET' ? await s.page.request.get(api + route + suffix) : await s.page.request.post(api + route + suffix, { headers: s.headers, data: body }); assert.equal(r.status(), status, await r.text()); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json();
  };
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); };
  const listen = () => app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
  const sqlRows = (target: string) => { const db = new DatabaseSync(target, { readOnly: true }); try { return Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers'].map(t => [t, db.prepare('SELECT * FROM discussion_' + t + ' ORDER BY rowid').all()])); } finally { db.close(); } };
  const stableIssue = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, labels: r.labels, assignees: r.assignees.map((u: any) => u.id), milestone: r.milestone, ref: r.ref, is_locked: r.is_locked, projects: r.projects, assets: r.assets }), stablePull = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, head: [r.head.repo.id, r.head.ref, r.head.sha], base: [r.base.repo.id, r.base.ref, r.base.sha], merged: r.merged });
  const refs = await f.send('/git/refs'), issues = await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), pull = stablePull(await f.send('/pulls/' + f.pull.number));
  let revision = 0, categoryId = '', topicId = '', answerId = '', childId = '', peerId = '';
  try {
    await f.send('', 'PATCH', { has_issues: false, has_pull_requests: false }); await service.setMember(owner, f.repo, member.user.login, 'read'); await listen(); let a = await login(owner), b = await login(member);
    const save = async (s: Session, suffix: string, body: any) => { const r = await call(s, 'POST', suffix, { revision, ...body }); revision = r.revision; return r; };
    await step('real OAuth v1 read-member question reply and answer rows are created via unchanged basic API with Issue and PR units disabled', async () => {
      const r = await adapter.repo(member, f.repo.id); assert.equal(r.issuesEnabled, false); assert.equal(r.pullsEnabled, false); assert.equal(r.permissions.write, false); assert.equal(r.permissions.admin, false);
      await save(a, '/settings', { enabled: true }); categoryId = (await save(a, '/categories', { name: 'Q&A', kind: 'question' })).categoryId;
      topicId = (await save(b, '/topics', { categoryId, title: 'Original question', body: '## ORIGINAL\r\n正文\r\n' })).topicId;
      answerId = (await save(a, '/topics/' + topicId + '/replies', { body: 'Original accepted answer\r\n', parentId: null })).replyId;
      childId = (await save(b, '/topics/' + topicId + '/replies', { body: 'Original child\r\n', parentId: answerId })).replyId;
      await save(b, '/topics/' + topicId + '/replies', { body: 'Other root', parentId: null }); await save(b, '/topics/' + topicId + '/answer', { replyId: answerId });
      const d = await call(b, 'GET', '/topics/' + topicId); assert.equal(d.topic.contentVersion, undefined); await call(b, 'POST', '/topics/' + topicId + '/content', { revision, body: 'disabled' }, 503); evidence.v1RowsCreatedByOAuth = true;
    });
    await step('stopped v1 offline backup and explicit schema2 upgrade preserve all original SQL fields and require opt-in', async () => {
      await stopPortal(); const backup = path.join(work, 'v1-offline-backup.sqlite'); copyFileSync(file, backup); const before = sqlRows(backup);
      await assert.rejects(open(), /explicit DISCUSSIONS_SCHEMA_UPGRADE_ENABLED/); app = await open(true, true); await listen(); a = await login(owner); b = await login(member);
      const after = sqlRows(file); for (const name of Object.keys(before)) { assert.equal(after[name].length, before[name].length); for (let i = 0; i < before[name].length; i++) for (const key of Object.keys(before[name][i])) assert.deepEqual(after[name][i][key], before[name][i][key]); }
      const d = await call(b, 'GET', '/topics/' + topicId); assert.equal(d.revision, revision); assert.equal(d.topic.contentVersion, 1); assert.equal(d.acceptedAnswer.id, answerId); assert.deepEqual(d.topic.moderation, { pinned: false, locked: false, closed: false, hidden: false }); assert.equal((await call(b, 'GET', '/topics/' + topicId + '/history')).versions.total, 0); evidence.explicitOfflineUpgrade = true;
    });
    await step('actual read author edits Unicode CRLF topic and own reply while admin cannot impersonate; exact prior versions and answer binding survive', async () => {
      const base = '/topics/' + topicId, original = await call(b, 'GET', base);
      await call(a, 'POST', base + '/content', { revision, body: 'admin must not impersonate' }, 403);
      await save(b, base + '/content', { body: '## EDITED\r\n精确正文\r\n' }); await save(b, base + '/replies/' + childId + '/content', { body: 'Edited child\r\n' }); await save(a, base + '/replies/' + answerId + '/content', { body: 'Edited accepted answer\r\n' });
      const d = await call(b, 'GET', base); assert.equal(d.topic.title, original.topic.title); assert.deepEqual(d.topic.author, original.topic.author); assert.equal(d.topic.createdAt, original.topic.createdAt); assert.equal(d.acceptedAnswer.id, answerId); assert.equal(d.acceptedAnswer.body, 'Edited accepted answer\r\n');
      const h = await call(b, 'GET', base + '/history'); assert.equal(h.versions.total, 1); assert.equal(h.versions.items[0].body, '## ORIGINAL\r\n正文\r\n'); assert.equal(h.currentVersion, 2);
      await call(b, 'GET', base + '/replies/' + answerId + '/history', undefined, 403); assert.equal((await call(a, 'GET', base + '/replies/' + answerId + '/history')).versions.items[0].body, 'Original accepted answer\r\n');
      await call(b, 'POST', base + '/content', { revision, body: d.topic.body }, 422); assert.equal((await call(b, 'GET', base)).revision, revision); evidence.exactPriorBytes = true;
    });
    await step('admin lock and author close independently enforce old basic writes and new edit paths until explicit reopen', async () => {
      const base = '/topics/' + topicId; await call(b, 'POST', base + '/moderation', { revision, field: 'locked', value: true }, 403); await save(a, base + '/moderation', { field: 'locked', value: true });
      await call(b, 'POST', base + '/replies', { revision, body: 'denied', parentId: null }, 409); await call(b, 'POST', base + '/answer', { revision, replyId: null }, 409); await call(b, 'POST', base + '/content', { revision, body: 'denied' }, 409); await call(a, 'POST', base + '/replies/' + answerId + '/content', { revision, body: 'denied' }, 409);
      await save(b, base + '/moderation', { field: 'closed', value: true }); await save(a, base + '/moderation', { field: 'locked', value: false }); await call(b, 'POST', base + '/replies', { revision, body: 'still closed', parentId: null }, 409); await save(b, base + '/moderation', { field: 'closed', value: false });
      assert.equal((await call(b, 'GET', base)).replies.total, 3); evidence.oldPathsEnforceGovernance = true;
    });
    await step('actual hidden accepted parent suppresses child and history and clears answer atomically; explicit admin view preserves both replies', async () => {
      const base = '/topics/' + topicId; await save(a, base + '/replies/' + answerId + '/moderation', { hidden: true });
      const d = await call(b, 'GET', base); assert.equal(d.replies.total, 1); assert.equal(d.acceptedAnswer, null); assert.doesNotMatch(JSON.stringify(d), /Edited accepted|Edited child/);
      for (const s of [a, b]) await call(s, 'GET', base + '/replies/' + childId + '/history', undefined, 404);
      const mod = await call(a, 'GET', '/moderation/topics/' + topicId); assert.equal(mod.replies.total, 3); assert.equal(mod.replies.items.find((r: any) => r.id === childId).parentHidden, true); assert.equal((await call(a, 'GET', '/moderation/topics/' + topicId + '/replies/' + childId + '/history')).versions.items[0].body, 'Original child\r\n'); await call(b, 'GET', '/moderation/topics', undefined, 403);
      await save(a, base + '/replies/' + answerId + '/moderation', { hidden: false }); assert.equal((await call(b, 'GET', base)).acceptedAnswer, null); await save(b, base + '/answer', { replyId: answerId }); evidence.hiddenTreeAndAnswer = true;
    });
    await step('pinned ordering and reversible topic hiding distinguish normal and explicit moderator views including admin history', async () => {
      peerId = (await save(b, '/topics', { categoryId, title: 'Pinned peer', body: 'HIDDEN-PEER-BODY' })).topicId;
      await save(a, '/topics/' + peerId + '/moderation', { field: 'pinned', value: true }); assert.equal((await call(b, 'GET')).topics.items[0].id, peerId);
      await save(a, '/topics/' + peerId + '/moderation', { field: 'hidden', value: true }); assert.equal((await call(b, 'GET')).topics.total, 1);
      for (const s of [a, b]) { await call(s, 'GET', '/topics/' + peerId, undefined, 404); await call(s, 'GET', '/topics/' + peerId + '/history', undefined, 404); }
      const mod = await call(a, 'GET', '/moderation/topics/' + peerId); assert.equal(mod.topic.body, 'HIDDEN-PEER-BODY'); assert.equal(mod.topic.moderation.pinned, true); assert.equal((await call(a, 'GET', '/moderation/topics')).topics.total, 2);
      await save(a, '/topics/' + peerId + '/moderation', { field: 'hidden', value: false }); assert.equal((await call(b, 'GET')).topics.items[0].id, peerId); await save(a, '/topics/' + peerId + '/moderation', { field: 'hidden', value: true });
    });
    await step('same-revision concurrent content updates produce one committed version and one conflict, not duplicate history', async () => {
      const base = '/topics/' + topicId, before = (await call(b, 'GET', base + '/history')).versions.total;
      const responses = await Promise.all(['Concurrent A', 'Concurrent B'].map(body => b.page.request.post(api + route + base + '/content', { headers: b.headers, data: { revision, body } }))); assert.deepEqual(responses.map(r => r.status()).sort(), [200, 409]); revision++;
      const d = await call(b, 'GET', base), h = await call(b, 'GET', base + '/history'); assert.ok(['Concurrent A', 'Concurrent B'].includes(d.topic.body)); assert.equal(d.revision, revision); assert.equal(h.versions.total, before + 1); evidence.contentCAS = true;
    });
    await step('real postcommit revoke returns unknown while owner independently reads exactly one edit and old version; final history revoke leaks nothing', async () => {
      const base = '/topics/' + topicId, before = (await call(b, 'GET', base + '/history')).versions.total; repoReads = 0; revokeAt = 3;
      const r = await call(b, 'POST', base + '/content', { revision, body: 'COMMITTED-BEFORE-REAL-REVOKE\r\n' }, 503); assert.equal(revokeAt, 0); assert.equal(r.error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r), ['error']); assert.doesNotMatch(JSON.stringify(r), /COMMITTED|revision|topicId|history/); revision++;
      const d = await call(a, 'GET', base), h = await call(a, 'GET', base + '/history'); assert.equal(d.topic.body, 'COMMITTED-BEFORE-REAL-REVOKE\r\n'); assert.equal(h.versions.total, before + 1); assert.equal(d.acceptedAnswer.id, answerId); await call(b, 'GET', base, undefined, 404); await service.setMember(owner, f.repo, member.user.login, 'read');
      repoReads = 0; revokeAt = 3; const hidden = await call(b, 'GET', base + '/history', undefined, 404); assert.equal(revokeAt, 0); assert.doesNotMatch(JSON.stringify(hidden), /ORIGINAL|精确|versions|replacedBy/); await service.setMember(owner, f.repo, member.user.login, 'read'); evidence.realPostcommitUncertain = true;
    });
    await step('archive CSRF Origin HEAD and logout stay effective with new governance/history paths', async () => {
      const base = '/topics/' + topicId; await f.send('', 'PATCH', { archived: true }); await call(a, 'POST', base + '/moderation', { revision, field: 'hidden', value: true }, 409); await call(b, 'POST', base + '/content', { revision, body: 'denied' }, 409); await call(a, 'GET', base + '/history'); await f.send('', 'PATCH', { archived: false });
      for (const headers of [{ ...b.headers, 'X-CSRF-Token': 'bad' }, { ...b.headers, Origin: 'http://foreign.invalid' }]) assert.equal((await b.page.request.post(api + route + base + '/content', { headers, data: { revision, body: 'denied' } })).status(), 403);
      const head = await b.page.request.head(api + route + base + '/history'); assert.equal(head.status(), 200); assert.equal(await head.text(), ''); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, 'GET', base + '/history', undefined, 401);
    });
    await step('v2 governance-off fails closed on old API and offline v2 backup restored to new path retains history moderation and all native data', async () => {
      await stopPortal(); const backup = path.join(work, 'v2-offline-backup.sqlite'), restored = path.join(work, 'v2-restored.sqlite'); copyFileSync(file, backup); copyFileSync(backup, restored);
      app = await open(false, false, restored); await listen(); a = await login(owner); b = await login(member); for (const suffix of ['', '/topics/' + topicId, '/topics/' + peerId, '/topics/' + topicId + '/history']) { const r = await call(b, 'GET', suffix, undefined, 503); assert.doesNotMatch(JSON.stringify(r), /HIDDEN-PEER|COMMITTED|versions/); } await call(a, 'POST', '/settings', { revision, enabled: false }, 503); await stopPortal();
      app = await open(true, false, restored); await listen(); a = await login(owner); b = await login(member); const d = await call(b, 'GET', '/topics/' + topicId); assert.equal(d.revision, revision); assert.equal(d.topic.body, 'COMMITTED-BEFORE-REAL-REVOKE\r\n'); assert.equal(d.topic.contentVersion, 4); assert.equal((await call(b, 'GET', '/topics/' + topicId + '/history')).versions.total, 3); assert.equal((await call(b, 'GET')).topics.total, 1); assert.equal((await call(a, 'GET', '/moderation/topics/' + peerId)).topic.moderation.hidden, true);
      await f.send('', 'PATCH', { has_issues: true, has_pull_requests: true }); assert.deepEqual(await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), issues); assert.deepEqual(stablePull(await f.send('/pulls/' + f.pull.number)), pull); assert.deepEqual(await f.send('/git/refs'), refs); assert.ok(nativeApiRequests.every(r => r.method === 'GET')); assert.deepEqual(errors, []);
      const db = new DatabaseSync(restored, { readOnly: true }); try { assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []); assert.equal(db.prepare('SELECT version FROM discussion_origin').get()!.version, 2); evidence.sqlCounts = Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers', 'history'].map(t => [t, db.prepare('SELECT count(*) n FROM discussion_' + t).get()!.n])); } finally { db.close(); } evidence.offlineV2Restore = true; evidence.allNativeFixturesPreserved = true;
    }); completed = true;
  } finally {
    await stopPortal(); await browser.close();
    if (completed) { const db = new DatabaseSync(auditFile, { readOnly: true }); try { const rows = db.prepare("SELECT event,repo,actor,detail FROM security_audit WHERE event LIKE 'discussions.%' ORDER BY id").all(); assert.ok(rows.length); for (const r of rows) { assert.equal(r.repo, f.repo.id); assert.doesNotMatch(String(r.detail), /ORIGINAL|EDITED|COMMITTED|HIDDEN-PEER|Original|正文|accessToken|oauthScopes|"body"|"title"/); } evidence.idOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'discussions-governance-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, fixtureNativeRevocation: true, seededBusinessRows: false, realDatabaseMigrated: false, fixtureOfflineMigrationOnly: true, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Discussions governance real OAuth: ${checks.length} groups`;
}
