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

export async function verifyDiscussionsHistoryRestorePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueBatchFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/discussions';
  const checks: string[] = [], errors: string[] = [], nativeApiRequests: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', repoReads = 0, revokeAt = 0;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Discussions history restoration acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const file = path.join(work, 'discussions-history-restore.sqlite'), auditFile = path.join(work, 'discussions-history-restore-security.sqlite');
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', DISCUSSIONS_DB_PATH: file, AGENT_ENABLED: 'false', SECURITY_DB_PATH: auditFile, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin);
    if (u.pathname === '/api/v1/repositories/' + f.repo.id && ++repoReads === revokeAt) { revokeAt = 0; await service.setMember(owner, f.repo, member.user.login, null); evidence.actualRevocations = (evidence.actualRevocations ?? 0) + 1; }
    const r = await fetch(url, init); if (u.pathname.startsWith('/api/')) { assert.equal(method, 'GET'); nativeApiRequests.push({ method, path: u.pathname, status: r.status }); } return r;
  };
  const open = (restore = true, target = file) => createApp({ env: { ...env, DISCUSSIONS_DB_PATH: target, WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED: String(restore), WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' }, fetch: fetcher });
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
  let revision = 0, categoryId = '', topicId = '', answerId = '', childId = '';
  try {
    await f.send('', 'PATCH', { has_issues: false, has_pull_requests: false }); await service.setMember(owner, f.repo, member.user.login, 'read'); await listen(); let a = await login(owner), b = await login(member);
    const save = async (s: Session, suffix: string, body: any) => { const r = await call(s, 'POST', suffix, { revision, ...body }); revision = r.revision; return r; };
    const topic = () => '/topics/' + topicId, answer = () => topic() + '/replies/' + answerId, child = () => topic() + '/replies/' + childId;
    await step('real four-scope OAuth read author creates and edits topic and child while owner edits accepted root with native units disabled', async () => {
      const r = await adapter.repo(member, f.repo.id); assert.equal(r.issuesEnabled, false); assert.equal(r.pullsEnabled, false); assert.equal(r.permissions.write, false);
      await save(a, '/settings', { enabled: true }); categoryId = (await save(a, '/categories', { name: 'Questions', kind: 'question' })).categoryId;
      topicId = (await save(b, '/topics', { categoryId, title: 'Original 标题', body: 'UNIQUE-ORIGINAL\r\n正文\r\n' })).topicId;
      answerId = (await save(a, topic() + '/replies', { body: 'ANSWER-ORIGINAL\r\n', parentId: null })).replyId;
      childId = (await save(b, topic() + '/replies', { body: 'CHILD-ORIGINAL\r\n', parentId: answerId })).replyId;
      await save(b, topic() + '/answer', { replyId: answerId }); await save(a, topic() + '/moderation', { field: 'pinned', value: true });
      await save(b, topic() + '/content', { title: 'EDITED title', body: 'EDITED body' }); await save(a, answer() + '/content', { body: 'EDITED answer' }); await save(b, child() + '/content', { body: 'EDITED child' }); evidence.realReadAuthorAndTree = true;
    });
    await step('author-only full historical restoration makes new versions retains prior originals accepted root child identities and pinned metadata', async () => {
      const before = await call(b, 'GET', topic()), h = await call(b, 'GET', topic() + '/history');
      await call(a, 'POST', topic() + '/history/restore', { revision, version: 1 }, 403); await call(b, 'POST', answer() + '/history/restore', { revision, version: 1 }, 403); await call(a, 'POST', child() + '/history/restore', { revision, version: 999 }, 403);
      await save(b, topic() + '/history/restore', { version: 1 }); await save(a, answer() + '/history/restore', { version: 1 }); await save(b, child() + '/history/restore', { version: 1 });
      const d = await call(b, 'GET', topic()); assert.equal(d.topic.title, 'Original 标题'); assert.equal(d.topic.body, 'UNIQUE-ORIGINAL\r\n正文\r\n'); assert.equal(d.acceptedAnswer.id, answerId); assert.equal(d.acceptedAnswer.body, 'ANSWER-ORIGINAL\r\n'); assert.equal(d.replies.items[1].body, 'CHILD-ORIGINAL\r\n');
      assert.equal(d.topic.id, before.topic.id); assert.equal(d.topic.categoryId, before.topic.categoryId); assert.deepEqual(d.topic.author, before.topic.author); assert.equal(d.topic.createdAt, before.topic.createdAt); assert.deepEqual(d.topic.moderation, before.topic.moderation);
      const history = await call(b, 'GET', topic() + '/history'); assert.equal(history.currentVersion, 3); assert.equal(history.versions.total, 2); assert.deepEqual(history.versions.items[1], h.versions.items[0]); assert.equal(history.versions.items[0].body, 'EDITED body'); evidence.newVersionPreservesHistory = true;
    });
    await step('restoring replaced version is reversible no-op and absent-current versions reject CAS has one winner and search sees current only', async () => {
      for (const [session, suffix] of [[b, topic()], [a, answer()], [b, child()]] as const) await save(session, suffix + '/history/restore', { version: 2 });
      await call(b, 'POST', topic() + '/history/restore', { revision, version: 2 }, 422); await call(b, 'POST', topic() + '/history/restore', { revision, version: 4 }, 404);
      const replies = await Promise.all([1, 2].map(() => b.page.request.post(api + route + topic() + '/history/restore', { headers: b.headers, data: { revision, version: 1 } }))); assert.deepEqual(replies.map(r => r.status()).sort(), [200, 409]); revision++;
      assert.equal((await call(b, 'GET', '/search?q=UNIQUE-ORIGINAL')).topics.total, 1); await save(b, topic() + '/history/restore', { version: 2 });
      assert.equal((await call(b, 'GET', '/search?q=UNIQUE-ORIGINAL')).topics.total, 0); assert.equal((await call(b, 'GET', '/search?q=EDITED%20body')).topics.total, 1); evidence.reversibleCasAndSearch = true;
    });
    await step('current lock close hide archived category and repository deny restore and hidden parent suppresses child without auto-reaccepting', async () => {
      for (const field of ['locked', 'closed', 'hidden']) {
        await save(a, topic() + '/moderation', { field, value: true });
        await call(b, 'POST', topic() + '/history/restore', { revision, version: 1 }, field === 'hidden' ? 404 : 409); await call(a, 'POST', answer() + '/history/restore', { revision, version: 1 }, field === 'hidden' ? 404 : 409);
        await save(a, topic() + '/moderation', { field, value: false });
      }
      await save(a, answer() + '/moderation', { hidden: true }); await call(a, 'POST', answer() + '/history/restore', { revision, version: 1 }, 404); await call(b, 'POST', child() + '/history/restore', { revision, version: 1 }, 404);
      await save(a, answer() + '/moderation', { hidden: false }); await save(a, answer() + '/history/restore', { version: 1 }); assert.equal((await call(b, 'GET', topic())).acceptedAnswer, null); await save(b, topic() + '/answer', { replyId: answerId });
      await save(a, '/categories/' + categoryId + '/archive', {}); await call(b, 'POST', topic() + '/history/restore', { revision, version: 1 }, 409); await save(a, '/categories/' + categoryId + '/restore', {});
      await f.send('', 'PATCH', { archived: true }); await call(b, 'POST', topic() + '/history/restore', { revision, version: 1 }, 409); await f.send('', 'PATCH', { archived: false }); evidence.governancePreserved = true;
    });
    await step('real native revoke before commit leaves no history while revoke after commit returns unknown and owner independently confirms exactly once restoration', async () => {
      const before = await call(a, 'GET', topic()), h = await call(a, 'GET', topic() + '/history');
      repoReads = 0; revokeAt = 2; const pre = await call(b, 'POST', topic() + '/history/restore', { revision, version: 1 }, 404); assert.equal(revokeAt, 0); assert.deepEqual(Object.keys(pre), ['error']); assert.deepEqual(await call(a, 'GET', topic()), before); assert.deepEqual((await call(a, 'GET', topic() + '/history')).versions, h.versions);
      await service.setMember(owner, f.repo, member.user.login, 'read'); repoReads = 0; revokeAt = 3; const post = await call(b, 'POST', topic() + '/history/restore', { revision, version: 1 }, 503); assert.equal(revokeAt, 0); assert.equal(post.error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(post), ['error']); assert.doesNotMatch(JSON.stringify(post), /UNIQUE|ORIGINAL|EDITED|正文|topicId|revision/); revision++;
      const d = await call(a, 'GET', topic()), after = await call(a, 'GET', topic() + '/history'); assert.equal(d.revision, revision); assert.equal(d.topic.body, 'UNIQUE-ORIGINAL\r\n正文\r\n'); assert.equal(after.versions.total, h.versions.total + 1); assert.equal(after.currentVersion, h.currentVersion + 1); await call(b, 'GET', topic(), undefined, 404);
      await service.setMember(owner, f.repo, member.user.login, 'read'); evidence.realPreAndPostcommitRevoke = true;
    });
    await step('actual write-to-read downgrade on announcement applies current permissions and reply author remains independently allowed', async () => {
      const news = (await save(a, '/categories', { name: 'News', kind: 'announcement' })).categoryId; await service.setMember(owner, f.repo, member.user.login, 'write');
      const p = (await save(b, '/topics', { categoryId: news, title: 'News', body: 'NEWS-ORIGINAL' })).topicId; await save(b, '/topics/' + p + '/content', { body: 'NEWS-EDITED' });
      await service.setMember(owner, f.repo, member.user.login, 'read'); assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false); await call(b, 'POST', '/topics/' + p + '/history/restore', { revision, version: 1 }, 403);
      const r = (await save(b, '/topics/' + p + '/replies', { parentId: null, body: 'NEWS-REPLY-ORIGINAL' })).replyId; await save(b, '/topics/' + p + '/replies/' + r + '/content', { body: 'NEWS-REPLY-EDITED' }); await save(b, '/topics/' + p + '/replies/' + r + '/history/restore', { version: 1 });
      await service.setMember(owner, f.repo, member.user.login, 'write'); await save(b, '/topics/' + p + '/history/restore', { version: 1 }); await service.setMember(owner, f.repo, member.user.login, 'read'); evidence.actualAnnouncementDowngrade = true;
    });
    await step('CSRF Origin strict version query private HEAD and logout do not bypass restoration rules', async () => {
      const suffix = topic() + '/history/restore'; for (const headers of [{ ...b.headers, 'X-CSRF-Token': 'bad' }, { ...b.headers, Origin: 'http://foreign.invalid' }]) assert.equal((await b.page.request.post(api + route + suffix, { headers, data: { revision, version: 2 } })).status(), 403);
      await call(b, 'POST', suffix, { revision, version: '1' }, 400); await call(b, 'POST', suffix + '?page=1', { revision, version: 1 }, 400);
      const head = await b.page.request.head(api + route + topic()); assert.equal(head.status(), 200); assert.equal(await head.text(), ''); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, 'GET', '', undefined, 401);
    });
    await step('offline schema2 backup new-path restore and independent feature-off retain restored content histories and all native Issue PR refs', async () => {
      const before = await call(a, 'GET', topic()), h = await call(a, 'GET', topic() + '/history');
      await app.close(); const backup = path.join(work, 'history-restore-offline-backup.sqlite'), restored = path.join(work, 'history-restore-restored.sqlite'); copyFileSync(file, backup); copyFileSync(backup, restored);
      app = await open(false, restored); await listen(); a = await login(owner); b = await login(member); assert.deepEqual(await call(b, 'GET', topic()), before); assert.deepEqual(await call(b, 'GET', topic() + '/history'), h);
      for (const [session, suffix] of [[b, topic()], [a, answer()]] as const) { const r = await call(session, 'POST', suffix + '/history/restore', { revision, version: 2 }, 503); assert.equal(r.error.code, 'DISCUSSIONS_HISTORY_RESTORE_DISABLED'); }
      await app.close(); app = await open(true, restored); await listen(); a = await login(owner); b = await login(member); assert.deepEqual(await call(b, 'GET', topic()), before); assert.deepEqual(await call(b, 'GET', topic() + '/history'), h); await save(a, answer() + '/history/restore', { version: 2 }); assert.equal((await call(b, 'GET', topic())).acceptedAnswer.body, 'EDITED answer');
      await f.send('', 'PATCH', { has_issues: true, has_pull_requests: true }); assert.deepEqual(await Promise.all(f.issues.map(i => f.send('/issues/' + i.number).then(stableIssue))), issues); assert.deepEqual(stablePull(await f.send('/pulls/' + f.pull.number)), pull); assert.deepEqual(await f.send('/git/refs'), refs); assert.ok(nativeApiRequests.every(r => r.method === 'GET')); assert.deepEqual(errors, []);
      const db = new DatabaseSync(restored, { readOnly: true }); try { assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []); assert.equal(db.prepare('SELECT version FROM discussion_origin').get()!.version, 2); evidence.sqlCounts = Object.fromEntries(['spaces', 'categories', 'topics', 'replies', 'answers', 'history'].map(t => [t, db.prepare('SELECT count(*) n FROM discussion_' + t).get()!.n])); } finally { db.close(); } evidence.offlineRestore = true; evidence.allNativeFixturesPreserved = true;
    }); completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(auditFile, { readOnly: true }); try { const rows = db.prepare("SELECT event,repo,actor,detail FROM security_audit WHERE event LIKE 'discussions.%' ORDER BY id").all(); assert.ok(rows.length); for (const r of rows) { assert.equal(r.repo, f.repo.id); assert.doesNotMatch(String(r.detail), /ORIGINAL|EDITED|正文|accessToken|oauthScopes|"body"|"title"|"name"/); } const restores = rows.filter(r => /discussions.restore-(topic|reply)/.test(String(r.event))); assert.ok(restores.length >= 10); assert.ok(restores.every(r => Number.isSafeInteger(JSON.parse(String(r.detail)).version))); evidence.idOnlyAudit = rows; evidence.restoreAuditEvents = restores.length; } finally { db.close(); } }
    writeFileSync(path.join(work, 'discussions-history-restore-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, nativeApiRequests, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, fixtureNativeRevocation: true, seededBusinessRows: false, realDatabaseMigrated: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Discussions history restoration real OAuth: ${checks.length} groups`;
}
