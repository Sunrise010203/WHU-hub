// Disposable real OAuth/native acceptance. No response mocks or production flags.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyIssueAdvancedLabelsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, checks: string[] = [], writes: any[] = [], evidence: Record<string, any> = {}, errors: string[] = [];
  let completed = false, phase = 'setup', trigger: undefined | (() => Promise<void>);
  const repo = await service.create(owner, { name: 'advanced-labels-acceptance', description: '', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`, api = origin + '/api/portal/v1/repos/' + repo.id;
  await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
  const native = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const refs = await native('/git/refs'), oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Advanced labels acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const dbPath = path.join(work, 'advanced-labels-security.sqlite');
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_LABELS_ENABLED: 'true', WEB_LABEL_LIFECYCLE_ENABLED: 'true', WEB_ISSUE_ADVANCED_LABELS_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)), method = init?.method || 'GET'; assert.equal(target.origin, new URL(adapter.config.giteaUrl).origin);
    const response = await fetch(url, init);
    if (target.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) {
      assert.ok(target.pathname.startsWith(root + '/labels') || target.pathname.startsWith(root + '/issues/')); assert.ok(['POST', 'PATCH', 'DELETE'].includes(method));
      writes.push({ path: target.pathname, method, keys: init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [], status: response.status });
      if (trigger) { const run = trigger; trigger = undefined; await run(); }
    }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location); assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, method: string, suffix: string, body?: unknown, status = 200) => {
    const r = await s.page.request.fetch(api + suffix, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }), timeout: 120000 }), text = await r.text();
    assert.equal(r.status(), status, text.slice(0, 500)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return text ? JSON.parse(text) : undefined;
  };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS advanced labels OAuth: ' + name); };
  const definition = (name: string, extra = {}) => ({ name, color: '00aabb', description: 'Synthetic description', exclusive: true, archived: false, confirm: true, nonAtomic: true, ...extra });
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), w = await login(writer), r = await login(reader);
    const create = async (name: string, extra = {}) => (await call(w, 'POST', '/labels/management', definition(name, extra), 201)).label;
    const get = (id: number, s = w, status = 200) => call(s, 'GET', `/labels/${id}/management`, undefined, status);
    const edit = async (id: number, name: string, extra = {}, status = 200, revision?: string) => call(w, 'PATCH', `/labels/${id}/management`, { ...definition(name, extra), expectedRevision: revision ?? (await get(id)).revision }, status);
    let one: any, two: any, ordinary: any, issue: any, second: any;
    const preview = (id: number, operation = 'add', status = 200) => call(w, 'POST', `/issues/${issue.number}/labels/preview`, { labelId: id, operation }, status);
    const apply = (p: any, status = 200, s = w) => call(s, 'POST', `/issues/${issue.number}/labels/apply`, { labelId: p.label.id, operation: p.operation, expectedRevision: p.revision, confirm: true, nonAtomic: true }, status);
    const ids = async () => (await native(`/issues/${issue.number}/labels`)).map((l: any) => l.id).sort((a: number, b: number) => a - b);
    await step('nonadmin writer creates full scoped and ordinary definitions with native stored flags', async () => {
      const description = ' \r\nSynthetic\tmultiline\n ';
      assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false); one = await create('stage/one', { description }); two = await create('stage/two', { description }); ordinary = await create('ordinary', { exclusive: false, description });
      for (const label of [one, two, ordinary]) { const stored = await native('/labels/' + label.id); assert.equal(stored.name, label.name); assert.equal(stored.exclusive, label.exclusive); assert.equal(stored.is_archived, false); assert.equal(stored.description, description); assert.equal(label.description, description); }
      evidence.multilineDefinitionsCreated = true;
      issue = await native('/issues', 'POST', { title: 'Synthetic issue', body: 'PRIVATE-UNCHANGED', labels: [one.id, ordinary.id] }); second = await native('/issues', 'POST', { title: 'Second issue', labels: [two.id] });
    });
    await step('preview explicitly lists exclusive detachment and one native POST replaces only that scope', async () => {
      const n = writes.length, p = await preview(two.id); assert.deepEqual(p.removedLabelIds, [one.id]); assert.deepEqual(p.resultingLabelIds, [two.id, ordinary.id]); assert.equal(writes.length, n);
      await apply(p); assert.equal(writes.length, n + 1); assert.equal(writes.at(-1).method, 'POST'); assert.deepEqual(writes.at(-1).keys, ['labels']); assert.deepEqual(await ids(), [two.id, ordinary.id]);
      const again = await preview(two.id); assert.deepEqual(again.removedLabelIds, []); await apply(again); assert.equal(writes.length, n + 1);
    });
    await step('archive-preserving edit, archived-add refusal and archived removal then explicit unarchive', async () => {
      await edit(two.id, 'stage/two', { archived: true, description: ' Edited\r\nmultiline\t ' }); await edit(two.id, 'stage/two-renamed', { archived: true, description: ' Edited\r\nmultiline\t ' }); assert.equal((await native('/labels/' + two.id)).is_archived, true); assert.equal((await native('/labels/' + two.id)).description, ' Edited\r\nmultiline\t '); evidence.multilineDefinitionEdited = true;
      const n = writes.length; await preview(two.id, 'add', 422); assert.equal(writes.length, n); await apply(await preview(two.id, 'remove')); assert.deepEqual(await ids(), [ordinary.id]);
      await edit(two.id, 'stage/two', { archived: false }); await apply(await preview(two.id)); assert.equal((await native('/labels/' + two.id)).is_archived, false);
    });
    await step('native colon and hierarchical scope semantics match previews without dropping other labels', async () => {
      const colon = await create('stage::three'), child = await create('stage/child/four');
      for (const label of [colon, child]) { const p = await preview(label.id); assert.deepEqual(p.removedLabelIds, []); await apply(p); }
      const p = await preview(one.id); assert.deepEqual(p.removedLabelIds, [two.id]); await apply(p); assert.deepEqual(await ids(), [one.id, ordinary.id, colon.id, child.id]); evidence.nativeScopeIds = await ids();
    });
    await step('stale previews, actor-bound replay, cross-repo provenance and old ordinary contract fail before writes', async () => {
      const p = await preview(two.id), revision = (await get(two.id)).revision, n = writes.length;
      await apply(p, 409, a); await native('/labels/' + two.id, 'PATCH', { name: 'stage/two-external', is_archived: false }); await apply(p, 409); await edit(two.id, 'ignored stale', {}, 409, revision);
      await call(w, 'GET', '/labels/' + one.id, undefined, 422); await call(w, 'POST', `/issues/${issue.number}/labels`, { labelId: one.id }, 422);
      const foreign = await service.create(owner, { name: 'advanced-labels-foreign', description: '', visibility: 'private' }), alien = (await adapter.request<any>(`/api/v1/repos/${foreign.owner}/${foreign.name}/labels`, owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'alien', color: '123abc' }) })).data;
      await get(alien.id, w, 404); assert.equal(writes.length, n);
    });
    await step('actual read-only, disabled Issue unit and archived repository reject management before dispatch', async () => {
      const s = await get(one.id), p = await preview(two.id), n = writes.length; await get(one.id, r, 403); await apply(p, 403, r);
      await native('', 'PATCH', { has_issues: false }); await get(one.id, w, 422); await edit(one.id, 'disabled', {}, 422, s.revision); await native('', 'PATCH', { has_issues: true });
      await native('', 'PATCH', { archived: true }); await get(one.id, w, 409); await native('', 'PATCH', { archived: false }); assert.equal(writes.length, n);
    });
    await step('applied binding followed by actual writer revocation is unknown and never retried or compensated', async () => {
      const p = await preview(two.id), n = writes.length; trigger = () => service.setMember(owner, repo, writer.user.login, null); const result = await apply(p, 503); assert.equal(result.error.code, 'ADVANCED_LABEL_WRITE_UNCERTAIN'); assert.equal(writes.length, n + 1); assert.ok((await ids()).includes(two.id)); await get(two.id, w, 404); await service.setMember(owner, repo, writer.user.login, 'write'); evidence.unknownBindingApplied = true;
    });
    await step('applied definition followed by Issue disablement is unknown and retained after read-only verification', async () => {
      const s = await get(one.id), n = writes.length; trigger = async () => { await native('', 'PATCH', { has_issues: false }); }; const result = await edit(one.id, 'stage/applied-unknown', {}, 503, s.revision); assert.equal(result.error.code, 'ADVANCED_LABEL_WRITE_UNCERTAIN'); assert.equal(writes.length, n + 1); assert.equal((await native('/labels/' + one.id)).name, 'stage/applied-unknown'); await native('', 'PATCH', { has_issues: true }); evidence.unknownDefinitionApplied = true;
    });
    await step('delete full definition detaches multiple Issue bindings and leaves content unrelated labels and refs intact', async () => {
      const snapshot = await get(two.id), n = writes.length; assert.ok((await native(`/issues/${second.number}/labels`)).some((l: any) => l.id === two.id));
      await call(w, 'POST', `/labels/${two.id}/management/delete`, { expectedRevision: snapshot.revision, confirm: true, nonAtomic: true, confirmDetach: true }); assert.equal(writes.length, n + 1); assert.equal(writes.at(-1).method, 'DELETE'); assert.ok(!(await ids()).includes(two.id)); assert.deepEqual(await native(`/issues/${second.number}/labels`), []);
      assert.equal((await native(`/issues/${issue.number}`)).body, 'PRIVATE-UNCHANGED'); assert.deepEqual(await native('/git/refs'), refs); evidence.preservedRefsAndBody = true;
    });
    await step('no-body HEAD, strict queries, CSRF and logout retain old list read behavior', async () => {
      const n = writes.length; assert.equal((await w.page.request.head(api + '/labels/' + one.id + '/management')).status(), 200);
      for (const method of ['GET', 'HEAD']) await call(w, method, `/labels/${one.id}/management`, {}, 400);
      await call(w, 'GET', `/labels/${one.id}/management?extra=1`, undefined, 400); assert.equal((await w.page.request.post(api + '/labels/management', { data: definition('blocked') })).status(), 403);
      await call(r, 'GET', '/labels?page=1'); assert.equal((await w.page.request.post(origin + '/auth/logout', { headers: w.headers })).status(), 200); await get(one.id, w, 401); assert.equal(writes.length, n); assert.deepEqual(errors, []);
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    try {
      if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'issue_label.advanced_%' ORDER BY rowid").all() as { event: string; detail: string }[]; assert.equal(rows.length, writes.length - 2); assert.ok(rows.every(r => !/PRIVATE|Synthetic|description|stage/.test(r.detail))); evidence.audit = rows; } finally { db.close(); } }
    } catch (e) { completed = false; throw e; }
    finally { writeFileSync(path.join(work, 'issue-advanced-labels-portal.json'), JSON.stringify({ completed, phase, checks, evidence, productWrites: writes, errors, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2)); }
  }
  return `Advanced labels real OAuth: ${checks.length} groups`;
}
