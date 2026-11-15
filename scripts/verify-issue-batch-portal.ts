import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueBatchFixture } from './verify-issue-batch-gate';

export async function verifyIssueBatchPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueBatchFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/issues/batch', numbers = f.issues.slice(0, 2).map(i => i.number);
  const checks: string[] = [], errors: string[] = [], writes: any[] = [], nativeApiRequests: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', revokeAfterWrites = 0, editAfterRead = false;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Issue batch acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'issue-batch-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_BATCH_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin); const r = await fetch(url, init);
    if (u.pathname.startsWith('/api/')) nativeApiRequests.push({ method, path: u.pathname, status: r.status });
    if (u.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) {
      assert.ok(numbers.some(n => u.pathname === f.root + '/issues/' + n || u.pathname.startsWith(f.root + '/issues/' + n + '/')));
      writes.push({ method, path: u.pathname, status: r.status, keys: init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [] });
      if (revokeAfterWrites && --revokeAfterWrites === 0) await service.setMember(owner, f.repo, member.user.login, null);
    }
    if (editAfterRead && method === 'GET' && u.pathname === f.root + '/issues/' + numbers[0] && r.status === 200) {
      editAfterRead = false; await f.send('/issues/' + numbers[0], 'PATCH', { body: 'Fixture actual body edit\r\n' }, 201);
    }
    return r;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, action: string, body: any, status = 200) => { const r = await s.page.request.post(api + route + action, { headers: s.headers, data: body }); assert.equal(r.status(), status, (await r.text()).slice(0, 250)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const step = async (name: string, fn: () => Promise<void>) => { phase = name; await fn(); checks.push(name); console.log('PASS Issue batch OAuth: ' + name); };
  // Login changes native embedded account profile fields, not the unselected Issue.
  const stableIssue = (raw: any) => ({ ...raw, user: { id: raw.user.id, login: raw.user.login }, assignee: raw.assignee === null ? null : { id: raw.assignee.id, login: raw.assignee.login }, assignees: raw.assignees === null ? null : raw.assignees.map((u: any) => ({ id: u.id, login: u.login })) });
  const close = { kind: 'state', state: 'closed' }, refs = await f.send('/git/refs'), unselected = await f.send('/issues/' + f.issues[2].number);
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    const confirmed = async (change = close, selected = numbers) => { const p = await call(b, '/preview', { numbers: selected, change }); return { numbers: selected, change, expectedRevision: p.revision, confirm: true, nonAtomic: true }; };
    await step('real four-scope read member cannot preview or apply; current writer has actor-bound selection and old metadata remains disabled', async () => {
      await service.setMember(owner, f.repo, member.user.login, 'read'); await call(b, '/preview', { numbers, change: close }, 403); await call(b, '/apply', { numbers, change: close, expectedRevision: 'a'.repeat(64), confirm: true, nonAtomic: true }, 403);
      await service.setMember(owner, f.repo, member.user.login, 'write'); const p = await call(a, '/preview', { numbers, change: close }), q = await call(b, '/preview', { numbers, change: close }); assert.notEqual(p.revision, q.revision); assert.deepEqual(q.items.map((r: any) => r.number), numbers);
      await call(b, '/apply', { numbers, change: close, expectedRevision: p.revision, confirm: true, nonAtomic: true }, 409); assert.equal((await b.page.request.get(api + '/repos/' + f.repo.id + '/labels', { headers: b.headers })).status(), 503); assert.equal(writes.length, 0); evidence.realReadDenied = true;
      await call(b, '/preview', { numbers: [numbers[0], f.pull.number], change: close }, 404); assert.equal(writes.length, 0); evidence.realPullAliasDenied = true;
    });
    await step('ordinary writer explicitly applies all eight state label assignee and milestone variants in selected order preserving other bindings and the third Issue', async () => {
      const changes = [close, { kind: 'state', state: 'open' }, { kind: 'label', action: 'add', id: f.label.id }, { kind: 'label', action: 'remove', id: f.label.id }, { kind: 'assignee', action: 'add', id: member.user.id }, { kind: 'assignee', action: 'remove', id: member.user.id }, { kind: 'milestone', id: f.milestone.id }, { kind: 'milestone', id: null }];
      evidence.operations = [];
      for (const change of changes) {
        const selected = [...numbers].reverse(), n = writes.length, v = await confirmed(change as any, selected), result = await call(b, '/apply', v); assert.deepEqual(result.results, selected.map(number => ({ number, status: 'changed' }))); assert.equal(writes.length, n + 2); assert.ok(result.snapshot.items.every((r: any) => !r.willChange));
        for (const original of f.issues.slice(0, 2)) { const row = await f.send('/issues/' + original.number); assert.equal(row.title, original.title); assert.equal(row.body, original.body); assert.ok(row.labels.some((l: any) => l.id === f.keep.id)); assert.ok(row.assignees.some((u: any) => u.id === owner.user.id)); }
        assert.deepEqual(stableIssue(await f.send('/issues/' + unselected.number)), stableIssue(unselected)); evidence.operations.push({ change, nativeWrites: 2, result: result.results });
      }
      assert.equal(writes.length, 16); evidence.allVariantsApplied = true;
    });
    await step('actual repository visibility change between preview and apply invalidates confirmation before any write', async () => {
      const v = await confirmed(), n = writes.length; await f.send('', 'PATCH', { private: false });
      await call(b, '/apply', v, 409); assert.equal(writes.length, n); await f.send('', 'PATCH', { private: true }); evidence.actualVisibilityChange = true;
    });
    await step('mixed no-op is skipped and all-noop rejects without redispatch; strict query confirmation CSRF and method contracts hold', async () => {
      const n = writes.length; await call(b, '/apply', await confirmed({ kind: 'state', state: 'open' }), 422); assert.equal(writes.length, n);
      await f.send('/issues/' + numbers[0], 'PATCH', { state: 'closed' }, 201); const result = await call(b, '/apply', await confirmed()); assert.deepEqual(result.results, [{ number: numbers[0], status: 'unchanged' }, { number: numbers[1], status: 'changed' }]); assert.equal(writes.length, n + 1);
      const v = await confirmed({ kind: 'state', state: 'open' }); await call(b, '/apply', { ...v, confirm: false }, 400); await call(b, '/apply?force=true', v, 400); assert.equal((await b.page.request.post(api + route + '/apply', { data: v })).status(), 403); assert.equal((await b.page.request.get(api + route + '/preview', { headers: b.headers })).status(), 404); evidence.realNoopAndStrictHttp = true;
    });
    await step('real Issue200 followed by actual fixture body edit invalidates whole selection with409 and no product writes', async () => {
      const n = writes.length; editAfterRead = true; const r = await call(b, '/preview', { numbers, change: close }, 409); assert.equal(r.error.code, 'ISSUE_BATCH_CHANGED'); assert.ok(!JSON.stringify(r).includes('Fixture actual')); assert.equal(writes.length, n); await call(b, '/preview', { numbers, change: close }); evidence.realConcurrentEdit = true;
    });
    await step('actual archive and disabled Issue unit block even no-op selections before dispatch', async () => {
      const n = writes.length; await f.send('', 'PATCH', { archived: true }); await call(b, '/preview', { numbers, change: close }, 409); await f.send('', 'PATCH', { archived: false }); await f.send('', 'PATCH', { has_issues: false }); await call(b, '/preview', { numbers, change: close }, 422); await f.send('', 'PATCH', { has_issues: true }); assert.equal(writes.length, n); evidence.actualUnitAndArchive = true;
    });
    // Fixture resets separate independent scenarios; the product never compensates an uncertain batch.
    for (const count of [1, 2]) await step(`real native successful write ${count} followed by revocation returns503 with applied prefix retained and no retry or compensation`, async () => {
      for (const number of numbers) await f.send('/issues/' + number, 'PATCH', { state: 'open' }, 201);
      const v = await confirmed(), n = writes.length; revokeAfterWrites = count; const r = await call(b, '/apply', v, 503); assert.equal(r.error.code, 'ISSUE_BATCH_UNCERTAIN'); assert.equal(writes.length, n + count); assert.ok(!JSON.stringify(r).includes('Selected fixture'));
      const stored = []; for (const number of numbers) stored.push((await f.send('/issues/' + number)).state); assert.deepEqual(stored, count === 1 ? ['closed', 'open'] : ['closed', 'closed']); await call(b, '/preview', { numbers, change: close }, 404); await call(a, '/preview', { numbers, change: close });
      evidence['realRevocationAfterWrite' + count] = { stored, productWrites: count, nativeStatuses: writes.slice(n).map(w => w.status), noCompensation: true }; await service.setMember(owner, f.repo, member.user.login, 'write');
    });
    await step('actual logout denies future access; original unselected Issue and Git refs remain unchanged', async () => {
      const n = writes.length; await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, '/preview', { numbers, change: close }, 403); await call(a, '/preview', { numbers, change: close }); assert.equal(writes.length, n); assert.deepEqual(await f.send('/git/refs'), refs); assert.deepEqual(stableIssue(await f.send('/issues/' + unselected.number)), stableIssue(unselected)); assert.deepEqual(errors, []); evidence.unselectedAndRefsPreserved = true;
    });
    completed = true;
  } finally {
    await browser.close(); await app.close(); if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'issue_batch.%' ORDER BY id").all(); assert.ok(rows.length); assert.ok(rows.every(r => /^(?:issues:\d+(?:,\d+)*|issue:\d+:(?:state|label|assignee|milestone)):non-atomic$/.test(String(r.detail)))); evidence.idOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'issue-batch-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, productNativeWrites: writes, nativeApiRequests, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, fixtureNativeRevocation: true, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Issue batch real OAuth: ${checks.length} groups`;
}
