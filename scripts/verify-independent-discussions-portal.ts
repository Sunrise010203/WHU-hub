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

export async function verifyIndependentDiscussionsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueBatchFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/discussions';
  const checks: string[] = [], errors: string[] = [], nativeApiRequests: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', repoReads = 0, revokeAt = 0;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Independent Discussions acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const file = path.join(work, 'independent-discussions.sqlite'), auditFile = path.join(work, 'discussions-security.sqlite');
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', DISCUSSIONS_DB_PATH: file, AGENT_ENABLED: 'false', SECURITY_DB_PATH: auditFile, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin);
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && ++repoReads === revokeAt) { revokeAt = 0; await service.setMember(owner, f.repo, member.user.login, null); evidence.actualRevocations = (evidence.actualRevocations ?? 0) + 1; }
    const r = await fetch(url, init); if (u.pathname.startsWith('/api/')) { assert.equal(method, 'GET', 'product must never create native Issues or other native business writes'); nativeApiRequests.push({ method, path: u.pathname, status: r.status }); }
    return r;
  };
  let app = await createApp({ env, fetch: fetcher }); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, method: 'GET' | 'POST', suffix = '', body?: any, status = 200) => {
    const r = method === 'GET' ? await s.page.request.get(api + route + suffix) : await s.page.request.post(api + route + suffix, { headers: s.headers, data: body });
    assert.equal(r.status(), status, await r.text()); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json();
  };
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); };
  const refs = await f.send('/git/refs'), stableIssue = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, labels: r.labels, assignees: r.assignees.map((u: any) => u.id), milestone: r.milestone, ref: r.ref, is_locked: r.is_locked, projects: r.projects, assets: r.assets }), stablePull = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, head: [r.head.repo.id, r.head.ref, r.head.sha], base: [r.base.repo.id, r.base.ref, r.base.sha], merged: r.merged });
  const issue = stableIssue(await f.send('/issues/' + f.issues[0].number)), pull = stablePull(await f.send('/pulls/' + f.pull.number));
  let revision = 0, categoryId = '', topicId = '', answerId = '';
  try {
    await f.send('', 'PATCH', { has_issues: false, has_pull_requests: false }); await service.setMember(owner, f.repo, member.user.login, 'read');
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); let a = await login(owner), b = await login(member);
    await step('four-scope real read member cannot enable space; real admin enables independent categories with native Issue and PR units off', async () => {
      const current = await adapter.repo(member, f.repo.id); assert.equal(current.permissions.write, false); assert.equal(current.permissions.admin, false); assert.equal(current.issuesEnabled, false); assert.equal(current.pullsEnabled, false); evidence.unitsOff = true;
      const initial = await call(b, 'GET'); assert.equal(initial.enabled, false); assert.equal(initial.topics.total, 0); await call(b, 'POST', '/settings', { revision: 0, enabled: true }, 403);
      revision = (await call(a, 'POST', '/settings', { revision: 0, enabled: true })).revision;
      const c = await call(a, 'POST', '/categories', { revision, name: '独立问题 Q&A', kind: 'question' }); revision = c.revision; categoryId = c.categoryId;
      await call(b, 'POST', '/categories', { revision, name: 'denied', kind: 'conversation' }, 403);
    });
    await step('read member posts exact Unicode CRLF question and two-level replies; question author accepts and clears actual answer', async () => {
      const q = await call(b, 'POST', '/topics', { revision, categoryId, title: '独立问题', body: '## Question\r\n独立正文\r\n' }); topicId = q.topicId; revision = q.revision;
      const r = await call(a, 'POST', '/topics/' + topicId + '/replies', { revision, body: '顶层答案', parentId: null }); answerId = r.replyId; revision = r.revision;
      const child = await call(b, 'POST', '/topics/' + topicId + '/replies', { revision, body: '跟进回复', parentId: answerId }); revision = child.revision;
      await call(b, 'POST', '/topics/' + topicId + '/replies', { revision, body: 'too deep', parentId: child.replyId }, 400);
      await call(b, 'POST', '/topics/' + topicId + '/answer', { revision, replyId: child.replyId }, 400);
      revision = (await call(b, 'POST', '/topics/' + topicId + '/answer', { revision, replyId: answerId })).revision;
      const d = await call(a, 'GET', '/topics/' + topicId); assert.equal(d.topic.body, '## Question\r\n独立正文\r\n'); assert.equal(d.acceptedAnswer.body, '顶层答案'); assert.equal(d.replies.items[1].parentId, answerId);
      revision = (await call(b, 'POST', '/topics/' + topicId + '/answer', { revision, replyId: null })).revision; assert.equal((await call(b, 'GET', '/topics/' + topicId)).acceptedAnswer, null);
      revision = (await call(b, 'POST', '/topics/' + topicId + '/answer', { revision, replyId: answerId })).revision;
      const list = await call(b, 'GET'); assert.equal(list.topics.total, 1); assert.equal(list.topics.items[0].body, undefined); assert.equal(list.topics.items[0].answerId, answerId); evidence.questionAnswerCycle = true;
    });
    await step('announcement author requires current write and acceptance requires own question or admin; category archive is reversible', async () => {
      let c = await call(a, 'POST', '/categories', { revision, name: 'Announcements', kind: 'announcement' }); revision = c.revision;
      await call(b, 'POST', '/topics', { revision, categoryId: c.categoryId, title: 'denied', body: 'denied' }, 403);
      await service.setMember(owner, f.repo, member.user.login, 'write'); let p = await call(b, 'POST', '/topics', { revision, categoryId: c.categoryId, title: 'Explicit announcement', body: 'body' }); revision = p.revision; await service.setMember(owner, f.repo, member.user.login, 'read');
      p = await call(a, 'POST', '/topics', { revision, categoryId, title: 'Owner question', body: 'owner' }); revision = p.revision;
      const r = await call(a, 'POST', '/topics/' + p.topicId + '/replies', { revision, body: 'owner answer', parentId: null }); revision = r.revision;
      await call(b, 'POST', '/topics/' + p.topicId + '/answer', { revision, replyId: r.replyId }, 403);
      await call(a, 'POST', '/topics/' + topicId + '/answer', { revision, replyId: r.replyId }, 404);
      revision = (await call(a, 'POST', '/categories/' + categoryId + '/archive', { revision })).revision;
      await call(b, 'POST', '/topics/' + topicId + '/replies', { revision, body: 'denied', parentId: null }, 409); assert.equal((await call(b, 'GET', '/topics/' + topicId)).acceptedAnswer.id, answerId);
      revision = (await call(a, 'POST', '/categories/' + categoryId + '/restore', { revision })).revision;
    });
    await step('same revision concurrent portal creates have exactly one winner and no duplicate or lost update', async () => {
      const body = { revision, body: 'concurrent-once', parentId: null }, responses = await Promise.all([b.page.request.post(api + route + '/topics/' + topicId + '/replies', { headers: b.headers, data: body }), b.page.request.post(api + route + '/topics/' + topicId + '/replies', { headers: b.headers, data: body })]);
      assert.deepEqual(responses.map(r => r.status()).sort(), [200, 409]); revision++; const d = await call(a, 'GET', '/topics/' + topicId); assert.equal(d.revision, revision); assert.equal(d.replies.items.filter((r: any) => r.body === 'concurrent-once').length, 1); evidence.httpCAS = true;
    });
    await step('real postcommit membership revoke returns unknown; owner independently reads one committed reply and preserved answer', async () => {
      repoReads = 0; revokeAt = 3;
      const r = await call(b, 'POST', '/topics/' + topicId + '/replies', { revision, body: 'COMMITTED-BEFORE-REAL-REVOCATION', parentId: null }, 503); assert.equal(revokeAt, 0); assert.equal(r.error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r), ['error']); assert.doesNotMatch(JSON.stringify(r), /COMMITTED|topicId|replyId|revision/); revision++;
      await call(b, 'GET', '/topics/' + topicId, undefined, 404); const d = await call(a, 'GET', '/topics/' + topicId); assert.equal(d.revision, revision); assert.equal(d.replies.items.filter((r: any) => r.body === 'COMMITTED-BEFORE-REAL-REVOCATION').length, 1); assert.equal(d.acceptedAnswer.id, answerId);
      await service.setMember(owner, f.repo, member.user.login, 'read'); evidence.realPostcommitUncertain = true;
    });
    await step('final real read revocation leaks no private body and repository archive denies local writes', async () => {
      repoReads = 0; revokeAt = 3; const r = await call(b, 'GET', '/topics/' + topicId, undefined, 404); assert.equal(revokeAt, 0); assert.doesNotMatch(JSON.stringify(r), /独立正文|顶层答案|COMMITTED|replies/); await service.setMember(owner, f.repo, member.user.login, 'read');
      await f.send('', 'PATCH', { archived: true }); await call(a, 'POST', '/settings', { revision, enabled: false }, 409); assert.equal((await call(b, 'GET', '/topics/' + topicId)).revision, revision); await f.send('', 'PATCH', { archived: false });
    });
    await step('disable hides data without erasing it; CSRF Origin HEAD and logout boundaries stay active', async () => {
      revision = (await call(a, 'POST', '/settings', { revision, enabled: false })).revision; const off = await call(b, 'GET'); assert.equal(off.topics.total, 0); assert.deepEqual(off.categories, []); await call(b, 'GET', '/topics/' + topicId, undefined, 409);
      revision = (await call(a, 'POST', '/settings', { revision, enabled: true })).revision;
      for (const headers of [{ ...b.headers, 'X-CSRF-Token': 'bad' }, { ...b.headers, Origin: 'http://foreign.invalid' }]) assert.equal((await b.page.request.post(api + route + '/topics/' + topicId + '/replies', { headers, data: { revision, body: 'DENIED', parentId: null } })).status(), 403);
      const head = await b.page.request.head(api + route + '/topics/' + topicId); assert.equal(head.status(), 200); assert.equal(await head.text(), '');
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, 'GET', '', undefined, 401);
    });
    await step('restart flag-off and offline backup restore preserve actual SQL relationships while native Issues PR and refs stay unchanged', async () => {
      await app.close(); const backup = path.join(work, 'discussions-offline-backup.sqlite'), restored = path.join(work, 'discussions-restored.sqlite'); copyFileSync(file, backup); copyFileSync(backup, restored);
      app = await createApp({ env: { ...env, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'false', DISCUSSIONS_DB_PATH: restored }, fetch: fetcher }); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); b = await login(member); await call(b, 'GET', '', undefined, 503); await app.close();
      app = await createApp({ env: { ...env, DISCUSSIONS_DB_PATH: restored }, fetch: fetcher }); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); b = await login(member);
      const d = await call(b, 'GET', '/topics/' + topicId); assert.equal(d.revision, revision); assert.equal(d.acceptedAnswer.id, answerId); assert.equal(d.replies.total, 4); assert.equal(d.topic.body, '## Question\r\n独立正文\r\n');
      await f.send('', 'PATCH', { has_issues: true, has_pull_requests: true }); assert.deepEqual(stableIssue(await f.send('/issues/' + f.issues[0].number)), issue); assert.deepEqual(stablePull(await f.send('/pulls/' + f.pull.number)), pull); assert.deepEqual(await f.send('/git/refs'), refs);
      evidence.offlineRestore = true; evidence.nativeDataPreserved = true; assert.ok(nativeApiRequests.every(r => r.method === 'GET')); assert.deepEqual(errors, []);
      const db = new DatabaseSync(restored, { readOnly: true }); try { assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []); evidence.sqlCounts = Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers'].map(t => [t, db.prepare('SELECT count(*) n FROM discussion_' + t).get()!.n])); const rows = db.prepare('SELECT * FROM discussion_topics').all(); assert.doesNotMatch(JSON.stringify(rows), /accessToken|oauthScopes|email/); } finally { db.close(); }
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(auditFile, { readOnly: true }); try { const rows = db.prepare("SELECT event,repo,actor,detail FROM security_audit WHERE event LIKE 'discussions.%' ORDER BY id").all(); assert.ok(rows.length); for (const r of rows) { assert.equal(r.repo, f.repo.id); assert.doesNotMatch(String(r.detail), /正文|PRIVATE|COMMITTED|Answer|Question|accessToken|oauthScopes|"body"|"title"/); } evidence.idOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'independent-discussions-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, fixtureNativeRevocation: true, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Independent Discussions real OAuth: ${checks.length} groups`;
}
