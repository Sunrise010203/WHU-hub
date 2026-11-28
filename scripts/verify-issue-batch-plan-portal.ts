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

export async function verifyIssueBatchPlanPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const f = await prepareIssueBatchFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/repos/' + f.repo.id + '/issues/batch-plan', numbers = f.issues.slice(0, 2).map(i => i.number);
  const checks: string[] = [], errors: string[] = [], writes: any[] = [], nativeApiRequests: any[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup', revokeAfterWrites = 0, editAfterRead = false;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Issue batch plan acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'issue-batch-plan-security.sqlite'), env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_BATCH_ENABLED: 'true', WEB_ISSUE_BATCH_PLAN_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin); const r = await fetch(url, init);
    if (u.pathname.startsWith('/api/')) nativeApiRequests.push({ method, path: u.pathname, status: r.status });
    if (u.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) {
      assert.ok(numbers.some(n => u.pathname === f.root + '/issues/' + n || u.pathname.startsWith(f.root + '/issues/' + n + '/')));
      const keys = init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [];
      if (method === 'PATCH') assert.ok(['body,title', 'state', 'milestone'].includes(keys.join(',')), keys.join(','));
      writes.push({ method, path: u.pathname, status: r.status, keys }); if (revokeAfterWrites && --revokeAfterWrites === 0) await service.setMember(owner, f.repo, member.user.login, null);
    }
    if (editAfterRead && method === 'GET' && u.pathname === f.root + '/issues/' + numbers[0] && r.status === 200) { editAfterRead = false; await f.send('/issues/' + numbers[0], 'PATCH', { body: 'Fixture actual concurrent body\r\n' }, 201); }
    return r;
  };
  let app = await createApp({ env, fetch: fetcher }); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, action: string, body: any, status = 200) => { const r = await s.page.request.post(api + route + action, { headers: s.headers, data: body }); assert.equal(r.status(), status, (await r.text()).slice(0, 250)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const step = async (name: string, fn: () => Promise<void>) => { phase = name; await fn(); checks.push(name); console.log('PASS Issue batch plan OAuth: ' + name); };
  const edits = () => [{ number: numbers[1], changes: [{ kind: 'content', title: ' Second explicit 测试 ', body: '' }, { kind: 'state', state: 'closed' }, { kind: 'label', action: 'add', id: f.label.id }, { kind: 'assignee', action: 'add', id: member.user.id }, { kind: 'milestone', id: f.milestone.id }] }, { number: numbers[0], changes: [{ kind: 'content', title: 'First explicit 测试', body: '## Explicit\r\n正文\r\n' }, { kind: 'state', state: 'closed' }] }];
  const confirmed = async (s: Awaited<ReturnType<typeof login>>, selected: any = edits()) => ({ edits: selected, expectedRevision: (await call(s, '/preview', { edits: selected })).revision, confirm: true, nonAtomic: true });
  const stableIssue = (raw: any) => ({ ...raw, user: { id: raw.user.id, login: raw.user.login }, assignee: raw.assignee === null ? null : { id: raw.assignee.id, login: raw.assignee.login }, assignees: raw.assignees === null ? null : raw.assignees.map((u: any) => ({ id: u.id, login: u.login })) });
  const stablePull = (raw: any) => ({ id: raw.id, number: raw.number, title: raw.title, body: raw.body, state: raw.state, merged: raw.merged, head: [raw.head.repo.id, raw.head.ref, raw.head.sha], base: [raw.base.repo.id, raw.base.ref, raw.base.sha] });
  const refs = await f.send('/git/refs'), unselected = await f.send('/issues/' + f.issues[2].number), pull = stablePull(await f.send('/pulls/' + f.pull.number));
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); let a = await login(owner), b = await login(member);
    await step('exact four-scope ordinary writer has actor-bound plan while read member and real PR alias are denied before writes', async () => {
      assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, false); await service.setMember(owner, f.repo, member.user.login, 'read'); await call(b, '/preview', { edits: edits() }, 403); await call(b, '/apply', { edits: edits(), expectedRevision: 'a'.repeat(64), confirm: true, nonAtomic: true }, 403); await service.setMember(owner, f.repo, member.user.login, 'write');
      const v = await confirmed(a); await call(b, '/apply', v, 409); await call(b, '/preview', { edits: [{ number: f.pull.number, changes: [{ kind: 'content', body: '' }] }] }, 404); assert.equal(writes.length, 0); evidence.realReadAndPullDenied = true;
    });
    await step('writer applies seven ordered content and metadata steps across distinct Issues preserving exact empty and Unicode CRLF bodies and unrelated bindings', async () => {
      const p = await call(b, '/preview', { edits: edits() }); assert.deepEqual(p.items.map((r: any) => r.number), [...numbers].reverse()); const r = await call(b, '/apply', await confirmed(b)); assert.equal(writes.length, 7); assert.equal(r.results.length, 7); assert.ok(r.results.every((s: any) => s.status === 'changed')); assert.ok(r.snapshot.items.every((i: any) => i.changes.every((s: any) => !s.willChange)));
      const first = await f.send('/issues/' + numbers[0]), second = await f.send('/issues/' + numbers[1]); assert.equal(first.title, 'First explicit 测试'); assert.equal(first.body, '## Explicit\r\n正文\r\n'); assert.equal(second.title, 'Second explicit 测试'); assert.equal(second.body, ''); assert.equal(second.state, 'closed'); assert.equal(second.milestone.id, f.milestone.id); assert.deepEqual(new Set(second.labels.map((l: any) => l.id)), new Set([f.keep.id, f.label.id])); assert.deepEqual(new Set(second.assignees.map((u: any) => u.id)), new Set([owner.user.id, member.user.id])); assert.equal(first.milestone, null); evidence.explicitBodies = [first.body, second.body]; evidence.sevenStepOrder = writes.slice();
    });
    await step('all-noop rejects and mixed existing bindings skip; explicit removals compose without replacing preserved metadata', async () => {
      let n = writes.length; await call(b, '/apply', await confirmed(b), 422); assert.equal(writes.length, n);
      const selected = [{ number: numbers[1], changes: [{ kind: 'content', title: 'Second explicit 测试', body: '' }, { kind: 'label', action: 'remove', id: f.label.id }, { kind: 'assignee', action: 'remove', id: member.user.id }, { kind: 'milestone', id: null }] }], r = await call(b, '/apply', await confirmed(b, selected)); assert.deepEqual(r.results.map((s: any) => s.status), ['unchanged', 'changed', 'changed', 'changed']); assert.equal(writes.length, n + 3); const stored = await f.send('/issues/' + numbers[1]); assert.deepEqual(stored.labels.map((l: any) => l.id), [f.keep.id]); assert.deepEqual(stored.assignees.map((u: any) => u.id), [owner.user.id]); evidence.realRemovalAndNoop = true;
    });
    await step('actual Issue200 followed by concurrent body edit invalidates the whole plan without returning private partial content', async () => {
      const n = writes.length; editAfterRead = true; const r = await call(b, '/preview', { edits: edits() }, 409); assert.equal(r.error.code, 'ISSUE_BATCH_CHANGED'); assert.ok(!JSON.stringify(r).includes('Fixture actual')); assert.equal(writes.length, n); evidence.actualConcurrentEdit = true;
    });
    await step('strict confirmation content provenance query CSRF Origin HEAD archive and Issue unit guard the whole selection', async () => {
      const n = writes.length, v = await confirmed(b); for (const extra of [{ confirm: false }, { nonAtomic: false }, { labels: [] }]) await call(b, '/apply', { ...v, ...extra }, 400); await call(b, '/apply?force=true', v, 400);
      assert.equal((await b.page.request.post(api + route + '/apply', { data: v })).status(), 403); assert.equal((await b.page.request.post(api + route + '/apply', { headers: { ...b.headers, Origin: 'https://evil.invalid' }, data: v })).status(), 403); assert.equal((await b.page.request.head(api + route + '/preview', { headers: b.headers })).status(), 404);
      await f.send('', 'PATCH', { archived: true }); await call(b, '/preview', { edits: edits() }, 409); await f.send('', 'PATCH', { archived: false }); await f.send('', 'PATCH', { has_issues: false }); await call(b, '/preview', { edits: edits() }, 422); await f.send('', 'PATCH', { has_issues: true }); assert.equal(writes.length, n); evidence.strictGuards = true;
    });
    for (const count of [1, 7]) await step(`actual successful step ${count} followed by revocation returns unknown with applied prefix and stops all later dispatch without compensation`, async () => {
      // Reset only disposable fixtures for separate scenarios, never product recovery.
      for (const original of f.issues.slice(0, 2)) { await f.send('/issues/' + original.number, 'PATCH', { title: original.title, body: original.body, state: 'open', milestone: 0 }, 201); await f.send('/issues/' + original.number + '/labels/' + f.label.id, 'DELETE', undefined, 204); await f.send('/issues/' + original.number + '/assignees', 'DELETE', { assignees: [member.user.login] }, 200); }
      const n = writes.length, v = await confirmed(b); revokeAfterWrites = count; const r = await call(b, '/apply', v, 503); assert.equal(r.error.code, 'ISSUE_BATCH_UNCERTAIN'); assert.deepEqual(Object.keys(r), ['error']); assert.equal(writes.length, n + count); const first = await f.send('/issues/' + numbers[0]), second = await f.send('/issues/' + numbers[1]); assert.equal(second.body, ''); assert.equal(first.body, count === 1 ? f.issues[0].body : '## Explicit\r\n正文\r\n'); assert.equal(second.state, count === 1 ? 'open' : 'closed'); assert.equal(first.state, count === 1 ? 'open' : 'closed'); await call(b, '/preview', { edits: edits() }, 404); await service.setMember(owner, f.repo, member.user.login, 'write'); evidence['actualRevocationAfterStep' + count] = { productWrites: count, firstBody: first.body, secondBody: second.body, states: [first.state, second.state], noCompensation: true };
    });
    await step('restart rederives actual native values and disabled plan does not alter the existing single-change batch API', async () => {
      const before = await call(b, '/preview', { edits: edits() }), n = writes.length; await app.close(); app = await createApp({ env: { ...env, WEB_ISSUE_BATCH_PLAN_ENABLED: 'false' }, fetch: fetcher }); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); a = await login(owner); await call(a, '/preview', { edits: edits() }, 503);
      const old = await a.page.request.post(api + '/repos/' + f.repo.id + '/issues/batch/preview', { headers: a.headers, data: { numbers, change: { kind: 'state', state: 'open' } } }); assert.equal(old.status(), 200); assert.deepEqual(Object.keys(await old.json()).sort(), ['change', 'complete', 'items', 'nonAtomic', 'revision', 'target']);
      await app.close(); app = await createApp({ env, fetch: fetcher }); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); b = await login(member); const after = await call(b, '/preview', { edits: edits() }); assert.deepEqual(after.items, before.items); assert.equal(writes.length, n); evidence.restartAndDisabled = true;
    });
    await step('logout denies old session and unselected ordinary Issue PR identities content branches and all refs remain intact', async () => {
      const n = writes.length; await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, '/preview', { edits: edits() }, 403); assert.equal(writes.length, n); assert.deepEqual(stableIssue(await f.send('/issues/' + unselected.number)), stableIssue(unselected)); assert.deepEqual(stablePull(await f.send('/pulls/' + f.pull.number)), pull); assert.deepEqual(await f.send('/git/refs'), refs); assert.deepEqual(errors, []); evidence.unselectedAndRefsPreserved = true;
    });
    completed = true;
  } finally {
    await browser.close(); await app.close(); if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'issue_batch_plan.%' ORDER BY id").all(); assert.ok(rows.length); assert.ok(rows.every(r => /^(?:issues:\d+(?:,\d+)*|issue:\d+:(?:content|state|label|assignee|milestone):\d+):non-atomic$/.test(String(r.detail)))); evidence.idOnlyAudit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'issue-batch-plan-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, productNativeWrites: writes, nativeApiRequests, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, fixtureNativeRevocation: true, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Issue batch plan real OAuth: ${checks.length} groups`;
}
