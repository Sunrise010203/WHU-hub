import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { IndependentDiscussions } from '../server/independent-discussions';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { planDiscussionRetention, applyDiscussionRetention, verifyDiscussionRetention } from './discussions-notification-retention';

export async function verifyDiscussionsReportsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, peer: Identity, passwords: Map<string, string>, work: string) {
  const repo = await service.create(owner, { name: 'discussion-reports-fixture', description: 'Isolated reports verification', visibility: 'private' });
  const nativeRoot = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(nativeRoot + suffix, owner, {
    method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })).data;
  const issues = [await send('/issues', 'POST', { title: 'Unrelated native issue', body: 'Fixture only', assignees: [owner.user.login] })];
  await send('/branches', 'POST', { old_branch_name: 'main', new_branch_name: 'native-fixture' });
  await send('/contents/FIXTURE.txt', 'POST', { branch: 'native-fixture', message: 'Fixture PR content', content: Buffer.from('Fixture only\n').toString('base64') });
  const pull = await send('/pulls', 'POST', { base: 'main', head: 'native-fixture', title: 'Unrelated native PR' });
  const f = { repo, send, issues, pull }, origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/discussions';
  const checks: string[] = [], errors: string[] = [], nativeApiRequests: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', repoReads = 0, revokeAt = 0, mutateAt = 0; let mutation: undefined | (() => Promise<void>);
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Discussions reports acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const file = path.join(work, 'discussions-reports.sqlite'), auditFile = path.join(work, 'discussions-reports-security.sqlite');
  const finalDatabase = path.join(work, 'reports-v5-restored.sqlite');
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', DISCUSSIONS_DB_PATH: file, AGENT_ENABLED: 'false', SECURITY_DB_PATH: auditFile, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin);
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && ++repoReads === revokeAt) { revokeAt = 0; await service.setMember(owner, f.repo, member.user.login, null); evidence.actualRevocations = (evidence.actualRevocations ?? 0) + 1; }
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && repoReads === mutateAt && mutation) { const run = mutation; mutation = undefined; mutateAt = 0; await run(); evidence.actualNativeMutationHooks = (evidence.actualNativeMutationHooks ?? 0) + 1; }
    const r = await fetch(url, init); if (u.pathname.startsWith('/api/')) { assert.equal(method, 'GET'); nativeApiRequests.push({ method, path: u.pathname, status: r.status }); } return r;
  };
  const open = (reports = true, target = file, upgrade = false) => createApp({ env: { ...env, DISCUSSIONS_DB_PATH: target, WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED: String(reports), DISCUSSIONS_SCHEMA_UPGRADE_ENABLED: String(upgrade), WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' }, fetch: fetcher });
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
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); console.log('PASS Discussions reports OAuth: ' + label); };
  const listen = () => app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
  const stableIssue = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, labels: r.labels, assignees: r.assignees.map((u: any) => u.id), milestone: r.milestone, ref: r.ref, is_locked: r.is_locked, projects: r.projects, assets: r.assets }), stablePull = (r: any) => ({ id: r.id, number: r.number, title: r.title, body: r.body, state: r.state, head: [r.head.repo.id, r.head.ref, r.head.sha], base: [r.base.repo.id, r.base.ref, r.base.sha], merged: r.merged });
  const refs = await f.send('/git/refs'), originalIssues = await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), originalPull = stablePull(await f.send('/pulls/' + f.pull.number));
  let revision = 0, categoryId = '', topicId = '', rootId = '', childId = '';
  const rows = (target: string) => { const db = new DatabaseSync(target, { readOnly: true }); try { return Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers', 'history', 'tags', 'topic_tags', 'subscriptions', 'notifications'].map(t => [t, db.prepare('SELECT * FROM discussion_' + t + ' ORDER BY rowid').all()])); } finally { db.close(); } };
  const reportRows = (target: string) => { const db = new DatabaseSync(target, { readOnly: true }); try { return Object.fromEntries(['reports', 'report_events'].map(t => [t, db.prepare('SELECT * FROM discussion_' + t + ' ORDER BY rowid').all()])); } finally { db.close(); } };
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const errorOnly = (r: any) => { assert.deepEqual(Object.keys(r), ['error']); assert.doesNotMatch(JSON.stringify(r), /PRIVATE|reports|events|reportId|revision|reporterId/); };
  let reportId = '', peerReportId = '', originalRows: ReturnType<typeof rows>;
  try {
    await f.send('', 'PATCH', { has_issues: false, has_pull_requests: false });
    await service.setMember(owner, f.repo, member.user.login, 'read'); await service.setMember(owner, f.repo, peer.user.login, 'read');
    await listen(); let a = await login(owner), b = await login(member), c = await login(peer);
    const save = async (s: Session, suffix: string, body: any) => { const r = await call(s, 'POST', suffix, { revision, ...body }); revision = r.revision; return r; }, base = () => '/topics/' + topicId;
    const state = (s: Session, id: string, status: string, note = 'PRIVATE-REVIEW-NOTE') => save(s, '/moderation/reports/' + id + '/state', { status, note });
    const report = (s: Session, suffix = base(), detail = 'PRIVATE-REPORT\r\n举报内容') => save(s, suffix + '/reports', { reason: 'abuse', detail });
    const relogin = async () => { a = await login(owner); b = await login(member); c = await login(peer); };
    await step('real schema4 HTTP tree history answer tags subscription and event; stopped writers offline backup explicit schema5 upgrade preserves every old row', async () => {
      await save(a, '/settings', { enabled: true }); categoryId = (await save(a, '/categories', { name: 'Questions', kind: 'question' })).categoryId;
      topicId = (await save(b, '/topics', { categoryId, title: 'PRIVATE-ORIGINAL-TITLE', body: 'PRIVATE-ORIGINAL-BODY\r\n正文' })).topicId;
      rootId = (await save(a, base() + '/replies', { body: 'PRIVATE-ORIGINAL-ROOT', parentId: null })).replyId;
      childId = (await save(b, base() + '/replies', { body: 'PRIVATE-ORIGINAL-CHILD', parentId: rootId })).replyId;
      await save(b, base() + '/answer', { replyId: rootId }); await save(b, base() + '/content', { body: 'PRIVATE-EDITED-BODY' });
      const tagId = (await save(a, '/tags', { name: '课程标签', color: '123456' })).tagId; await save(b, base() + '/tags', { tagIds: [tagId] });
      await save(b, base() + '/subscription', { subscribed: true }); await save(a, base() + '/subscription', { subscribed: true });
      await save(a, base() + '/replies', { parentId: null, body: 'PRIVATE-NOTIFICATION-EVENT' });
      assert.equal((await call(b, 'GET', '/reports', undefined, 503)).error.code, 'DISCUSSIONS_REPORTS_DISABLED');
      const detail = await call(b, 'GET', base()), history = await call(b, 'GET', base() + '/history'); await stopPortal();
      const before = rows(file), backup = path.join(work, 'reports-before-v4-offline.sqlite'); copyFileSync(file, backup); assert.deepEqual(rows(backup), before);
      assert.throws(() => new IndependentDiscussions(file, adapter.config.giteaUrl, true, false, true, true, true), /offline backup/); assert.deepEqual(rows(file), before);
      app = await open(true, file, true); await listen(); await relogin(); assert.deepEqual(rows(file), before); assert.deepEqual(await call(b, 'GET', base()), detail); assert.deepEqual(await call(b, 'GET', base() + '/history'), history);
      evidence.offlineSchema4To5 = { beforeSha256: hash(before), afterSha256: hash(rows(file)), oldTableCount: Object.keys(before).length }; originalRows = rows(file);
    });
    await step('actual read members report topic root child; own projection and explicit private moderation queue have no admin own bypass or target snapshots', async () => {
      assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false);
      reportId = (await report(b)).reportId; await report(b, base() + '/replies/' + rootId); await report(b, base() + '/replies/' + childId);
      peerReportId = (await report(c)).reportId;
      const own = await call(b, 'GET', '/reports/' + reportId); assert.equal(own.report.detail, 'PRIVATE-REPORT\r\n举报内容'); assert.equal(own.report.targetVersion, 2);
      assert.doesNotMatch(JSON.stringify(own), /ORIGINAL|EDITED|reporterId|events|actorId|"title"|"body"/);
      for (const s of [a, c]) { await call(s, 'GET', '/reports/' + reportId, undefined, 404); assert.equal((await call(s, 'GET', '/reports')).reports.total, s === a ? 0 : 1); }
      await call(b, 'GET', '/moderation/reports', undefined, 403); await call(b, 'POST', '/moderation/reports/' + reportId + '/state', { revision, status: 'resolved', note: 'PRIVATE-NOTE' }, 403);
      const admin = await call(a, 'GET', '/moderation/reports/' + reportId); assert.equal(admin.report.reporterId, member.user.id); assert.equal(admin.events.total, 1); assert.equal(admin.events.items[0].note, null);
      await call(b, 'POST', base() + '/reports', { revision, reason: 'spam', detail: 'PRIVATE-DUPLICATE' }, 409);
      evidence.realTargetReportsAndPrivateProjections = true;
    });
    await step('durable triage resolve reopen dismiss, private notes, immutable submissions and real current admin promotion downgrade', async () => {
      const submitted = (await call(b, 'GET', '/reports/' + reportId)).report;
      for (const status of ['reviewing', 'resolved', 'reviewing', 'dismissed']) await state(a, reportId, status);
      await call(a, 'POST', '/moderation/reports/' + reportId + '/state', { revision, status: 'pending', note: 'PRIVATE-NOTE' }, 409);
      await call(a, 'POST', '/moderation/reports/' + reportId + '/state', { revision, status: 'dismissed', note: 'PRIVATE-NOTE' }, 422);
      await state(a, reportId, 'reviewing');
      const own = await call(b, 'GET', '/reports/' + reportId); assert.equal(own.report.detail, submitted.detail); assert.equal(own.report.reason, submitted.reason); assert.equal(own.report.targetVersion, submitted.targetVersion); assert.doesNotMatch(JSON.stringify(own), /REVIEW-NOTE|events|reporterId|actorId/);
      await service.setMember(owner, f.repo, member.user.login, 'admin'); assert.equal((await call(b, 'GET', '/moderation/reports/' + peerReportId)).report.reporterId, peer.user.id); await state(b, peerReportId, 'reviewing');
      await service.setMember(owner, f.repo, member.user.login, 'read'); await call(b, 'GET', '/moderation/reports/' + peerReportId, undefined, 403); evidence.realPromotionAndDowngrade = true;
    });
    await step('actual HTTP report list and private event history paginate beyond20 with stable order and exact filters; duplicate-active reopening rejects atomically', async () => {
      for (let i = 0; i < 20; i++) await state(a, reportId, i % 2 === 0 ? 'pending' : 'reviewing', 'PRIVATE-EVENT-' + i);
      const first = await call(a, 'GET', '/moderation/reports/' + reportId), second = await call(a, 'GET', '/moderation/reports/' + reportId + '?page=2'); assert.equal(first.events.total, 26); assert.equal(first.events.items.length, 20); assert.equal(second.events.items.length, 6);
      const events = [...first.events.items, ...second.events.items]; assert.ok(events.every((e: any, i: number) => e.version === 26 - i));
      await state(a, reportId, 'resolved');
      for (let i = 0; i < 21; i++) { const r = await report(b, base(), 'PRIVATE-PAGE-' + i); if (i === 20) await call(a, 'POST', '/moderation/reports/' + reportId + '/state', { revision, status: 'reviewing', note: 'PRIVATE-DUPLICATE-REOPEN' }, 409); await state(a, r.reportId, 'resolved'); }
      const p1 = await call(b, 'GET', '/reports'), p2 = await call(b, 'GET', '/reports?page=2'); assert.equal(p1.reports.total, 24); assert.equal(p1.reports.items.length, 20); assert.equal(p2.reports.items.length, 4); assert.equal(new Set([...p1.reports.items, ...p2.reports.items].map((r: any) => r.id)).size, 24);
      assert.equal((await call(b, 'GET', '/reports?status=resolved')).reports.total, 22); assert.equal((await call(b, 'GET', '/reports?status=pending')).reports.total, 2); assert.equal((await call(a, 'GET', '/moderation/reports')).reports.total, 25);
      evidence.realReportAndEventPagination = { ownTotal: 24, moderationTotal: 25, eventTotalBeforeResolution: 26 };
    });
    await step('same revision actual HTTP reports to different targets have one commit one409 and stale loaded own and moderation reads are discarded', async () => {
      const revisionBefore = revision, requests = [[b, base()] as const, [a, base() + '/replies/' + rootId] as const].map(([s, target]) => s.page.request.post(api + route + target + '/reports', { headers: s.headers, data: { revision: revisionBefore, reason: 'spam', detail: 'PRIVATE-RACE' } }));
      const results = await Promise.all(requests); assert.deepEqual(results.map(r => r.status()).sort(), [200, 409], JSON.stringify(await Promise.all(results.map(r => r.text())))); revision = (await results.find(r => r.status() === 200)!.json()).revision;
      for (const suffix of ['/reports', '/reports/' + reportId, '/moderation/reports', '/moderation/reports/' + reportId]) {
        const s = suffix.startsWith('/moderation') ? a : b; repoReads = 0; mutateAt = 3; mutation = async () => { const current = (await call(a, 'GET', '/moderation/reports/' + peerReportId)).report.status; await state(a, peerReportId, current === 'reviewing' ? 'pending' : 'reviewing', 'PRIVATE-CONCURRENT'); };
        errorOnly(await call(s, 'GET', suffix, undefined, 409)); assert.equal(mutation, undefined);
      }
      evidence.realRaceAndLoadedReadDiscard = true;
    });
    await step('hidden parent child topic cannot be newly reported even by admin; own submitted data remains available without hidden content; visible locked closed archived-category targets remain reportable', async () => {
      await save(a, base() + '/replies/' + rootId + '/moderation', { hidden: true });
      for (const id of [rootId, childId]) await call(a, 'POST', base() + '/replies/' + id + '/reports', { revision, reason: 'spam', detail: 'PRIVATE-HIDDEN' }, 404);
      await save(a, base() + '/moderation', { field: 'hidden', value: true }); await call(a, 'POST', base() + '/reports', { revision, reason: 'spam', detail: 'PRIVATE-HIDDEN' }, 404);
      assert.doesNotMatch(JSON.stringify(await call(b, 'GET', '/reports/' + reportId)), /ORIGINAL|EDITED|"body"|"title"|events/); assert.equal((await call(a, 'GET', '/moderation/reports/' + reportId)).events.total, 27);
      await save(a, base() + '/moderation', { field: 'hidden', value: false }); await save(a, base() + '/replies/' + rootId + '/moderation', { hidden: false }); await save(b, base() + '/answer', { replyId: rootId });
      await save(a, base() + '/moderation', { field: 'locked', value: true }); await save(a, base() + '/moderation', { field: 'closed', value: true }); await save(a, '/categories/' + categoryId + '/archive', {});
      const id = (await report(c, base() + '/replies/' + childId)).reportId; await state(a, id, 'dismissed');
      await save(a, '/categories/' + categoryId + '/restore', {}); await save(a, base() + '/moderation', { field: 'locked', value: false }); await save(a, base() + '/moderation', { field: 'closed', value: false }); evidence.realHiddenTreeAndPreferences = true;
    });
    await step('real native precommit revoke writes nothing; postcommit revoke503 leaves exactly one report independently verified with no retry', async () => {
      const target = base() + '/replies/' + rootId, before = (await call(c, 'GET', '/reports')).reports.total;
      // Revocation hook targets member; release its original root report first.
      const rootReport = (await call(b, 'GET', '/reports?status=pending')).reports.items.find((r: any) => r.replyId === rootId); await state(a, rootReport.id, 'resolved');
      const original = await call(b, 'GET', '/reports'); repoReads = 0; revokeAt = 2; errorOnly(await call(b, 'POST', target + '/reports', { revision, reason: 'other', detail: 'PRIVATE-PRECOMMIT' }, 404)); assert.equal(revokeAt, 0);
      await service.setMember(owner, f.repo, member.user.login, 'read'); assert.deepEqual(await call(b, 'GET', '/reports'), original);
      repoReads = 0; revokeAt = 3; const unknown = await call(b, 'POST', target + '/reports', { revision, reason: 'other', detail: 'PRIVATE-POSTCOMMIT' }, 503); assert.equal(unknown.error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); errorOnly(unknown); assert.equal(revokeAt, 0); revision++;
      const independent = await call(a, 'GET', '/moderation/reports'); assert.equal(independent.revision, revision); const applied = independent.reports.items.filter((r: any) => r.detail === 'PRIVATE-POSTCOMMIT'); assert.equal(applied.length, 1);
      await service.setMember(owner, f.repo, member.user.login, 'read'); assert.equal((await call(b, 'GET', '/reports')).reports.total, original.reports.total + 1); assert.equal((await call(c, 'GET', '/reports')).reports.total, before); evidence.realPrePostcommitRevocations = true;
    });
    await step('real admin final native downgrade triage503 preserves one private event; loaded moderator read downgraded during await reveals only error', async () => {
      await service.setMember(owner, f.repo, member.user.login, 'admin'); const before = await call(a, 'GET', '/moderation/reports/' + peerReportId);
      repoReads = 0; mutateAt = 3; mutation = async () => { await service.setMember(owner, f.repo, member.user.login, 'read'); };
      const unknown = await call(b, 'POST', '/moderation/reports/' + peerReportId + '/state', { revision, status: 'resolved', note: 'PRIVATE-UNKNOWN-TRIAGE' }, 503); assert.equal(unknown.error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); errorOnly(unknown); assert.equal(mutation, undefined); revision++;
      const after = await call(a, 'GET', '/moderation/reports/' + peerReportId); assert.equal(after.report.status, 'resolved'); assert.equal(after.events.total, before.events.total + 1); assert.equal(after.events.items[0].note, 'PRIVATE-UNKNOWN-TRIAGE');
      await service.setMember(owner, f.repo, member.user.login, 'admin'); repoReads = 0; mutateAt = 3; mutation = async () => { await service.setMember(owner, f.repo, member.user.login, 'read'); };
      errorOnly(await call(b, 'GET', '/moderation/reports/' + peerReportId, undefined, 409)); assert.equal(mutation, undefined);
      repoReads = 0; revokeAt = 3; errorOnly(await call(b, 'GET', '/reports/' + reportId, undefined, 404)); assert.equal(revokeAt, 0); await service.setMember(owner, f.repo, member.user.login, 'read'); evidence.realTriageAndReadDowngrades = true;
    });
    await step('report submission and state transitions alone do not change any business history target tags subscriptions or notification rows', async () => {
      const before = rows(file); const id = (await report(c, base() + '/replies/' + rootId)).reportId; await state(a, id, 'resolved'); await state(a, id, 'reviewing'); await state(a, id, 'dismissed');
      const after = rows(file); for (const key of Object.keys(before)) if (key !== 'spaces') assert.deepEqual(after[key], before[key]);
      for (const key of ['topics', 'replies', 'answers', 'history', 'tags', 'topic_tags', 'subscriptions']) assert.deepEqual(after[key], originalRows[key]);
      evidence.reportOnlyBusinessPreserved = { beforeSha256: hash(Object.fromEntries(Object.entries(before).filter(([key]) => key !== 'spaces'))), afterSha256: hash(Object.fromEntries(Object.entries(after).filter(([key]) => key !== 'spaces'))) };
    });
    await step('fully stopped schema5 retention includes private report generation without deleting it; new-path restore and feature-off business retain reports and notification delivery', async () => {
      const own = await call(b, 'GET', '/reports/' + reportId), moderation = await call(a, 'GET', '/moderation/reports/' + reportId); await stopPortal(); const reports = reportRows(file), before = rows(file), backup = path.join(work, 'reports-v5-offline.sqlite'); copyFileSync(file, backup); assert.deepEqual(reportRows(backup), reports);
      const directory = path.join(work, 'reports-notification-retention'), policy = { origin: adapter.config.giteaUrl, repoId: f.repo.id, createdAt: new Date(f.repo.createdAt!).toISOString(), before: new Date().toISOString(), state: 'all' as const };
      const preview = await planDiscussionRetention(file, directory, policy, true); assert.ok(preview.selectedRows > 0); const applied = await applyDiscussionRetention(directory, preview.confirmation, true); const verified = await verifyDiscussionRetention(file, directory, preview.confirmation, true); assert.equal(verified.sourceGenerationMatches, true); revision = applied.revision;
      assert.deepEqual(reportRows(applied.database), reports); for (const key of Object.keys(before)) if (!['spaces', 'notifications'].includes(key)) assert.deepEqual(rows(applied.database)[key], before[key]);
      assert.doesNotMatch(readFileSync(path.join(directory, 'notifications.json'), 'utf8'), /PRIVATE|detail|note|reporter/); copyFileSync(applied.database, finalDatabase);
      app = await open(false, finalDatabase); await listen(); await relogin(); await call(b, 'GET', '/reports', undefined, 503); await call(a, 'GET', '/moderation/reports/' + reportId, undefined, 503); await call(b, 'POST', base() + '/reports', { revision, reason: 'other', detail: 'PRIVATE-OFF' }, 503);
      assert.equal((await call(b, 'GET', '/notifications')).notifications.total, 0); await save(a, base() + '/replies', { parentId: null, body: 'PRIVATE-FLAG-OFF-NOTIFY' }); await stopPortal(); assert.deepEqual(reportRows(finalDatabase), reports);
      app = await open(true, finalDatabase); await listen(); await relogin(); assert.deepEqual((await call(b, 'GET', '/reports/' + reportId)).report, own.report); const restored = await call(a, 'GET', '/moderation/reports/' + reportId); assert.deepEqual(restored.report, moderation.report); assert.deepEqual(restored.events, moderation.events); assert.equal((await call(b, 'GET', '/notifications')).notifications.total, 1); assert.deepEqual(reportRows(file), reports);
      evidence.retentionOfflineRestoreFlagOff = { selectedNotifications: preview.selectedRows, privateReportsSha256: hash(reports), sourceGenerationMatches: verified.sourceGenerationMatches, newPath: true, realOAuthRestart: true };
    });
    await step('strict query CSRF Origin archived repository HEAD logout native Issue PR refs unchanged; HTTP audit has IDs statuses only', async () => {
      for (const headers of [{ ...b.headers, 'X-CSRF-Token': 'bad' }, { ...b.headers, Origin: 'http://foreign.invalid' }]) assert.equal((await b.page.request.post(api + route + base() + '/reports', { headers, data: { revision, reason: 'spam', detail: 'PRIVATE-CSRF' } })).status(), 403);
      for (const suffix of ['/reports?reporterId=1', '/reports?status=pending&status=resolved', '/reports/' + reportId + '?page=2']) await call(b, 'GET', suffix, undefined, 400);
      await call(b, 'POST', base() + '/reports', { revision, reason: 'spam', detail: 'PRIVATE-FORGED', reporterId: owner.user.id }, 400);
      await f.send('', 'PATCH', { archived: true }); await call(b, 'POST', base() + '/reports', { revision, reason: 'spam', detail: 'PRIVATE-ARCHIVED' }, 409); await f.send('', 'PATCH', { archived: false });
      const head = await b.page.request.head(api + route + '/reports'); assert.equal(head.status(), 200); assert.equal(await head.text(), ''); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, 'GET', '/reports', undefined, 401);
      await f.send('', 'PATCH', { has_issues: true, has_pull_requests: true }); assert.deepEqual(await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), originalIssues); assert.deepEqual(stablePull(await f.send('/pulls/' + f.pull.number)), originalPull); assert.deepEqual(await f.send('/git/refs'), refs); assert.deepEqual(errors, []);
      const db = new DatabaseSync(auditFile, { readOnly: true }); try {
        const audit = db.prepare("SELECT event,repo,actor,detail FROM security_audit WHERE event IN('discussions.report-create','discussions.report-state') ORDER BY id").all(); assert.ok(audit.length > 80);
        for (const r of audit) { assert.equal(r.repo, f.repo.id); assert.doesNotMatch(String(r.detail), /PRIVATE|reason|detail|note|body|title|login|accessToken/); const detail = JSON.parse(String(r.detail)); assert.ok(Object.keys(detail).every(k => ['revision', 'reportId', 'reportStatus', 'action', 'topicId'].includes(k))); }
        evidence.idStatusOnlyAudit = audit;
      } finally { db.close(); }
      const restored = new DatabaseSync(finalDatabase, { readOnly: true }); try { assert.equal(restored.prepare('SELECT version FROM discussion_origin').get()!.version, 5); assert.deepEqual(restored.prepare('PRAGMA foreign_key_check').all(), []); evidence.sqlCounts = Object.fromEntries(['reports', 'report_events'].map(t => [t, restored.prepare('SELECT count(*) n FROM discussion_' + t).get()!.n])); } finally { restored.close(); }
      evidence.nativeIssuePrRefsPreserved = true;
    }); completed = true;
  } finally {
    await stopPortal(); await browser.close();
    writeFileSync(path.join(work, 'discussions-reports-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests, productNativeRestWrites: [], realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, isolatedSchema4To5Migration: true, productionEnabled: false, newUi: false }, null, 2));
  }
  return `Discussions reports real OAuth: ${checks.length} groups`;
}
