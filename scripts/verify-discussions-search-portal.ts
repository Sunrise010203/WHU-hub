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

export async function verifyDiscussionsSearchPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueBatchFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/discussions';
  const checks: string[] = [], errors: string[] = [], nativeApiRequests: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', repoReads = 0, revokeAt = 0, lateAt = 0, onLate: undefined | (() => Promise<void>);
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Discussions search acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const file = path.join(work, 'discussions-search.sqlite'), auditFile = path.join(work, 'discussions-search-security.sqlite');
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: 'true', DISCUSSIONS_DB_PATH: file, AGENT_ENABLED: 'false', SECURITY_DB_PATH: auditFile, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin);
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && ++repoReads === revokeAt) { revokeAt = 0; await service.setMember(owner, f.repo, member.user.login, null); evidence.actualRevocations = (evidence.actualRevocations ?? 0) + 1; }
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && repoReads === lateAt) { lateAt = 0; await onLate!(); }
    const r = await fetch(url, init); if (u.pathname.startsWith('/api/')) { assert.equal(method, 'GET'); nativeApiRequests.push({ method, path: u.pathname, status: r.status }); } return r;
  };
  const open = (search = true, target = file) => createApp({ env: { ...env, DISCUSSIONS_DB_PATH: target, WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: String(search) }, fetch: fetcher });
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
  let revision = 0, categoryId = '', generalId = '', newsId = '', topicId = '', answerId = '', childId = '', peerId = '', hiddenId = '';
  try {
    await f.send('', 'PATCH', { has_issues: false, has_pull_requests: false }); await service.setMember(owner, f.repo, member.user.login, 'read'); await listen(); let a = await login(owner), b = await login(member);
    const save = async (s: Session, suffix: string, body: any) => { const r = await call(s, 'POST', suffix, { revision, ...body }); revision = r.revision; return r; };
    const search = async (s: Session, query: Record<string, string> = {}, moderation = false) => call(s, 'GET', (moderation ? '/moderation/search?' : '/search?') + new URLSearchParams(query));
    await step('real read author creates independent current content history and two-level replies while native Issue and PR units are disabled', async () => {
      const r = await adapter.repo(member, f.repo.id); assert.equal(r.permissions.admin, false); assert.equal(r.permissions.write, false); assert.equal(r.issuesEnabled, false); assert.equal(r.pullsEnabled, false);
      await save(a, '/settings', { enabled: true }); categoryId = (await save(a, '/categories', { name: 'Questions', kind: 'question' })).categoryId; generalId = (await save(a, '/categories', { name: 'General', kind: 'conversation' })).categoryId; newsId = (await save(a, '/categories', { name: 'News', kind: 'announcement' })).categoryId;
      topicId = (await save(b, '/topics', { categoryId, title: 'ÉCOLE 中文 😀', body: 'HISTORY-ONLY-SECRET\r\n' })).topicId; await save(b, '/topics/' + topicId + '/content', { body: 'Current 100% _literal_ \\ 正文\r\n' });
      answerId = (await save(a, '/topics/' + topicId + '/replies', { parentId: null, body: 'ROOT-needle' })).replyId; childId = (await save(b, '/topics/' + topicId + '/replies', { parentId: answerId, body: 'CHILD-needle' })).replyId; await save(b, '/topics/' + topicId + '/answer', { replyId: answerId });
      peerId = (await save(a, '/topics', { categoryId, title: 'Unanswered peer', body: 'Public peer' })).topicId; await save(a, '/topics/' + peerId + '/replies', { parentId: null, body: 'Visible peer reply' }); await save(a, '/topics', { categoryId: generalId, title: 'Conversation', body: 'Public' }); await save(a, '/topics', { categoryId: newsId, title: 'Announcement', body: 'Public' }); evidence.realReadAuthorAndTree = true;
    });
    await step('literal Unicode title current body root and child matches return one summary and never search author-only prior history', async () => {
      const before = revision; for (const q of ['école', '中文 😀', '100%', '_literal_', '\\ 正文', 'root-NEEDLE', 'child-NEEDLE', 'needle']) { const r = await search(b, { q }); assert.equal(r.topics.total, 1); assert.equal(r.topics.items[0].id, topicId); assert.equal(r.topics.items[0].replyCount, 2); assert.equal(r.topics.items[0].body, undefined); }
      for (const s of [a, b]) for (const moderation of [false, ...(s === a ? [true] : [])]) assert.equal((await search(s, { q: 'HISTORY-ONLY-SECRET' }, moderation)).topics.total, 0);
      assert.equal((await call(b, 'GET', '/topics/' + topicId + '/history')).versions.items[0].body, 'HISTORY-ONLY-SECRET\r\n'); assert.equal((await search(b)).revision, before); evidence.literalAndHistoryIsolation = true;
    });
    await step('combined category kind author answer archived and governance filters use current state and correct semantics', async () => {
      const base = '/topics/' + topicId; for (const field of ['pinned', 'locked', 'closed']) await save(a, base + '/moderation', { field, value: true });
      const r = await search(b, { categoryId, kind: 'question', author: String(member.user.id), answered: 'yes', pinned: 'true', locked: 'true', closed: 'true', archived: 'false' }); assert.deepEqual(r.topics.items.map((t: any) => t.id), [topicId]);
      assert.deepEqual((await search(b, { answered: 'no' })).topics.items.map((t: any) => t.id), [peerId]); assert.equal((await search(b, { kind: 'conversation', answered: 'no' })).topics.total, 0); assert.equal((await search(b, { kind: 'announcement' })).topics.total, 1);
      await save(a, '/categories/' + categoryId + '/archive', {}); assert.equal((await search(b, { archived: 'true' })).topics.total, 2); await save(a, '/categories/' + categoryId + '/restore', {});
      for (const field of ['locked', 'closed']) await save(a, base + '/moderation', { field, value: false }); evidence.allMetadataFilters = true;
    });
    await step('normal even-admin search excludes hidden accepted root and child tree in text total count answered and sorting; explicit admin sees current hidden content', async () => {
      const base = '/topics/' + topicId; await save(a, base + '/replies/' + answerId + '/moderation', { hidden: true });
      for (const s of [a, b]) for (const q of ['ROOT-needle', 'CHILD-needle']) assert.equal((await search(s, { q })).topics.total, 0);
      for (const q of ['ROOT-needle', 'CHILD-needle']) assert.equal((await search(a, { q }, true)).topics.total, 1); await call(b, 'GET', '/moderation/search?q=CHILD-needle', undefined, 403);
      const normal = await search(b, { q: 'Current' }); assert.equal(normal.topics.items[0].replyCount, 0); assert.equal(normal.topics.items[0].answerId, null); assert.equal((await search(b, { answered: 'yes' })).topics.total, 0); assert.equal((await search(b, { sort: 'most-replies' })).topics.items[0].id, peerId);
      await save(a, base + '/moderation', { field: 'hidden', value: true }); assert.equal((await search(a, { q: 'Current' })).topics.total, 0); assert.equal((await search(a, { q: 'Current' }, true)).topics.total, 1);
      await save(a, base + '/moderation', { field: 'hidden', value: false }); await save(a, base + '/replies/' + answerId + '/moderation', { hidden: false }); assert.equal((await search(b, { q: 'CHILD-needle' })).topics.total, 1); evidence.hiddenSearchIsolation = true;
    });
    await step('current body edits and category moves immediately change search with no history or stale-index fallback', async () => {
      const base = '/topics/' + topicId; await save(b, base + '/content', { body: 'Latest visible body\r\n' }); assert.equal((await search(b, { q: '100%' })).topics.total, 0); assert.equal((await search(b, { q: 'Latest visible' })).topics.total, 1);
      await save(a, base + '/category', { categoryId: generalId, clearAnswer: false }); assert.equal((await search(b, { categoryId, q: 'Latest visible' })).topics.total, 0); assert.equal((await search(b, { categoryId: generalId, kind: 'conversation', q: 'Latest visible' })).topics.total, 1);
      await save(a, base + '/category', { categoryId, clearAnswer: false }); await save(a, '/categories/' + categoryId + '/name', { name: 'Renamed questions' }); assert.equal((await search(b, { categoryId, q: 'Latest visible' })).topics.total, 1); evidence.currentTruthNoStaleIndex = true;
    });
    await step('real complete text matching supports stable newest oldest and most-replies plus true twenty-row pagination', async () => {
      const ids: string[] = []; for (let i = 0; i < 21; i++) ids.push((await save(a, '/topics', { categoryId, title: 'Page-' + i, body: 'Pagination body' })).topicId);
      const newest = await search(b, { q: 'Page-', sort: 'newest' }), oldest = await search(b, { q: 'Page-', sort: 'oldest' }); assert.equal(newest.topics.total, 21); assert.equal(newest.topics.items.length, 20); assert.equal(newest.topics.items[0].id, ids[20]); assert.equal(oldest.topics.items[0].id, ids[0]);
      assert.deepEqual((await search(b, { q: 'Page-', sort: 'oldest', page: '2' })).topics.items.map((t: any) => t.id), [ids[20]]); assert.deepEqual((await search(b, { q: 'Page-', page: '10000' })).topics.items, []); assert.equal((await search(b, { sort: 'most-replies' })).topics.items[0].id, topicId); evidence.actualPagination = true;
    });
    await step('real final revocations on normal and promoted-admin hidden search leak no loaded summaries; real concurrent HTTP hide makes final revision reject', async () => {
      repoReads = 0; revokeAt = 3; const r = await call(b, 'GET', '/search?q=Latest', undefined, 404); assert.equal(revokeAt, 0); assert.doesNotMatch(JSON.stringify(r), /Latest|total|topics|revision/); assert.equal((await search(a, { q: 'Latest' })).topics.total, 1); await service.setMember(owner, f.repo, member.user.login, 'read');
      hiddenId = (await save(a, '/topics', { categoryId, title: 'Hidden-only title', body: 'HIDDEN-ONLY-BODY' })).topicId; await save(a, '/topics/' + hiddenId + '/moderation', { field: 'hidden', value: true }); await service.setMember(owner, f.repo, member.user.login, 'admin'); assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, true);
      repoReads = 0; revokeAt = 3; const hidden = await call(b, 'GET', '/moderation/search?q=HIDDEN-ONLY', undefined, 404); assert.equal(revokeAt, 0); assert.doesNotMatch(JSON.stringify(hidden), /HIDDEN|total|topics|revision/); assert.equal((await search(a, { q: 'HIDDEN-ONLY' }, true)).topics.total, 1); await service.setMember(owner, f.repo, member.user.login, 'read');
      repoReads = 0; lateAt = 3; onLate = async () => { await save(a, '/topics/' + topicId + '/moderation', { field: 'hidden', value: true }); evidence.actualConcurrentHide = true; };
      const changed = await call(b, 'GET', '/search?q=Latest', undefined, 409); assert.equal(lateAt, 0); assert.equal(changed.error.code, 'DISCUSSIONS_CHANGED'); assert.doesNotMatch(JSON.stringify(changed), /Latest|total|topics|revision/); assert.equal((await search(a, { q: 'Latest' })).topics.total, 0); assert.equal((await search(a, { q: 'Latest' }, true)).topics.total, 1); await save(a, '/topics/' + topicId + '/moderation', { field: 'hidden', value: false });
    });
    await step('archived repo private HEAD logout flag-off and offline schema2 restore retain search semantics and all original native objects', async () => {
      await f.send('', 'PATCH', { archived: true }); assert.equal((await search(b, { q: 'Latest' })).topics.total, 1); await f.send('', 'PATCH', { archived: false });
      const head = await b.page.request.head(api + route + '/search?q=Latest'); assert.equal(head.status(), 200); assert.equal(await head.text(), ''); assert.equal(head.headers()['cache-control'], 'no-store, private'); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, 'GET', '/search?q=Latest', undefined, 401);
      const before = await search(a, { q: 'Latest' }); await app.close(); const backup = path.join(work, 'search-offline-backup.sqlite'), restored = path.join(work, 'search-restored.sqlite'); copyFileSync(file, backup); copyFileSync(backup, restored);
      app = await open(false, restored); await listen(); a = await login(owner); b = await login(member); for (const suffix of ['/search?q=Latest', '/moderation/search?q=HIDDEN-ONLY']) { const r = await call(a, 'GET', suffix, undefined, 503); assert.equal(r.error.code, 'DISCUSSIONS_SEARCH_DISABLED'); } assert.equal((await call(b, 'GET', '/topics/' + topicId)).topic.body, 'Latest visible body\r\n'); await app.close();
      app = await open(true, restored); await listen(); a = await login(owner); b = await login(member); assert.deepEqual(await search(b, { q: 'Latest' }), before); assert.equal((await search(b, { q: 'HIDDEN-ONLY' })).topics.total, 0); assert.equal((await search(a, { q: 'HIDDEN-ONLY' }, true)).topics.total, 1); assert.equal((await search(a, { q: 'HISTORY-ONLY-SECRET' }, true)).topics.total, 0);
      await f.send('', 'PATCH', { has_issues: true, has_pull_requests: true }); assert.deepEqual(await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), issues); assert.deepEqual(stablePull(await f.send('/pulls/' + f.pull.number)), pull); assert.deepEqual(await f.send('/git/refs'), refs); assert.ok(nativeApiRequests.every(r => r.method === 'GET')); assert.deepEqual(errors, []);
      const db = new DatabaseSync(restored, { readOnly: true }); try { assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []); assert.equal(db.prepare('SELECT version FROM discussion_origin').get()!.version, 2); evidence.sqlCounts = Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers', 'history'].map(t => [t, db.prepare('SELECT count(*) n FROM discussion_' + t).get()!.n])); } finally { db.close(); } evidence.offlineRestore = true; evidence.allNativeFixturesPreserved = true;
    }); completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(auditFile, { readOnly: true }); try { const rows = db.prepare("SELECT event,repo,actor,detail FROM security_audit WHERE event LIKE 'discussions.%' ORDER BY id").all(); assert.ok(rows.length); assert.ok(!rows.some(r => String(r.event).includes('search'))); for (const r of rows) { assert.equal(r.repo, f.repo.id); assert.doesNotMatch(String(r.detail), /HISTORY|Current|Latest|HIDDEN-ONLY|正文|accessToken|oauthScopes|"body"|"title"|"q"/); } evidence.idOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'discussions-search-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, fixtureNativeRevocation: true, seededBusinessRows: false, realDatabaseMigrated: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Discussions search real OAuth: ${checks.length} groups`;
}
