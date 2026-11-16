import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { IndependentDiscussions } from '../server/independent-discussions';
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueBatchFixture } from './verify-issue-batch-gate';

export async function verifyDiscussionsTagsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueBatchFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/discussions';
  const checks: string[] = [], errors: string[] = [], nativeApiRequests: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', repoReads = 0, revokeAt = 0, mutateAt = 0; let mutation: undefined | (() => Promise<void>);
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Discussions tags acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const file = path.join(work, 'discussions-tags.sqlite'), auditFile = path.join(work, 'discussions-tags-security.sqlite');
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', DISCUSSIONS_DB_PATH: file, AGENT_ENABLED: 'false', SECURITY_DB_PATH: auditFile, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin);
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && ++repoReads === revokeAt) { revokeAt = 0; await service.setMember(owner, f.repo, member.user.login, null); evidence.actualRevocations = (evidence.actualRevocations ?? 0) + 1; }
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && repoReads === mutateAt && mutation) { const run = mutation; mutation = undefined; mutateAt = 0; await run(); evidence.actualConcurrentRename = true; }
    const r = await fetch(url, init); if (u.pathname.startsWith('/api/')) { assert.equal(method, 'GET'); nativeApiRequests.push({ method, path: u.pathname, status: r.status }); } return r;
  };
  const open = (tags = true, target = file, upgrade = false) => createApp({ env: { ...env, DISCUSSIONS_DB_PATH: target, WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED: String(tags), DISCUSSIONS_SCHEMA_UPGRADE_ENABLED: String(upgrade), WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' }, fetch: fetcher });
  let app = await open(false); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const stopPortal = async () => {
    for (const context of browser.contexts()) await context.close();
    assert.equal(browser.contexts().length, 0); await app.close(); evidence.quiescedPortalStops = (evidence.quiescedPortalStops ?? 0) + 1;
  };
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
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); console.log('PASS Discussions tags OAuth: ' + label); };
  const listen = () => app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
  const stableIssue = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, labels: r.labels, assignees: r.assignees.map((u: any) => u.id), milestone: r.milestone, ref: r.ref, is_locked: r.is_locked, projects: r.projects, assets: r.assets }), stablePull = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, head: [r.head.repo.id, r.head.ref, r.head.sha], base: [r.base.repo.id, r.base.ref, r.base.sha], merged: r.merged });
  const refs = await f.send('/git/refs'), issues = await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), pull = stablePull(await f.send('/pulls/' + f.pull.number));
  let revision = 0, categoryId = '', topicId = '', answerId = '', childId = '', tagA = '', tagB = '', tagC = '', peerId = '';
  const rows = (target: string) => { const db = new DatabaseSync(target, { readOnly: true }); try { return Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers', 'history'].map(t => [t, db.prepare('SELECT * FROM discussion_' + t + ' ORDER BY rowid').all()])); } finally { db.close(); } };
  try {
    await f.send('', 'PATCH', { has_issues: false, has_pull_requests: false }); await service.setMember(owner, f.repo, member.user.login, 'read'); await listen(); let a = await login(owner), b = await login(member);
    const save = async (s: Session, suffix: string, body: any) => { const r = await call(s, 'POST', suffix, { revision, ...body }); revision = r.revision; return r; };
    const base = () => '/topics/' + topicId;
    await step('real four-scope OAuth read author builds actual schema2 topic history accepted root and child before any tag migration', async () => {
      const r = await adapter.repo(member, f.repo.id); assert.equal(r.issuesEnabled, false); assert.equal(r.pullsEnabled, false); assert.equal(r.permissions.write, false);
      await save(a, '/settings', { enabled: true }); categoryId = (await save(a, '/categories', { name: 'Questions', kind: 'question' })).categoryId;
      topicId = (await save(b, '/topics', { categoryId, title: 'Stable title', body: 'ORIGINAL\r\n正文\r\n' })).topicId;
      answerId = (await save(a, base() + '/replies', { body: 'ANSWER\r\n', parentId: null })).replyId; childId = (await save(b, base() + '/replies', { body: 'CHILD\r\n', parentId: answerId })).replyId;
      await save(b, base() + '/answer', { replyId: answerId }); await save(b, base() + '/content', { body: 'EDITED\r\n正文\r\n' }); await save(a, base() + '/moderation', { field: 'pinned', value: true });
      assert.equal(Object.hasOwn((await call(b, 'GET', base())).topic, 'tags'), false); evidence.preUpgradeRealSchema2Content = true;
    });
    await step('all portals stop consistent offline v2 backup explicit v3 upgrade retains every old SQL row exact and stale binary rollback is not claimed', async () => {
      const before = await call(b, 'GET', base()), history = await call(b, 'GET', base() + '/history'); await stopPortal(); const prior = rows(file);
      const db = new DatabaseSync(file, { readOnly: true }); try { assert.equal(db.prepare('SELECT version FROM discussion_origin').get()!.version, 2); } finally { db.close(); }
      const backup = path.join(work, 'before-tags-v2-offline.sqlite'); copyFileSync(file, backup); assert.deepEqual(rows(backup), prior);
      assert.throws(() => new IndependentDiscussions(file, adapter.config.giteaUrl, true, false, true), /offline backup/); assert.deepEqual(rows(file), prior);
      app = await open(true, file, true); await listen(); a = await login(owner); b = await login(member); assert.deepEqual(rows(file), prior);
      const after = await call(b, 'GET', base()); assert.deepEqual(after, { ...before, topic: { ...before.topic, tags: [] } }); assert.deepEqual(await call(b, 'GET', base() + '/history'), history);
      const digest = createHash('sha256').update(JSON.stringify(prior)).digest('hex'); evidence.v2OldRowsSha256 = { before: digest, after: createHash('sha256').update(JSON.stringify(rows(file))).digest('hex') }; assert.equal(evidence.v2OldRowsSha256.after, digest); evidence.offlineExplicitMigration = true;
    });
    await step('admin tag lifecycle Unicode rename color archive restore and read-author whole-set classification preserve content history tree and accepted answer', async () => {
      tagA = (await save(a, '/tags', { name: '  课程标签  ', color: 'abcdef' })).tagId; tagB = (await save(a, '/tags', { name: 'Second', color: '112233' })).tagId; tagC = (await save(a, '/tags', { name: 'Spare', color: '445566' })).tagId;
      await call(b, 'POST', '/tags', { revision, name: 'Denied', color: '111111' }, 403); const before = await call(b, 'GET', base()), h = await call(b, 'GET', base() + '/history');
      await save(b, base() + '/tags', { tagIds: [tagA, tagB] }); const d = await call(b, 'GET', base()); assert.deepEqual({ ...d.topic, tags: [] }, before.topic); assert.deepEqual(d.replies, before.replies); assert.deepEqual(d.acceptedAnswer, before.acceptedAnswer); assert.deepEqual((await call(b, 'GET', base() + '/history')).versions, h.versions);
      await save(a, '/tags/' + tagA + '/content', { name: '更新课程标签', color: '123456' }); await save(a, '/tags/' + tagA + '/state', { archived: true }); assert.equal((await call(b, 'GET', base())).topic.tags.find((t: any) => t.id === tagA).archived, true);
      await call(a, 'POST', '/tags', { revision, name: '更新课程标签', color: '000000' }, 409); await save(b, base() + '/tags', { tagIds: [tagA, tagB, tagC] }); await save(b, base() + '/tags', { tagIds: [tagB, tagC] }); await call(b, 'POST', base() + '/tags', { revision, tagIds: [tagA] }, 409);
      await save(a, '/tags/' + tagA + '/state', { archived: false }); await save(b, base() + '/tags', { tagIds: [tagA, tagB] }); await call(b, 'POST', base() + '/tags', { revision, tagIds: [tagB, tagA] }, 422);
      await save(b, base() + '/history/restore', { version: 1 }); assert.equal((await call(b, 'GET', base())).topic.tags.length, 2); await save(b, base() + '/history/restore', { version: 2 }); evidence.lifecycleAndHistoryPreserved = true;
    });
    await step('actual 21-topic tag pagination exact AND combined filters and explicit hidden search share current labels and true totals', async () => {
      for (let i = 0; i < 20; i++) { const p = (await save(a, '/topics', { categoryId, title: 'Page ' + i, body: 'PAGE-BODY' })).topicId; if (i === 0) peerId = p; await save(a, '/topics/' + p + '/tags', { tagIds: [tagA] }); }
      const first = await call(b, 'GET', '/search?tags=' + tagA), second = await call(b, 'GET', '/search?tags=' + tagA + '&page=2'); assert.equal(first.topics.total, 21); assert.equal(first.topics.items.length, 20); assert.equal(second.topics.total, 21); assert.equal(second.topics.items.length, 1); assert.equal((await call(b, 'GET', '/search?tags=' + tagA + '&page=3')).topics.items.length, 0); assert.equal(new Set([...first.topics.items, ...second.topics.items].map((t: any) => t.id)).size, 21);
      const query = '/search?tags=' + tagA + ',' + tagB + '&q=EDITED&kind=question&answered=yes&sort=most-replies'; assert.equal((await call(b, 'GET', query)).topics.total, 1); assert.equal((await call(b, 'GET', '/search?tags=00000000-0000-4000-8000-000000000001')).topics.total, 0);
      await save(a, base() + '/moderation', { field: 'hidden', value: true }); assert.equal((await call(a, 'GET', query)).topics.total, 0); assert.equal((await call(a, 'GET', query.replace('/search', '/moderation/search'))).topics.total, 1); await call(b, 'GET', query.replace('/search', '/moderation/search'), undefined, 403); assert.equal((await call(b, 'GET')).tags.length, 3); await save(a, base() + '/moderation', { field: 'hidden', value: false }); evidence.realPaginationAndHiddenIsolation = true;
    });
    await step('current lock close hidden category or repository archive and actual announcement downgrade prevent classification without author impersonation', async () => {
      for (const field of ['locked', 'closed', 'hidden']) { await save(a, base() + '/moderation', { field, value: true }); for (const session of [a, b]) await call(session, 'POST', base() + '/tags', { revision, tagIds: [] }, field === 'hidden' ? 404 : 409); await save(a, base() + '/moderation', { field, value: false }); }
      await save(a, '/categories/' + categoryId + '/archive', {}); await call(a, 'POST', base() + '/tags', { revision, tagIds: [] }, 409); await save(a, '/categories/' + categoryId + '/restore', {}); await f.send('', 'PATCH', { archived: true }); await call(a, 'POST', '/tags/' + tagA + '/state', { revision, archived: true }, 409); await f.send('', 'PATCH', { archived: false });
      await service.setMember(owner, f.repo, member.user.login, 'write'); await call(b, 'POST', '/topics/' + peerId + '/tags', { revision, tagIds: [] }, 403); const news = (await save(a, '/categories', { name: 'News', kind: 'announcement' })).categoryId;
      const p = (await save(b, '/topics', { categoryId: news, title: 'Announcement', body: 'NEWS-BODY' })).topicId; await service.setMember(owner, f.repo, member.user.login, 'read'); await call(b, 'POST', '/topics/' + p + '/tags', { revision, tagIds: [tagB] }, 403); await save(a, '/topics/' + p + '/tags', { tagIds: [tagB] }); evidence.currentGovernanceAndAuthorRules = true;
    });
    await step('real concurrent HTTP tag rename during final native authorization returns conflict and discards already-loaded search metadata', async () => {
      repoReads = 0; mutateAt = 3; mutation = async () => { await save(a, '/tags/' + tagA + '/content', { name: 'CONCURRENT-RENAMED', color: '654321' }); };
      const r = await call(b, 'GET', '/search?tags=' + tagA, undefined, 409); assert.equal(mutateAt, 0); assert.deepEqual(Object.keys(r), ['error']); assert.doesNotMatch(JSON.stringify(r), /CONCURRENT|更新|tags|total|topicId|revision/); assert.equal((await call(a, 'GET')).tags.find((t: any) => t.id === tagA).name, 'CONCURRENT-RENAMED');
    });
    await step('real before-and-after commit revocations read revocation and promoted-admin metadata uncertainty retain independently verified exactly committed state', async () => {
      const before = await call(a, 'GET', base()), h = await call(a, 'GET', base() + '/history'); repoReads = 0; revokeAt = 2; const pre = await call(b, 'POST', base() + '/tags', { revision, tagIds: [tagC] }, 404); assert.equal(revokeAt, 0); assert.deepEqual(Object.keys(pre), ['error']); assert.deepEqual(await call(a, 'GET', base()), before);
      await service.setMember(owner, f.repo, member.user.login, 'read'); repoReads = 0; revokeAt = 3; const post = await call(b, 'POST', base() + '/tags', { revision, tagIds: [tagC] }, 503); assert.equal(revokeAt, 0); assert.equal(post.error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(post), ['error']); assert.doesNotMatch(JSON.stringify(post), /tags|tagId|topicId|revision|EDITED/); revision++;
      assert.deepEqual((await call(a, 'GET', base())).topic.tags.map((tag: any) => tag.id), [tagC]); assert.deepEqual((await call(a, 'GET', base() + '/history')).versions, h.versions);
      await service.setMember(owner, f.repo, member.user.login, 'read'); repoReads = 0; revokeAt = 3; const read = await call(b, 'GET', '/search?tags=' + tagC, undefined, 404); assert.equal(revokeAt, 0); assert.doesNotMatch(JSON.stringify(read), /tags|total|Spare|EDITED|topicId/);
      await service.setMember(owner, f.repo, member.user.login, 'admin'); assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, true); repoReads = 0; revokeAt = 3; const rename = await call(b, 'POST', '/tags/' + tagC + '/content', { revision, name: 'ADMIN-COMMITTED', color: 'ffffff' }, 503); assert.equal(revokeAt, 0); assert.equal(rename.error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); revision++; assert.equal((await call(a, 'GET')).tags.find((tag: any) => tag.id === tagC).name, 'ADMIN-COMMITTED'); await service.setMember(owner, f.repo, member.user.login, 'read'); evidence.realPreAndPostcommitRevoke = true;
    });
    await step('offline v3 backup restore and tag feature-off preserve metadata and permit safe old content restore and category moves while blocking tag mutation and filtering', async () => {
      const before = await call(a, 'GET', base()), h = await call(a, 'GET', base() + '/history'), catalog = await call(a, 'GET'); await stopPortal(); const backup = path.join(work, 'tags-v3-offline-backup.sqlite'), restored = path.join(work, 'tags-v3-restored.sqlite'); copyFileSync(file, backup); copyFileSync(backup, restored);
      app = await open(false, restored); await listen(); a = await login(owner); b = await login(member); assert.deepEqual(await call(b, 'GET', base()), before); assert.deepEqual(await call(b, 'GET', base() + '/history'), h); assert.deepEqual(await call(b, 'GET'), catalog); const offSearch = await call(b, 'GET', '/search?q=EDITED'); assert.equal(offSearch.topics.total, 1); assert.deepEqual(offSearch.topics.items[0].tags, before.topic.tags);
      for (const [suffix, body] of [['/tags', { name: 'Denied', color: '112233' }], ['/tags/' + tagA + '/content', { name: 'Denied', color: '112233' }], ['/tags/' + tagA + '/state', { archived: true }], [base() + '/tags', { tagIds: [] }]] as const) { const r = await call(a, 'POST', suffix, { revision, ...body }, 503); assert.equal(r.error.code, 'DISCUSSIONS_TAGS_DISABLED'); } await call(b, 'GET', '/search?tags=' + tagC, undefined, 503);
      await save(b, base() + '/content', { body: 'FLAG-OFF-CONTENT' }); await save(b, base() + '/history/restore', { version: h.currentVersion }); assert.equal((await call(b, 'GET', base())).topic.body, before.topic.body); assert.deepEqual((await call(b, 'GET', base())).topic.tags, before.topic.tags);
      const c = (await save(a, '/categories', { name: 'Flag-off destination', kind: 'question' })).categoryId; await save(a, base() + '/category', { categoryId: c, clearAnswer: false }); assert.deepEqual((await call(b, 'GET', base())).topic.tags, before.topic.tags); await save(a, base() + '/category', { categoryId, clearAnswer: false });
      const persisted = await call(b, 'GET', base()), currentH = await call(b, 'GET', base() + '/history'); await stopPortal(); app = await open(true, restored); await listen(); a = await login(owner); b = await login(member); assert.deepEqual(await call(b, 'GET', base()), persisted); assert.deepEqual(await call(b, 'GET', base() + '/history'), currentH); await save(b, base() + '/tags', { tagIds: [tagA, tagB] }); assert.equal((await call(b, 'GET', '/search?tags=' + tagA + ',' + tagB)).topics.total, 1); evidence.offlineRestoreAndFlagOff = true;
    });
    await step('CSRF Origin strict IDs logout private HEAD and full original native Issue PR refs and SQLite relationships remain intact', async () => {
      for (const headers of [{ ...a.headers, 'X-CSRF-Token': 'bad' }, { ...a.headers, Origin: 'http://foreign.invalid' }]) assert.equal((await a.page.request.post(api + route + '/tags', { headers, data: { revision, name: 'Denied', color: '112233' } })).status(), 403);
      await call(a, 'POST', '/tags', { revision, name: 'Denied', color: 'ABCDEF' }, 400); await call(b, 'GET', '/search?tags=' + tagA + '&tags=' + tagB, undefined, 400); const head = await b.page.request.head(api + route + base()); assert.equal(head.status(), 200); assert.equal(await head.text(), ''); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, 'GET', '', undefined, 401);
      await f.send('', 'PATCH', { has_issues: true, has_pull_requests: true }); assert.deepEqual(await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), issues); assert.deepEqual(stablePull(await f.send('/pulls/' + f.pull.number)), pull); assert.deepEqual(await f.send('/git/refs'), refs); assert.ok(nativeApiRequests.every(r => r.method === 'GET')); assert.deepEqual(errors, []);
      const db = new DatabaseSync(path.join(work, 'tags-v3-restored.sqlite'), { readOnly: true }); try { assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []); assert.equal(db.prepare('SELECT version FROM discussion_origin').get()!.version, 3); evidence.sqlCounts = Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers', 'history', 'tags', 'topic_tags'].map(t => [t, db.prepare('SELECT count(*) n FROM discussion_' + t).get()!.n])); } finally { db.close(); } evidence.allNativeFixturesPreserved = true;
    }); completed = true;
  } finally {
    await stopPortal(); await browser.close();
    if (completed) { const db = new DatabaseSync(auditFile, { readOnly: true }); try { const audit = db.prepare("SELECT event,repo,actor,detail FROM security_audit WHERE event LIKE 'discussions.%' ORDER BY id").all(); assert.ok(audit.length); for (const row of audit) { assert.equal(row.repo, f.repo.id); assert.doesNotMatch(String(row.detail), /ORIGINAL|EDITED|更新|课程|CONCURRENT|COMMITTED|正文|accessToken|oauthScopes|"body"|"title"|"name"|"color"/); } evidence.idOnlyAudit = audit; evidence.tagAuditEvents = audit.filter(r => /discussions.(tag-|topic-tags)/.test(String(r.event))).length; } finally { db.close(); } }
    writeFileSync(path.join(work, 'discussions-tags-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, fixtureNativeRevocation: true, seededBusinessRows: false, realDatabaseMigrated: false, isolatedSchema2To3Migration: true, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Discussions tags real OAuth: ${checks.length} groups`;
}
