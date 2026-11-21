// Real OAuth for milestone lifecycle guards and capability-proven state-only preservation.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyMilestoneGuardsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, passwords: Map<string, string>, work: string, expectUnsupported = false) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], writes: any[] = [], evidence: Record<string, any> = {}; let trigger: undefined | (() => Promise<void>), beforeState: undefined | (() => Promise<void>), completed = false, phase = 'startup';
  const observed: typeof fetch = async (url, init) => { const p = new URL(String(url)).pathname, method = init?.method || 'GET', fields = init?.body && method === 'PATCH' ? Object.keys(JSON.parse(String(init.body))).sort() : []; if (beforeState && /\/milestones\/\d+$/.test(p) && JSON.stringify(fields) === '["state"]') { const run = beforeState; beforeState = undefined; await run(); } const r = await fetch(url, init); if (p.startsWith('/api/v1/') && method !== 'GET') { writes.push({ path: p, method, fields: init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [], status: r.status }); if (trigger && method === 'PATCH' && /\/milestones\/\d+$/.test(p)) { const run = trigger; trigger = undefined; await run(); } } return r; };
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Milestone lifecycle guard acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'milestone-guard-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_MILESTONES_ENABLED: 'true', WEB_MILESTONE_LIFECYCLE_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: observed });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (name: string, fn: () => Promise<void>) => { phase = name; await fn(); checks.push(name); console.log('PASS milestone guards OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(writer), repo = await service.create(owner, { name: 'milestone-guards-oauth', description: '', visibility: 'private' }), root = '/api/v1/repos/' + repo.owner + '/' + repo.name;
    const fixture = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
    await service.setMember(owner, repo, writer.user.login, 'write'); const milestone = await fixture('/milestones', 'POST', { title: 'Original milestone', description: 'Original description', due_on: '2028-01-02T03:04:05Z' }), issue = await fixture('/issues', 'POST', { title: 'Synthetic milestone binding', body: 'PRIVATE-ISSUE', milestone: milestone.id }), refs = await fixture('/git/refs');
    const suffix = '/repos/' + repo.id + '/milestones/' + milestone.id, url = api + suffix + '/management';
    const get = async (s = b, status = 200) => { const r = await s.page.request.get(url, { timeout: 120000 }); const text = await r.text(); assert.equal(r.status(), status, text.slice(0, 200)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return JSON.parse(text); };
    const edit = async (title: string, dueDate: string | null = '2028-06-07', status = 200, expected?: string) => { const snapshot = expected ?? (await get()).revision, r = await b.page.request.patch(url, { timeout: 120000, headers: b.headers, data: { expectedRevision: snapshot, title, description: 'New\n\tdescription', dueDate, confirm: true, nonAtomic: true } }); const text = await r.text(); assert.equal(r.status(), status, text.slice(0, 200)); return JSON.parse(text); };
    const state = async (state: string, status = 200) => { const r = await b.page.request.patch(api + suffix, { headers: b.headers, data: { state } }); const text = await r.text(); assert.equal(r.status(), status, text.slice(0, 400)); return JSON.parse(text); };
    if (expectUnsupported) {
      await step('unproven old native refuses state without dispatch fallback or deadline change', async () => {
        const before = await fixture('/milestones/' + milestone.id);
        for (const target of ['closed', 'open']) assert.equal((await state(target, 422)).error.code, 'MILESTONE_STATE_UNSUPPORTED');
        assert.deepEqual(await fixture('/milestones/' + milestone.id), before); assert.equal(writes.length, 0); assert.deepEqual(await fixture('/git/refs'), refs); assert.deepEqual(errors, []);
        evidence.unprovenNativeRefused = true;
      });
      completed = true; return 'Milestone state unsupported old native real OAuth: 1 group';
    }
    await step('state-only native partial updates retain arbitrary created timestamp without end-of-day normalization', async () => {
      const before = await fixture('/milestones/' + milestone.id); assert.ok(before.due_on); assert.notEqual(before.due_on.slice(11, 19), '23:59:59');
      evidence.arbitraryDeadline = before.due_on;
      for (const target of ['closed', 'open']) { await state(target); const stored = await fixture('/milestones/' + milestone.id); assert.equal(stored.due_on, before.due_on); assert.equal(stored.state, target); }
    });
    await step('nonowner writer edits and clears calendar deadline preserving Issue binding and counters', async () => {
      const s = await get(); assert.equal(s.milestone.openIssues, 1); assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false);
      const changed = await edit('Writer edit'); assert.equal(changed.milestone.title, 'Writer edit'); assert.equal(changed.milestone.dueDate, '2028-06-07'); assert.equal(changed.milestone.openIssues, 1); const cleared = await edit('Writer clear', null); assert.equal(cleared.milestone.dueOn, null); assert.equal((await fixture('/issues/' + issue.number)).milestone.id, milestone.id);
    });
    await step('old state-only close and reopen preserve null or canonical native deadline and six-field response', async () => {
      for (const due_on of [null, '2028-06-07T00:00:00Z']) {
        await fixture('/milestones/' + milestone.id, 'PATCH', { due_on });
        const before = await fixture('/milestones/' + milestone.id); if (due_on === null) assert.equal(before.due_on, null); else assert.ok(before.due_on);
        const deadlineEvidence = { before: before.due_on, observed: [] as { state: string; dueOn: string | null }[] }; (evidence.stateDeadlines ??= []).push(deadlineEvidence);
        for (const target of ['closed', 'open']) {
          const returned = await state(target), stored = await fixture('/milestones/' + milestone.id); deadlineEvidence.observed.push({ state: target, dueOn: stored.due_on });
          assert.equal(stored.due_on, before.due_on); assert.equal(stored.state, target); assert.equal(stored.title, before.title); assert.equal(stored.description, before.description);
          assert.equal(stored.open_issues, before.open_issues); assert.equal(stored.closed_issues, before.closed_issues);
          assert.deepEqual(Object.keys(returned).sort(), ['closedIssues', 'description', 'id', 'openIssues', 'state', 'title']);
        }
      }
      assert.equal((await fixture('/issues/' + issue.number)).milestone.id, milestone.id);
    });
    await step('actual deadline and description edit after final preflight is retained by state-only dispatch and reported unknown', async () => {
      const n = writes.length; beforeState = async () => { await fixture('/milestones/' + milestone.id, 'PATCH', { due_on: '2029-07-08T00:00:00Z', description: 'Concurrent native description' }); };
      const result = await state('closed', 503), stored = await fixture('/milestones/' + milestone.id); assert.equal(result.error.code, 'MILESTONE_STATE_UNCERTAIN'); assert.equal(writes.length, n + 1); assert.equal(stored.state, 'closed'); assert.equal(stored.due_on.slice(0, 10), '2029-07-08'); assert.equal(stored.description, 'Concurrent native description'); evidence.concurrentFieldsPreserved = true;
    });
    await step('state applied before actual writer downgrade is unknown without retry or deadline restoration', async () => {
      const n = writes.length, before = await fixture('/milestones/' + milestone.id); trigger = async () => { await service.setMember(owner, repo, writer.user.login, 'read'); };
      const result = await state('open', 503); assert.equal(result.error.code, 'MILESTONE_STATE_UNCERTAIN'); assert.equal(writes.length, n + 1); await get(b, 403); const stored = await fixture('/milestones/' + milestone.id); assert.equal(stored.state, 'open'); assert.equal(stored.due_on, before.due_on); await service.setMember(owner, repo, writer.user.login, 'write'); evidence.unknownStateApplied = true;
    });
    await step('closed milestone editing and old state-only PATCH retain their existing independent contracts', async () => {
      await fixture('/milestones/' + milestone.id, 'PATCH', { state: 'closed' }); assert.equal((await edit('Closed milestone edit')).milestone.state, 'closed');
      const r = await b.page.request.patch(api + suffix, { headers: b.headers, data: { state: 'open' } }); assert.equal(r.status(), 200); assert.equal((await r.json()).state, 'open'); assert.equal((await b.page.request.patch(api + suffix, { headers: b.headers, data: { title: 'not a state' } })).status(), 400);
    });
    await step('real Issue unit disablement blocks management reads edits and existing deletion route without dispatch', async () => {
      const revision = (await get()).revision, n = writes.length; await fixture('', 'PATCH', { has_issues: false }); await get(b, 422); await edit('Blocked edit', null, 422, revision);
      const r = await b.page.request.post(api + suffix + '/delete', { headers: b.headers, data: { expectedRevision: revision, confirm: true, nonAtomic: true, confirmDetach: true } }); assert.equal(r.status(), 422); assert.equal(writes.length, n); await fixture('', 'PATCH', { has_issues: true }); evidence.unitRefusedBeforeDispatch = true;
    });
    await step('native200 followed by actual Issue unit disablement is unknown with the edit retained and no retry or compensation', async () => {
      const n = writes.length; trigger = async () => { await fixture('', 'PATCH', { has_issues: false }); }; const r = await edit('Applied before unit disabled', null, 503); assert.equal(r.error.code, 'MILESTONE_WRITE_UNCERTAIN'); assert.equal(writes.length, n + 1); assert.equal(writes.at(-1).status, 200); assert.equal((await fixture('/milestones/' + milestone.id)).title, 'Applied before unit disabled'); await fixture('', 'PATCH', { has_issues: true }); evidence.unitUnknownApplied = true;
    });
    await step('native200 followed by writer downgrade is unknown and actual revocation hides later snapshots', async () => {
      const n = writes.length; trigger = async () => { await service.setMember(owner, repo, writer.user.login, 'read'); }; const r = await edit('Applied before writer downgrade', null, 503); assert.equal(r.error.code, 'MILESTONE_WRITE_UNCERTAIN'); assert.equal(writes.length, n + 1); await get(b, 403); assert.equal((await get(a)).milestone.title, 'Applied before writer downgrade');
      await service.setMember(owner, repo, writer.user.login, null); await get(b, 404); await service.setMember(owner, repo, writer.user.login, 'write'); evidence.writerUnknownApplied = true;
    });
    await step('HEAD body query CSRF and logout checks do not change old response shape or submit drafts', async () => {
      const s = await get(), body = { expectedRevision: s.revision, title: 'Unauthorized', description: '', dueDate: null, nonAtomic: true, confirm: true }, h = await b.page.request.head(url); assert.equal(h.status(), 200); assert.equal(await h.text(), '');
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(url, { method, headers: { ...b.headers, 'Content-Type': 'application/json' }, data: {} })).status(), 400);
      assert.equal((await b.page.request.get(url + '?extra=1')).status(), 400); assert.equal((await b.page.request.patch(url, { data: body })).status(), 403); await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await get(b, 401); await get(a);
      assert.equal(writes.length, 14); assert.ok(writes.every(w => w.method === 'PATCH' && w.path === root + '/milestones/' + milestone.id && w.status === 200 && (JSON.stringify(w.fields) === JSON.stringify(['description', 'due_on', 'title']) || JSON.stringify(w.fields) === JSON.stringify(['state'])))); assert.deepEqual(errors, []);
    });
    assert.deepEqual(await fixture('/git/refs'), refs); evidence.refsPreserved = true; assert.equal((await fixture('/issues/' + issue.number)).body, 'PRIVATE-ISSUE'); completed = true;
  } finally {
    await browser.close(); await app.close(); try { if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'issue_milestone.%' ORDER BY rowid").all() as { event: string; detail: string }[]; assert.equal(rows.filter(r => r.event === 'issue_milestone.edited').length, expectUnsupported ? 0 : 3); assert.equal(rows.filter(r => r.event === 'issue_milestone.state').length, expectUnsupported ? 0 : 7); assert.ok(rows.every(r => !/description|Applied|Writer|Original|PRIVATE/.test(r.detail))); evidence.audit = rows; } finally { db.close(); } } } catch (error) { completed = false; throw error; } finally { writeFileSync(path.join(work, 'milestone-guards-portal.json'), JSON.stringify({ completed, checks, phase, evidence, errors, productWrites: writes, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, seededBusinessRows: false, nativeCapability: expectUnsupported ? null : 'X-Gitea-Milestone-State-Only: preserve-v1', expectUnsupported, newUi: false, productionEnabled: false }, null, 2)); }
  }
  return `Milestone lifecycle guards real OAuth: ${checks.length} groups`;
}
