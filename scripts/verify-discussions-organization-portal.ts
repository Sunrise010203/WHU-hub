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

export async function verifyDiscussionsOrganizationPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueBatchFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/discussions';
  const checks: string[] = [], errors: string[] = [], nativeApiRequests: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', repoReads = 0, revokeAt = 0;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Discussions organization acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const file = path.join(work, 'discussions-organization.sqlite'), auditFile = path.join(work, 'discussions-organization-security.sqlite');
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', DISCUSSIONS_DB_PATH: file, AGENT_ENABLED: 'false', SECURITY_DB_PATH: auditFile, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin);
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && ++repoReads === revokeAt) { revokeAt = 0; await service.setMember(owner, f.repo, member.user.login, null); evidence.actualRevocations = (evidence.actualRevocations ?? 0) + 1; }
    const r = await fetch(url, init); if (u.pathname.startsWith('/api/')) { assert.equal(method, 'GET'); nativeApiRequests.push({ method, path: u.pathname, status: r.status }); } return r;
  };
  const open = (organization = true, target = file) => createApp({ env: { ...env, DISCUSSIONS_DB_PATH: target, WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: String(organization) }, fetch: fetcher });
  let app = await open(); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, method: 'GET' | 'POST', suffix = '', body?: any, status = 200) => {
    const r = method === 'GET' ? await s.page.request.get(api + route + suffix) : await s.page.request.post(api + route + suffix, { headers: s.headers, data: body }); assert.equal(r.status(), status, await r.text()); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json();
  };
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); };
  const listen = () => app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
  const stableIssue = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, labels: r.labels, assignees: r.assignees.map((u: any) => u.id), milestone: r.milestone, ref: r.ref, is_locked: r.is_locked, projects: r.projects, assets: r.assets }), stablePull = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, head: [r.head.repo.id, r.head.ref, r.head.sha], base: [r.base.repo.id, r.base.ref, r.base.sha], merged: r.merged });
  const refs = await f.send('/git/refs'), issues = await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), pull = stablePull(await f.send('/pulls/' + f.pull.number));
  let revision = 0, categoryId = '', targetId = '', generalId = '', newsId = '', topicId = '', answerId = '', childId = '', peerId = '';
  try {
    await f.send('', 'PATCH', { has_issues: false, has_pull_requests: false }); await service.setMember(owner, f.repo, member.user.login, 'read'); await listen(); let a = await login(owner), b = await login(member);
    const save = async (s: Session, suffix: string, body: any) => { const r = await call(s, 'POST', suffix, { revision, ...body }); revision = r.revision; return r; };
    await step('real OAuth read author creates schema2 content history and accepted tree with native Issue and PR units disabled', async () => {
      const r = await adapter.repo(member, f.repo.id); assert.equal(r.issuesEnabled, false); assert.equal(r.pullsEnabled, false); assert.equal(r.permissions.admin, false); assert.equal(r.permissions.write, false);
      await save(a, '/settings', { enabled: true });
      categoryId = (await save(a, '/categories', { name: 'Original questions', kind: 'question' })).categoryId;
      targetId = (await save(a, '/categories', { name: 'Target questions', kind: 'question' })).categoryId;
      generalId = (await save(a, '/categories', { name: 'General', kind: 'conversation' })).categoryId;
      newsId = (await save(a, '/categories', { name: 'News', kind: 'announcement' })).categoryId;
      topicId = (await save(b, '/topics', { categoryId, title: 'Stable topic', body: 'ORIGINAL\r\n正文\r\n' })).topicId;
      answerId = (await save(a, '/topics/' + topicId + '/replies', { body: 'ANSWER\r\n', parentId: null })).replyId;
      childId = (await save(b, '/topics/' + topicId + '/replies', { body: 'CHILD\r\n', parentId: answerId })).replyId;
      await save(b, '/topics/' + topicId + '/answer', { replyId: answerId }); await save(b, '/topics/' + topicId + '/content', { body: 'EDITED\r\n正文\r\n' });
      evidence.realReadAuthorAndTree = true;
    });
    await step('admin rename trims Unicode and retains category identity kind archive order topic content and history while read author is denied', async () => {
      const base = '/topics/' + topicId, before = await call(b, 'GET', base), history = await call(b, 'GET', base + '/history');
      await call(b, 'POST', '/categories/' + categoryId + '/name', { revision, name: 'Denied' }, 403);
      await save(a, '/categories/' + categoryId + '/name', { name: '  课程问答  ' });
      const d = await call(b, 'GET', base); assert.deepEqual(d.topic, before.topic); assert.deepEqual(d.category, { ...before.category, name: '课程问答' }); assert.deepEqual((await call(b, 'GET', base + '/history')).versions, history.versions);
      await call(a, 'POST', '/categories/' + categoryId + '/name', { revision, name: '课程问答' }, 422); await call(a, 'POST', '/categories/' + categoryId + '/name', { revision, name: 'News' }, 409);
      await save(a, '/categories/' + categoryId + '/archive', {}); await save(a, '/categories/' + categoryId + '/name', { name: '已归档问答' }); assert.equal((await call(b, 'GET', base)).category.archived, true);
      evidence.renameRetainsIdentity = true;
    });
    await step('same-kind move from archived source preserves complete reply tree accepted answer history content version and author', async () => {
      const base = '/topics/' + topicId, before = await call(b, 'GET', base), history = await call(b, 'GET', base + '/history');
      await call(b, 'POST', base + '/category', { revision, categoryId: targetId, clearAnswer: false }, 403);
      await save(a, base + '/category', { categoryId: targetId, clearAnswer: false }); const d = await call(b, 'GET', base);
      assert.deepEqual(d.topic, { ...before.topic, categoryId: targetId }); assert.deepEqual(d.replies, before.replies); assert.deepEqual(d.acceptedAnswer, before.acceptedAnswer); assert.deepEqual((await call(b, 'GET', base + '/history')).versions, history.versions);
      assert.equal((await call(b, 'GET')).categories.find((c: any) => c.id === categoryId).archived, true); evidence.sameKindPreservesAll = true;
    });
    await step('cross-kind move demands exact destructive confirmation and keeps former answer reply and all history without automatic reacceptance', async () => {
      const base = '/topics/' + topicId, before = await call(b, 'GET', base);
      const denied = await call(a, 'POST', base + '/category', { revision, categoryId: generalId, clearAnswer: false }, 409); assert.equal(denied.error.code, 'DISCUSSIONS_ANSWER_CONFIRMATION_REQUIRED'); assert.deepEqual(await call(b, 'GET', base), before);
      await save(a, base + '/category', { categoryId: generalId, clearAnswer: true }); const d = await call(b, 'GET', base); assert.equal(d.acceptedAnswer, null); assert.deepEqual(d.replies, before.replies); assert.equal(d.topic.contentVersion, before.topic.contentVersion);
      await call(a, 'POST', base + '/category', { revision, categoryId: targetId, clearAnswer: true }, 409); await save(a, base + '/category', { categoryId: targetId, clearAnswer: false }); assert.equal((await call(b, 'GET', base)).acceptedAnswer, null); await save(b, base + '/answer', { replyId: answerId }); evidence.explicitAnswerClear = true;
    });
    await step('moving a pinned hidden locked closed topic preserves moderation and announcement uses current category author permissions', async () => {
      const base = '/topics/' + topicId;
      for (const field of ['pinned', 'locked', 'closed', 'hidden']) await save(a, base + '/moderation', { field, value: true });
      const before = await call(a, 'GET', '/moderation/topics/' + topicId); await save(a, base + '/category', { categoryId: newsId, clearAnswer: true });
      const d = await call(a, 'GET', '/moderation/topics/' + topicId); assert.deepEqual(d.topic.moderation, before.topic.moderation); assert.deepEqual(d.replies, before.replies); assert.equal(d.acceptedAnswer, null); await call(b, 'GET', base, undefined, 404); assert.equal((await call(b, 'GET')).topics.total, 0);
      for (const field of ['hidden', 'locked', 'closed']) await save(a, base + '/moderation', { field, value: false });
      await call(b, 'POST', base + '/content', { revision, body: 'read author now denied' }, 403); await save(b, base + '/replies/' + childId + '/content', { body: 'Edited child\r\n' });
      await save(a, base + '/category', { categoryId: targetId, clearAnswer: false }); await save(b, base + '/content', { body: 'Author editable again\r\n' }); evidence.moderationAndKindRulesPreserved = true;
    });
    await step('archived destination same-category and stale revision reject; concurrent rename has one success and one conflict', async () => {
      const base = '/topics/' + topicId;
      await call(a, 'POST', base + '/category', { revision, categoryId, clearAnswer: false }, 409); await call(a, 'POST', base + '/category', { revision, categoryId: targetId, clearAnswer: false }, 422);
      await call(a, 'POST', '/categories/' + targetId + '/name', { revision: revision - 1, name: 'Stale' }, 409);
      const replies = await Promise.all(['Renamed A', 'Renamed B'].map(name => a.page.request.post(api + route + '/categories/' + targetId + '/name', { headers: a.headers, data: { revision, name } }))); assert.deepEqual(replies.map(r => r.status()).sort(), [200, 409]); revision++;
      assert.ok(['Renamed A', 'Renamed B'].includes((await call(b, 'GET', base)).category.name)); evidence.renameCAS = true;
    });
    await step('actual collaborator admin promotion authorizes move then real postcommit revoke returns unknown and owner independently reads exactly committed state', async () => {
      const base = '/topics/' + topicId, history = await call(b, 'GET', base + '/history'); await service.setMember(owner, f.repo, member.user.login, 'admin'); assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, true);
      repoReads = 0; revokeAt = 3; const r = await call(b, 'POST', base + '/category', { revision, categoryId: generalId, clearAnswer: false }, 503); assert.equal(revokeAt, 0); assert.equal(r.error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r), ['error']); assert.doesNotMatch(JSON.stringify(r), /categoryId|topicId|revision|Author|ORIGINAL/); revision++;
      const d = await call(a, 'GET', base); assert.equal(d.topic.categoryId, generalId); assert.equal(d.revision, revision); assert.deepEqual((await call(a, 'GET', base + '/history')).versions, history.versions); await call(b, 'GET', base, undefined, 404);
      await service.setMember(owner, f.repo, member.user.login, 'read'); repoReads = 0; revokeAt = 3; const hidden = await call(b, 'GET', base, undefined, 404); assert.equal(revokeAt, 0); assert.doesNotMatch(JSON.stringify(hidden), /Author|ORIGINAL|正文|categoryId/); await service.setMember(owner, f.repo, member.user.login, 'read'); evidence.realPostcommitUncertain = true;
    });
    await step('archive CSRF Origin read HEAD and logout keep their existing security semantics', async () => {
      const suffix = '/categories/' + targetId + '/name'; await f.send('', 'PATCH', { archived: true }); await call(a, 'POST', suffix, { revision, name: 'Denied' }, 409); await call(a, 'POST', '/topics/' + topicId + '/category', { revision, categoryId: newsId, clearAnswer: false }, 409); await f.send('', 'PATCH', { archived: false });
      for (const headers of [{ ...a.headers, 'X-CSRF-Token': 'bad' }, { ...a.headers, Origin: 'http://foreign.invalid' }]) assert.equal((await a.page.request.post(api + route + suffix, { headers, data: { revision, name: 'Denied' } })).status(), 403);
      const head = await b.page.request.head(api + route + '/topics/' + topicId); assert.equal(head.status(), 200); assert.equal(await head.text(), ''); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, 'GET', '', undefined, 401);
    });
    await step('organization-off and offline schema2 restore retain renamed categories moves history hidden state and all native Issue PR and refs', async () => {
      peerId = (await save(a, '/topics', { categoryId: targetId, title: 'Hidden peer', body: 'HIDDEN-PEER' })).topicId; await save(a, '/topics/' + peerId + '/moderation', { field: 'hidden', value: true }); await save(a, '/topics/' + peerId + '/category', { categoryId: generalId, clearAnswer: false });
      const before = await call(a, 'GET', '/topics/' + topicId), history = await call(a, 'GET', '/topics/' + topicId + '/history');
      await app.close(); const backup = path.join(work, 'organization-offline-backup.sqlite'), restored = path.join(work, 'organization-restored.sqlite'); copyFileSync(file, backup); copyFileSync(backup, restored);
      app = await open(false, restored); await listen(); a = await login(owner); b = await login(member); assert.deepEqual(await call(b, 'GET', '/topics/' + topicId), before); assert.deepEqual((await call(b, 'GET', '/topics/' + topicId + '/history')).versions, history.versions);
      for (const [suffix, body] of [['/categories/' + targetId + '/name', { name: 'Denied' }], ['/topics/' + topicId + '/category', { categoryId: newsId, clearAnswer: false }]] as const) { const r = await call(a, 'POST', suffix, { revision, ...body }, 503); assert.equal(r.error.code, 'DISCUSSIONS_ORGANIZATION_DISABLED'); }
      await call(b, 'GET', '/topics/' + peerId, undefined, 404); assert.equal((await call(a, 'GET', '/moderation/topics/' + peerId)).topic.categoryId, generalId); await app.close();
      app = await open(true, restored); await listen(); a = await login(owner); b = await login(member); assert.deepEqual(await call(b, 'GET', '/topics/' + topicId), before); assert.equal((await call(a, 'GET', '/moderation/topics/' + peerId)).topic.moderation.hidden, true);
      await f.send('', 'PATCH', { has_issues: true, has_pull_requests: true }); assert.deepEqual(await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), issues); assert.deepEqual(stablePull(await f.send('/pulls/' + f.pull.number)), pull); assert.deepEqual(await f.send('/git/refs'), refs); assert.ok(nativeApiRequests.every(r => r.method === 'GET')); assert.deepEqual(errors, []);
      const db = new DatabaseSync(restored, { readOnly: true }); try { assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []); assert.equal(db.prepare('SELECT version FROM discussion_origin').get()!.version, 2); evidence.sqlCounts = Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers', 'history'].map(t => [t, db.prepare('SELECT count(*) n FROM discussion_' + t).get()!.n])); } finally { db.close(); } evidence.offlineRestore = true; evidence.allNativeFixturesPreserved = true;
    }); completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(auditFile, { readOnly: true }); try { const rows = db.prepare("SELECT event,repo,actor,detail FROM security_audit WHERE event LIKE 'discussions.%' ORDER BY id").all(); assert.ok(rows.length); for (const r of rows) { assert.equal(r.repo, f.repo.id); assert.doesNotMatch(String(r.detail), /ORIGINAL|EDITED|Author|HIDDEN-PEER|课程|正文|accessToken|oauthScopes|"body"|"title"|"name"/); } evidence.idOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'discussions-organization-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, fixtureNativeRevocation: true, seededBusinessRows: false, realDatabaseMigrated: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Discussions organization real OAuth: ${checks.length} groups`;
}
