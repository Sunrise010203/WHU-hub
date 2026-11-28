// Current original metadata contract: actual OAuth, no response replacement or business-row seeds.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyIssueAssigneesPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, candidate: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], writes: any[] = [], evidence: Record<string, any> = {};
  let completed = false, phase = 'startup', beforeDispatch: undefined | (() => Promise<void>), afterDispatch: undefined | (() => Promise<void>);
  const observed: typeof fetch = async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET', r = await fetch(url, init);
    if (p.startsWith('/api/v1/repos/') && method !== 'GET') {
      writes.push({ path: p, method, fields: init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [], status: r.status });
      if (afterDispatch) { const run = afterDispatch; afterDispatch = undefined; await run(); }
    }
    if (beforeDispatch && p.endsWith('/assignees') && method === 'GET') { const run = beforeDispatch; beforeDispatch = undefined; await run(); }
    return r;
  };
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Original Issue metadata acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'metadata-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_ASSIGNEES_ENABLED: 'true', WEB_ISSUE_MILESTONES_ENABLED: 'true', WEB_MILESTONE_LIFECYCLE_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: observed });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (name: string, fn: () => Promise<void>) => { phase = name; await fn(); checks.push(name); console.log('PASS original metadata OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(30000);
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(writer), repo = await service.create(owner, { name: 'original-metadata-oauth', description: '', visibility: 'private' }), root = '/api/v1/repos/' + repo.owner + '/' + repo.name;
    await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, candidate.user.login, 'write');
    const fixture = async (suffix: string, method = 'GET', body?: unknown, actor = owner) => (await adapter.request<any>(root + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
    const issue = await fixture('/issues', 'POST', { title: 'Synthetic original metadata', body: 'PRIVATE-ORIGINAL-METADATA' }, writer), issue2 = await fixture('/issues', 'POST', { title: 'Second binding', body: 'SECOND-PRIVATE-BODY' }), p = '/issues/' + issue.number;
    const call = async (method: string, suffix: string, data?: unknown, status = 200, actor = b) => {
      const r = await actor.page.request.fetch(api + '/repos/' + repo.id + suffix, { method, headers: actor.headers, timeout: 120000, ...(data === undefined ? {} : { data }) }); const text = await r.text(); assert.equal(r.status(), status, `${method} ${suffix}: ${text.slice(0, 300)}`); assert.equal(r.headers()['cache-control'], 'no-store, private'); return text ? JSON.parse(text) : null;
    };
    const refs = await fixture('/git/refs'), ids = (rows: any[]) => rows.map(u => u.id).sort((x, y) => x - y);
    await step('non-admin writer uses all four assignee routes with stable IDs and preserves another member', async () => {
      assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false); const users = await call('GET', '/assignees'); assert.equal(users.complete, true); assert.deepEqual(ids(users.items), ids([owner.user, writer.user, candidate.user]));
      assert.deepEqual(await call('GET', p + '/assignees'), { items: [], complete: true });
      await call('POST', p + '/assignees', { userId: owner.user.id }); await call('POST', p + '/assignees', { userId: candidate.user.id }); await call('POST', p + '/assignees', { userId: candidate.user.id }); await call('DELETE', p + '/assignees/' + candidate.user.id);
      const n = writes.length; await call('DELETE', p + '/assignees/' + candidate.user.id); assert.equal(writes.length, n); assert.deepEqual(ids((await call('GET', p + '/assignees')).items), [owner.user.id]);
    });
    await step('actual candidate downgrade excludes future assignment but still permits removal of its existing binding', async () => {
      await call('POST', p + '/assignees', { userId: candidate.user.id }); await service.setMember(owner, repo, candidate.user.login, 'read');
      assert.ok(!(await call('GET', '/assignees')).items.some((u: any) => u.id === candidate.user.id)); assert.ok((await call('GET', p + '/assignees')).items.some((u: any) => u.id === candidate.user.id));
      const n = writes.length; await call('POST', p + '/assignees', { userId: candidate.user.id }, 404); assert.equal(writes.length, n); await call('DELETE', p + '/assignees/' + candidate.user.id); assert.deepEqual(ids((await call('GET', p + '/assignees')).items), [owner.user.id]); await service.setMember(owner, repo, candidate.user.login, 'write'); evidence.nonCandidateRemoval = true;
    });
    await step('read-only author has no assignment or milestone write privilege', async () => {
      await service.setMember(owner, repo, writer.user.login, 'read'); const n = writes.length;
      await call('POST', p + '/assignees', { userId: candidate.user.id }, 403); await call('DELETE', p + '/assignees/' + owner.user.id, undefined, 403); await call('PUT', p + '/milestone', { milestoneId: null }, 403); assert.equal(writes.length, n); await service.setMember(owner, repo, writer.user.login, 'write');
    });
    await step('real downgrade after native201 reports unknown once and preserves the applied assignment', async () => {
      const n = writes.length; afterDispatch = async () => { await service.setMember(owner, repo, writer.user.login, 'read'); };
      assert.equal((await call('POST', p + '/assignees', { userId: candidate.user.id }, 409)).error.code, 'METADATA_WRITE_UNCERTAIN'); assert.equal(writes.length, n + 1); assert.equal(writes.at(-1).status, 201); assert.deepEqual(ids((await fixture(p)).assignees), ids([owner.user, candidate.user])); await service.setMember(owner, repo, writer.user.login, 'write'); await call('DELETE', p + '/assignees/' + candidate.user.id); evidence.unknownApplied = true;
    });
    await step('actual write revocation during candidate read prevents dispatch', async () => {
      const n = writes.length; beforeDispatch = async () => { await service.setMember(owner, repo, writer.user.login, 'read'); };
      await call('POST', p + '/assignees', { userId: candidate.user.id }, 403); assert.equal(writes.length, n); await service.setMember(owner, repo, writer.user.login, 'write');
    });
    let first: any, second: any, prRefs: unknown;
    await step('basic milestone create list state closed assignment replace and clear retain original response shapes', async () => {
      assert.deepEqual((await call('GET', '/milestones')).items, []); first = await call('POST', '/milestones', { title: 'First original milestone' }, 201); second = await call('POST', '/milestones', { title: 'Second original milestone' }, 201);
      const closed = await call('PATCH', '/milestones/' + first.id, { state: 'closed' }); assert.deepEqual(Object.keys(closed).sort(), ['id', 'title', 'description', 'state', 'openIssues', 'closedIssues'].sort());
      await call('PUT', p + '/milestone', { milestoneId: first.id }); assert.equal((await call('GET', p + '/milestone')).milestone.state, 'closed'); await call('PUT', p + '/milestone', { milestoneId: second.id }); assert.equal((await call('GET', p + '/milestone')).milestone.id, second.id); await call('PUT', p + '/milestone', { milestoneId: null }); assert.deepEqual(await call('GET', p + '/milestone'), { milestone: null });
      assert.equal((await fixture('/milestones/' + first.id)).state, 'closed'); assert.deepEqual(ids((await call('GET', '/milestones?state=all&page=1')).items), ids([first, second]));
    });
    await step('full milestone edit keeps multiline description and calendar deadline then delete detaches both Issues', async () => {
      const suffix = '/milestones/' + second.id, s = await call('GET', suffix + '/management'), changed = await call('PATCH', suffix + '/management', { expectedRevision: s.revision, confirm: true, nonAtomic: true, title: 'Calendar milestone', description: 'Line one\r\n\tLine two', dueDate: '2028-06-07' }); assert.equal(changed.milestone.description, 'Line one\r\n\tLine two'); assert.equal(changed.milestone.dueDate, '2028-06-07');
      for (const number of [issue.number, issue2.number]) await call('PUT', '/issues/' + number + '/milestone', { milestoneId: second.id });
      const latest = await call('GET', suffix + '/management'), removed = await call('POST', suffix + '/delete', { expectedRevision: latest.revision, confirm: true, nonAtomic: true, confirmDetach: true }); assert.equal(removed.deleted, true);
      for (const number of [issue.number, issue2.number]) assert.equal((await fixture('/issues/' + number)).milestone, null); assert.deepEqual(await fixture('/git/refs'), refs); evidence.deletionDetachesBoth = true;
    });
    await step('cross-repository milestone and PR aliases are rejected without dispatch', async () => {
      const other = await service.create(owner, { name: 'foreign-original-metadata', description: '', visibility: 'private' }), foreign = (await adapter.request<any>(`/api/v1/repos/${other.owner}/${other.name}/milestones`, owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Foreign milestone' }) })).data;
      await fixture('/branches', 'POST', { new_branch_name: 'metadata-pr', old_branch_name: 'main' }); await fixture('/contents/metadata.txt', 'POST', { branch: 'metadata-pr', message: 'Synthetic PR', content: Buffer.from('fixture\n').toString('base64') }); const pr = await service.open(owner, repo, 'pulls', { title: 'Metadata PR alias', body: '', base: 'main', head: 'metadata-pr' }), n = writes.length;
      prRefs = await fixture('/git/refs');
      await call('PUT', p + '/milestone', { milestoneId: foreign.id }, 404);
      for (const suffix of ['assignees', 'milestone']) await call('GET', '/issues/' + pr.number + '/' + suffix, undefined, 404);
      await call('POST', '/issues/' + pr.number + '/assignees', { userId: owner.user.id }, 404); await call('PUT', '/issues/' + pr.number + '/milestone', { milestoneId: first.id }, 404); assert.equal(writes.length, n);
    });
    await step('archive query framing CSRF and logout gates preserve metadata', async () => {
      const n = writes.length; await call('GET', '/assignees?page=1', undefined, 400); await call('GET', p + '/assignees?limit=20', undefined, 400);
      const url = api + '/repos/' + repo.id + p + '/assignees'; assert.equal((await b.page.request.post(url, { data: { userId: owner.user.id } })).status(), 403);
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(url, { method, headers: { 'Content-Type': 'application/json' }, data: {} })).status(), 400);
      await fixture('', 'PATCH', { archived: true }); await call('POST', p + '/assignees', { userId: candidate.user.id }, 409); await call('PUT', p + '/milestone', { milestoneId: first.id }, 409); assert.equal(writes.length, n); await fixture('', 'PATCH', { archived: false });
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call('GET', p + '/assignees', undefined, 401);
    });
    await step('actual member removal hides reads while owner confirms content and remaining binding preservation', async () => {
      const active = await login(writer); await service.setMember(owner, repo, writer.user.login, null); await call('GET', '/assignees', undefined, 404, active); await call('GET', p + '/assignees', undefined, 404, active); await call('GET', p + '/milestone', undefined, 404, active);
      assert.deepEqual(ids((await call('GET', p + '/assignees', undefined, 200, a)).items), [owner.user.id]); const stored = await fixture(p); assert.equal(stored.title, issue.title); assert.equal(stored.body, issue.body); assert.equal(stored.state, issue.state); assert.deepEqual(stored.labels, issue.labels); evidence.originalContentPreserved = true;
    });
    // The PR fixture adds a branch; metadata operations themselves never dispatch Git writes.
    assert.deepEqual(await fixture('/git/refs'), prRefs); evidence.refsPreserved = true; assert.ok(writes.every(w => /\/assignees$|\/milestones(?:\/\d+)?$|\/issues\/\d+$/.test(w.path)));
    assert.ok(writes.filter(w => w.path.endsWith('/assignees')).every(w => JSON.stringify(w.fields) === '["assignees"]'));
    assert.ok(writes.filter(w => /\/issues\/\d+$/.test(w.path)).every(w => JSON.stringify(w.fields) === '["milestone"]'));
    completed = true;
  } finally {
    await browser.close(); await app.close();
    try {
      if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'issue_assignee.%' OR event LIKE 'issue_milestone.%' ORDER BY rowid").all() as { event: string; detail: string }[]; assert.equal(rows.filter(r => r.event.startsWith('issue_assignee.')).length, 7); assert.ok(rows.every(r => !/PRIVATE|Line one|Calendar|First original/.test(r.detail))); evidence.audit = rows; } finally { db.close(); } }
    } catch (error) { completed = false; throw error; } finally { writeFileSync(path.join(work, 'issue-assignees-portal.json'), JSON.stringify({ completed, checks, phase, evidence, productWrites: writes, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2)); }
  }
  return `Original Issue assignees and milestone contract real OAuth: ${checks.length} groups`;
}
