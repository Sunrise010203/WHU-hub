// Disposable fictional fixtures only; never attach to an existing instance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { OrganizationLabels } from '../server/organization-labels';

export async function verifyOrganizationLabelGovernancePortal(adapter: GiteaAdapter, owner: Identity, member: Identity, outside: Identity, fixture: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, checks: string[] = [], requests: any[] = [], writes: any[] = [], evidence: any = {}, errors: string[] = [];
  let completed = false, phase = 'setup', trigger: undefined | (() => Promise<void>), lastOAuthToken = '';
  const native = async (url: string, method = 'GET', body?: unknown, status = 200) => {
    const r = await adapter.request<any>(url, fixture, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
    assert.equal(r.status, status); return r.data;
  };
  const org = 'governed-labels', foreign = 'foreign-governed-labels', orgRoot = '/api/v1/orgs/' + org;
  await native('/api/v1/orgs', 'POST', { username: org, visibility: 'private' }, 201);
  await native('/api/v1/orgs', 'POST', { username: foreign, visibility: 'private' }, 201);
  const owners = (await native(orgRoot + '/teams')).find((t: any) => t.name === 'Owners'); assert.ok(owners);
  const team = await native(orgRoot + '/teams', 'POST', { name: 'writers', permission: 'write', units: ['repo.code', 'repo.issues'], includes_all_repositories: true }, 201);
  const membership = (teamId: number, user: Identity, method = 'PUT') => native(`/api/v1/teams/${teamId}/members/${user.user.login}`, method, undefined, 204);
  await membership(owners.id, owner); await membership(team.id, owner); await membership(team.id, member);
  const repo = await native(orgRoot + '/repos', 'POST', { name: 'one', private: true, auto_init: true }, 201);
  const sibling = await native(orgRoot + '/repos', 'POST', { name: 'two', private: true, auto_init: true }, 201);
  const root = `/api/v1/repos/${org}/one`, second = `/api/v1/repos/${org}/two`;
  const collab = (method: string, permission = 'read') => native(root + '/collaborators/' + outside.user.login, method, method === 'PUT' ? { permission } : undefined, 204);
  await collab('PUT');
  const local = await native(root + '/labels', 'POST', { name: 'local', color: 'aabbcc' }, 201);
  const foreignLabel = await native(`/api/v1/orgs/${foreign}/labels`, 'POST', { name: 'foreign', color: 'aabbcc' }, 201);
  for (let n = 0; n < 21; n++) await native(orgRoot + '/labels', 'POST', { name: 'filler-' + n, color: 'aabbcc' }, 201);
  const issue = await native(root + '/issues', 'POST', { title: 'Synthetic first', body: 'PRIVATE-UNCHANGED', labels: [local.id] }, 201);
  const other = await native(second + '/issues', 'POST', { title: 'Synthetic second', body: 'PRIVATE-UNCHANGED' }, 201);
  const refs = await native(root + '/git/refs'), refs2 = await native(second + '/git/refs');
  const oauth = await native('/api/v1/user/applications/oauth2', 'POST', { name: 'Organization label governance acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }, 201);
  const dbPath = path.join(work, 'organization-label-governance-security.sqlite');
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ORGANIZATION_READ_ENABLED: 'true', WEB_ISSUE_LABELS_ENABLED: 'true', WEB_ISSUE_ADVANCED_LABELS_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') };
  const trackedFetch: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; assert.equal(u.origin, new URL(adapter.config.giteaUrl).origin);
    const response = await fetch(url, init);
    if (u.pathname === '/login/oauth/access_token' && response.status === 200) lastOAuthToken = (await response.clone().json()).access_token;
    if (u.pathname.startsWith('/api/')) {
      requests.push({ path: u.pathname + u.search, method, status: response.status });
      if (!['GET', 'HEAD'].includes(method)) {
        assert.ok(u.pathname.startsWith(orgRoot + '/labels') || u.pathname.startsWith(root + '/issues/') || u.pathname.startsWith(second + '/issues/'));
        writes.push({ path: u.pathname, method, status: response.status, keys: init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [] });
        if (trigger) { const run = trigger; trigger = undefined; await run(); }
      }
    }
    return response;
  };
  let app = await createApp({ env, fetch: trackedFetch, staticRoot: false });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity, management: boolean) => {
    const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(30000); page.on('pageerror', e => errors.push(e.message));
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location); assert.equal(start.status(), 302);
    assert.deepEqual(target.searchParams.get('scope')!.split(' '), OAUTH_SCOPES.map(s => s === 'read:organization' && management ? 'write:organization' : s));
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, method: string, suffix: string, body?: unknown, status = 200) => {
    const r = await s.page.request.fetch(origin + '/api/portal/v1' + suffix, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }), timeout: 120000 });
    const text = await r.text(); assert.equal(r.status(), status, text.slice(0, 500)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return text ? JSON.parse(text) : undefined;
  };
  const orgApi = `/orgs/${org}/labels`, api = `/repos/${repo.id}`, secondApi = `/repos/${sibling.id}`;
  const input = (extra = {}) => ({ name: 'stage/governed', color: 'AABBCC', description: 'Synthetic\nmultiline', exclusive: true, archived: true, confirm: true, nonAtomic: true, ...extra });
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS org governance OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const read = await login(outside, false); await login(owner, false);
    const oldOwner: Identity = { user: owner.user, accessToken: lastOAuthToken, oauthScopes: [...OAUTH_SCOPES] }; assert.ok(oldOwner.accessToken);
    await step('default four-scope external reader sees complete multipage source-aware directory without organization access', async () => {
      const start = requests.length, c = await call(read, 'GET', api + '/labels/catalog'); assert.equal(c.complete, true); assert.equal(c.items.length, 22);
      assert.deepEqual(c.items.find((x: any) => x.label.id === local.id).source, { kind: 'repository', id: repo.id });
      assert.equal(c.items.filter((x: any) => x.source.kind === 'organization').length, 21); assert.ok(!c.items.some((x: any) => x.label.id === foreignLabel.id));
      assert.ok(!requests.slice(start).some(r => r.path.startsWith('/api/v1/orgs/'))); assert.equal(writes.length, 0);
      const old = await call(read, 'GET', api + '/labels'); assert.deepEqual(old.items.map((x: any) => x.id), [local.id]);
      await call(read, 'POST', api + `/issues/${issue.number}/labels/preview`, { labelId: local.id, operation: 'remove' }, 403); evidence.defaultReader = true;
    });
    await step('reader catalog supports archived repositories and rejects disabled Issue units and actual revoked readers', async () => {
      await native(root, 'PATCH', { archived: true }); await call(read, 'GET', api + '/labels/catalog'); await native(root, 'PATCH', { archived: false, has_issues: false }); await call(read, 'GET', api + '/labels/catalog', undefined, 422);
      await native(root, 'PATCH', { has_issues: true }); await collab('DELETE'); await call(read, 'GET', api + '/labels/catalog', undefined, 404); await collab('PUT'); assert.equal(writes.length, 0);
    });
    await app.close(); app = await createApp({ env: { ...env, WEB_ORGANIZATION_WRITE_ENABLED: 'true' }, fetch: trackedFetch, staticRoot: false });
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const a = await login(owner, true), m = await login(member, true);
    let created: any;
    const get = (id: number, s = a, status = 200) => call(s, 'GET', orgApi + `/${id}/management`, undefined, status);
    const edit = (snapshot: any, extra = {}, status = 200) => call(a, 'PATCH', orgApi + `/${snapshot.label.id}/management`, { ...input(extra), expectedRevision: snapshot.revision }, status);
    await step('only current organization owners with explicit management profile may govern shared definitions', async () => {
      await call(m, 'GET', orgApi + '/management', undefined, 403); await call(m, 'POST', orgApi + '/management', input(), 403);
      await assert.rejects(() => OrganizationLabels.open(adapter, async () => oldOwner, org, () => assert.fail('No audit expected')), (e: any) => e.status === 403 && e.code === 'ORGANIZATION_REAUTH_REQUIRED'); assert.equal(writes.length, 0);
      assert.equal((await native(`/api/v1/users/${member.user.login}/orgs/${org}/permissions`)).is_owner, false);
    });
    await step('single owner POST creates an initially archived exclusive definition with exact stored full fields', async () => {
      const n = writes.length; created = await call(a, 'POST', orgApi + '/management', input(), 201); assert.equal(writes.length, n + 1);
      assert.equal(created.label.archived, true); assert.equal(created.label.exclusive, true); assert.equal(created.label.description, 'Synthetic\nmultiline');
      assert.equal((await native(orgRoot + '/labels/' + created.label.id)).is_archived, true); assert.deepEqual(await get(created.label.id), created);
      const c = await call(a, 'GET', orgApi + '/management'); assert.equal(c.items.length, 22); assert.equal(c.complete, true); evidence.initialArchive = true;
    });
    await step('stale external edits foreign IDs and incomplete destructive confirmations dispatch nothing', async () => {
      const n = writes.length; await native(orgRoot + '/labels/' + created.label.id, 'PATCH', { description: 'External change', is_archived: true }); await edit(created, {}, 409);
      await get(foreignLabel.id, a, 404); await call(a, 'POST', orgApi + `/${created.label.id}/management/delete`, { expectedRevision: created.revision, confirm: true, nonAtomic: true }, 400);
      await call(a, 'POST', orgApi + '/management', input({ archived: undefined }), 400); assert.equal(writes.length, n); created = await get(created.label.id);
    });
    await step('full owner edit explicitly unarchives then cross-repository binding observes the shared definition', async () => {
      const n = writes.length; await call(m, 'POST', api + `/issues/${issue.number}/labels/preview`, { labelId: created.label.id, operation: 'add' }, 422); assert.equal(writes.length, n);
      created = await edit(created, { archived: false }); assert.equal(created.label.archived, false); assert.equal(created.label.description, 'Synthetic\nmultiline');
      for (const [base, number] of [[api, issue.number], [secondApi, other.number]] as const) {
        const p = await call(m, 'POST', base + `/issues/${number}/labels/preview`, { labelId: created.label.id, operation: 'add' });
        await call(m, 'POST', base + `/issues/${number}/labels/apply`, { labelId: created.label.id, operation: 'add', expectedRevision: p.revision, confirm: true, nonAtomic: true });
        assert.equal(p.label.description, 'Synthetic\nmultiline');
      }
      assert.equal((await native(root + `/issues/${issue.number}/labels`)).length, 2); assert.equal((await native(second + `/issues/${other.number}/labels`))[0].id, created.label.id);
      assert.equal((await native(second + `/issues/${other.number}/labels`))[0].description, 'Synthetic\nmultiline'); evidence.multilineAcrossRepositories = true;
    });
    await step('one explicit organization deletion detaches the shared ID from both repositories and preserves local definitions', async () => {
      const n = writes.length; await call(a, 'POST', orgApi + `/${created.label.id}/management/delete`, { expectedRevision: created.revision, confirm: true, nonAtomic: true, confirmDetach: true }); assert.equal(writes.length, n + 1);
      assert.deepEqual((await native(root + `/issues/${issue.number}/labels`)).map((x: any) => x.id), [local.id]); assert.deepEqual(await native(second + `/issues/${other.number}/labels`), []); await get(created.label.id, a, 404); evidence.globalDetach = true;
    });
    await step('actual owner demotion before dispatch denies a stale privileged session with zero writes', async () => {
      const n = writes.length; await membership(owners.id, owner, 'DELETE'); await call(a, 'POST', orgApi + '/management', input(), 403); assert.equal(writes.length, n); await membership(owners.id, owner);
    });
    await step('applied create followed by actual owner loss returns unknown once without corrective PATCH or retry', async () => {
      const n = writes.length; trigger = () => membership(owners.id, owner, 'DELETE'); const r = await call(a, 'POST', orgApi + '/management', input({ name: 'unknown-create' }), 503);
      assert.equal(r.error.code, 'ORGANIZATION_LABEL_WRITE_UNCERTAIN'); assert.equal(writes.length, n + 1); assert.equal(writes.at(-1).status, 201); await membership(owners.id, owner);
      const labels = await native(orgRoot + '/labels?limit=50'); const retained = labels.find((x: any) => x.name === 'unknown-create'); assert.ok(retained?.is_archived); evidence.appliedCreateUnknown = true;
      const snapshot = await get(retained.id), before = writes.length; trigger = () => membership(owners.id, owner, 'DELETE');
      const edited = await edit(snapshot, { name: 'unknown-edit', archived: false }, 503); assert.equal(edited.error.code, 'ORGANIZATION_LABEL_WRITE_UNCERTAIN'); assert.equal(writes.length, before + 1); await membership(owners.id, owner);
      assert.equal((await native(orgRoot + '/labels/' + retained.id)).name, 'unknown-edit'); evidence.appliedEditUnknown = true;
      const latest = await get(retained.id), n2 = writes.length; trigger = () => membership(owners.id, owner, 'DELETE');
      const deleted = await call(a, 'POST', orgApi + `/${retained.id}/management/delete`, { expectedRevision: latest.revision, confirm: true, nonAtomic: true, confirmDetach: true }, 503);
      assert.equal(deleted.error.code, 'ORGANIZATION_LABEL_WRITE_UNCERTAIN'); assert.equal(writes.length, n2 + 1); await membership(owners.id, owner); await get(retained.id, a, 404); evidence.appliedDeleteUnknown = true;
    });
    await step('strict query HEAD CSRF logout ID-only audit and original content and refs remain intact', async () => {
      const n = writes.length; await call(a, 'GET', orgApi + '/management?limit=20', undefined, 400); await call(a, 'HEAD', orgApi + '/management');
      assert.equal((await a.page.request.post(origin + '/api/portal/v1' + orgApi + '/management', { data: input() })).status(), 403);
      assert.equal((await a.page.request.post(origin + '/auth/logout', { headers: a.headers })).status(), 200); await call(a, 'GET', orgApi + '/management', undefined, 401); assert.equal(writes.length, n);
      assert.equal((await native(root + '/issues/' + issue.number)).body, 'PRIVATE-UNCHANGED'); assert.equal((await native(second + '/issues/' + other.number)).body, 'PRIVATE-UNCHANGED');
      assert.deepEqual(await native(root + '/git/refs'), refs); assert.deepEqual(await native(second + '/git/refs'), refs2); assert.deepEqual(errors, []);
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    try {
      if (completed) {
        const db = new DatabaseSync(dbPath, { readOnly: true });
        try {
          const audit = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'organization_label.%' ORDER BY rowid").all();
          assert.equal(audit.length, 3); assert.ok(audit.every((r: any) => !/Synthetic|PRIVATE|stage|unknown|governed/.test(r.detail))); evidence.audit = audit;
        } finally { db.close(); }
      }
    } catch (error) { completed = false; throw error; }
    finally { writeFileSync(path.join(work, 'organization-label-governance-portal.json'), JSON.stringify({ completed, phase, checks, evidence, requests, productWrites: writes, errors, realOAuth: true, defaultScopes: OAUTH_SCOPES, managementScopes: OAUTH_SCOPES.map(s => s === 'read:organization' ? 'write:organization' : s), mockedResponses: false, productionEnabled: false }, null, 2)); }
  }
  return `Organization label governance: ${checks.length} real OAuth groups; NOT_DEPLOYED`;
}
