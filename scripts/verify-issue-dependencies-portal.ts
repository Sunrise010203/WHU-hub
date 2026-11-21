import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { DependencyEdit } from '../shared/issue-dependencies';
import { verifyIssueDependencyCrash } from './verify-issue-dependencies-crash';

export async function verifyIssueDependenciesPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative?: () => Promise<void>) {
  const origin = adapter.config.portalOrigin, native = adapter.config.giteaUrl;
  const source = await service.create(owner, { name: 'dependency-portal-source', description: '', visibility: 'private' }), peer = await service.create(owner, { name: 'dependency-portal-peer', description: '', visibility: 'private' });
  const root = `/api/v1/repos/${source.owner}/${source.name}`, peerRoot = `/api/v1/repos/${peer.owner}/${peer.name}`;
  const fixture = async (selected: string, suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(selected + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  for (const actor of [writer, reader]) { await service.setMember(owner, source, actor.user.login, actor === writer ? 'write' : 'read'); await service.setMember(owner, peer, actor.user.login, 'read'); }
  for (const selected of [root, peerRoot]) await fixture(selected, '', 'PATCH', { has_issues: true, internal_tracker: { enable_issue_dependencies: true } });
  const nodes: any[] = [];
  const issue = async (selected: string, title: string) => { const value = await fixture(selected, '/issues', 'POST', { title, body: 'PRIVATE-SYNTHETIC-DEPENDENCY-BODY' }); const n = { root: selected, id: value.id, number: value.number, title: value.title, body: value.body }; nodes.push(n); return n; };
  const a = await issue(root, 'Source task'), b = await issue(root, 'Second task'), c = await issue(peerRoot, 'Private peer task'), d = await issue(root, 'Cycle task'), e = await issue(root, 'Lost-response task'), f = await issue(root, 'Revoked task'), g = await issue(root, 'Stale task'), h = await issue(root, 'State candidate');
  const branch = (await fixture(root, '')).default_branch;
  await fixture(root, '/branches', 'POST', { new_branch_name: 'dependency-portal-pull', old_branch_name: branch });
  await fixture(root, '/contents/dependency-fixture.txt', 'POST', { branch: 'dependency-portal-pull', message: 'Synthetic dependency fixture', content: Buffer.from('Synthetic\n').toString('base64') });
  const pull = await fixture(root, '/pulls', 'POST', { title: 'Synthetic dependency PR', body: 'PRIVATE-SYNTHETIC-DEPENDENCY-PR', base: branch, head: 'dependency-portal-pull' });
  const p = await fixture(root, '/issues/' + pull.number), pr = { root, id: p.id, number: p.number, title: p.title, body: p.body }; nodes.push(pr);
  const refs = await Promise.all([root, peerRoot].map(r => fixture(r, '/git/refs')));
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Portal reliable dependencies acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const file = path.join(work, 'dependency-portal-security.sqlite'), posts: any[] = [], checks: string[] = [], errors: string[] = [], evidence: Record<string, unknown> = {};
  let mode: 'none' | 'loss' | 'revoke' = 'none', completed = false, phase = 'startup';
  const open = (enabled: boolean) => createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_DEPENDENCIES_ENABLED: String(enabled), SECURITY_DB_PATH: file, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const target = new URL(String(url)), method = init?.method || 'GET'; assert.equal(target.origin, new URL(native).origin);
    const isWrite = method === 'POST' && target.pathname.endsWith('/dependencies/reliable');
    const record = isWrite ? { path: target.pathname, status: 0 } : undefined; if (record) posts.push(record);
    const response = await fetch(url, init); if (record) record.status = response.status;
    if (isWrite && response.status === 200 && mode !== 'none') {
      const fault = mode; mode = 'none';
      if (fault === 'loss') { await response.body?.cancel(); evidence.discardedNative200 = true; throw Error('Synthetic transport loss after actual native commit'); }
      await service.setMember(owner, peer, writer.user.login, null); evidence.actualPostCommitRevocation = true;
    }
    return response;
  } });
  let app = await open(true); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity, portalOrigin = origin) => {
    const page = await browser.newPage(); page.on('pageerror', err => errors.push(err.message)); page.setDefaultTimeout(25000);
    const redirect = await page.request.get(portalOrigin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location); assert.equal(redirect.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(portalOrigin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(portalOrigin + '/'); assert.equal((await (await page.request.get(portalOrigin + '/api/portal/v1/me')).json()).user.id, actor.user.id); return page;
  };
  const prefix = `/api/portal/v1/repos/${source.id}`, base = prefix + '/issue-dependencies';
  const api = async (page: Page, method: string, route: string, body?: unknown, status = 200) => {
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json();
    const r = await page.request.fetch(origin + route, { method, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { data: typeof body === 'string' ? body : JSON.stringify(body) }) });
    assert.equal(r.status(), status, (await r.text()).slice(0, 1000)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return method === 'HEAD' ? undefined : r.json();
  };
  const edit = (source: any, dependency: any, operation: 'add' | 'remove' = 'add'): DependencyEdit => ({ kind: source.id === pr.id ? 'pull' : 'issue', number: source.number, dependencyId: dependency.id, operation });
  const context = (page: Page, source: any, dependency: any, status = 200) => api(page, 'GET', prefix + `/${source.id === pr.id ? 'pulls' : 'issues'}/${source.number}/dependencies/reliable?dependencyId=${dependency.id}`, undefined, status);
  const confirmation = async (page: Page, edits: DependencyEdit[]) => ({ operationId: randomUUID(), edits, expectedRevision: (await api(page, 'POST', base + '/preview', { edits })).revision, confirm: true, nonAtomic: true });
  const apply = async (page: Page, edits: DependencyEdit[]) => api(page, 'POST', base + '/apply', await confirmation(page, edits));
  const operation = (page: Page, id: string, status = 200) => api(page, 'GET', base + '/operations/' + id, undefined, status);
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS portal reliable dependencies: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); let w = await login(writer), r = await login(reader);
    assert.equal((await adapter.repo(writer, source.id)).permissions.admin, false);
    await step('real four-scope non-admin writer and reader consume complete Issue/PR context and single operations never redispatch', async () => {
      assert.equal((await context(r, a, pr)).context.dependency.kind, 'pull');
      const input = await confirmation(w, [edit(a, pr)]), result = await api(w, 'POST', base + '/apply', input); assert.deepEqual(result.steps.map((s: any) => s.status), ['verified']);
      const count = posts.length; assert.deepEqual(await api(w, 'POST', base + '/apply', input), result); assert.equal(posts.length, count);
      await apply(w, [edit(a, pr, 'remove')]); await apply(w, [edit(pr, a)]); assert.equal((await context(w, a, pr)).context.blocks[0].id, pr.id); await apply(w, [edit(pr, a, 'remove')]);
      evidence.issuePullSingleAndRepeat = true;
    });
    await step('real ordered multi-source batch advances only its own edge changes and retains an explicit pre-existing no-op', async () => {
      await fixture(root, '/issues/' + d.number + '/dependencies', 'POST', { owner: peer.owner, repo: peer.name, index: c.number });
      const before = posts.length, result = await apply(w, [edit(a, b), edit(b, c), edit(d, c)]);
      assert.deepEqual(result.steps.map((s: any) => s.status), ['verified', 'verified', 'unchanged']); assert.equal(posts.length - before, 2);
      assert.deepEqual((await fixture(root, '/issues/' + b.number + '/blocks')).map((n: any) => n.id), [a.id]); evidence.orderedBatchAndNoop = true;
    });
    await step('native transitive cycle rejection stops a partially applied batch with durable per-step facts and no compensation', async () => {
      const input = await confirmation(w, [edit(d, a), edit(b, d), edit(pr, a)]), before = posts.length;
      await api(w, 'POST', base + '/apply', input, 503); assert.equal(posts.length - before, 2); assert.equal(posts.at(-1).status, 409);
      const record = await operation(w, input.operationId); assert.equal(record.operation.state, 'unknown'); assert.deepEqual(record.operation.steps.map((s: any) => s.status), ['verified', 'unknown', 'not_dispatched']);
      assert.deepEqual((await fixture(root, '/issues/' + b.number + '/dependencies')).map((n: any) => n.id), [c.id]); assert.ok((await fixture(root, '/issues/' + d.number + '/dependencies')).some((n: any) => n.id === a.id)); evidence.partialCycleStopped = true;
    });
    await step('actual candidate changes source downgrade and hidden existing peer deny before writes or partial disclosure', async () => {
      const input = await confirmation(w, [edit(g, h)]), before = posts.length;
      await fixture(root, '/issues/' + h.number, 'PATCH', { state: 'closed' }); await api(w, 'POST', base + '/apply', input, 409);
      const next = await confirmation(w, [edit(g, h)]); await service.setMember(owner, source, writer.user.login, 'read'); await api(w, 'POST', base + '/apply', next, 403); await service.setMember(owner, source, writer.user.login, 'write');
      await service.setMember(owner, peer, reader.user.login, null); const hidden = await context(r, d, h, 404); assert.doesNotMatch(JSON.stringify(hidden), /Private|PRIVATE|dependencyId|blocks|dependencies/); await service.setMember(owner, peer, reader.user.login, 'read');
      assert.equal(posts.length, before); evidence.actualPreDispatchRevocation = true;
    });
    await step('discarded actual native success remains UNKNOWN across native and portal restart and flag-off read-only recovery without replay', async () => {
      const input = await confirmation(w, [edit(e, pr)]), before = posts.length; mode = 'loss'; await api(w, 'POST', base + '/apply', input, 503); assert.equal(posts.length, before + 1);
      assert.equal((await operation(w, input.operationId)).operation.state, 'unknown'); assert.equal((await operation(w, input.operationId)).current[0].dependencies[0].id, pr.id);
      await app.close(); if (restartNative) { await restartNative(); evidence.nativeRestarted = true; } app = await open(false); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); w = await login(writer);
      const recovered = await operation(w, input.operationId); assert.equal(recovered.operation.state, 'unknown'); assert.equal(recovered.operation.steps[0].status, 'unknown'); await context(w, e, pr, 503); await api(w, 'POST', base + '/apply', input, 503);
      await app.close(); app = await open(true); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); w = await login(writer); r = await login(reader);
      const repeat = await api(w, 'POST', base + '/apply', input); assert.equal(repeat.state, 'unknown'); assert.equal(posts.length, before + 1); evidence.durableUnknownRestartAndFlagOff = true;
    });
    await step('actual peer revocation after native commit yields durable UNKNOWN and denies current operation reads until read authority returns', async () => {
      const input = await confirmation(w, [edit(f, c)]), before = posts.length; mode = 'revoke'; await api(w, 'POST', base + '/apply', input, 503); assert.equal(posts.length, before + 1);
      const hidden = await operation(w, input.operationId, 404); assert.doesNotMatch(JSON.stringify(hidden), /PRIVATE|steps|dependencyId|Private/);
      await service.setMember(owner, peer, writer.user.login, 'read'); assert.equal((await operation(w, input.operationId)).operation.state, 'unknown'); await api(w, 'POST', base + '/apply', input); assert.equal(posts.length, before + 1); evidence.actualPostCommitUnknown = true;
    });
    await step('actual archive dependency disable and PR unit policy remain fail-closed while permitted read context is explicit', async () => {
      const before = posts.length; await fixture(root, '', 'PATCH', { archived: true }); assert.equal((await context(w, g, h)).context.repository_archived, true); await api(w, 'POST', base + '/preview', { edits: [edit(g, h)] }, 409); await fixture(root, '', 'PATCH', { archived: false });
      await fixture(root, '', 'PATCH', { has_issues: true, internal_tracker: { enable_issue_dependencies: false } }); assert.equal((await context(w, g, h)).context.dependencies_enabled, false); await api(w, 'POST', base + '/preview', { edits: [edit(g, h)] }, 422); await fixture(root, '', 'PATCH', { has_issues: true, internal_tracker: { enable_issue_dependencies: true } });
      await fixture(root, '', 'PATCH', { has_pull_requests: false }); await context(w, g, pr, 404); await fixture(root, '', 'PATCH', { has_pull_requests: true }); assert.equal(posts.length, before); evidence.actualPolicies = true;
    });
    await step('actual portal process termination at durable dispatch boundary stays UNKNOWN through flag-off and enabled process restarts without forwarding a native write', async () => {
      await verifyIssueDependencyCrash(adapter, owner, writer, source, g, h, work, login); evidence.actualProcessCrashRecovery = true;
    });
    await step('strict HTTP CSRF logout capacity and private-free durable records preserve all original content and Git refs', async () => {
      const before = posts.length, input = await confirmation(w, [edit(g, h)]), me = await (await w.request.get(origin + '/api/portal/v1/me')).json();
      const badOrigin = await w.request.post(origin + base + '/apply', { headers: { Origin: 'https://invalid.example', 'X-CSRF-Token': me.csrfToken }, data: input }); assert.equal(badOrigin.status(), 403);
      const json = JSON.stringify(input); await api(w, 'POST', base + '/apply', json.slice(0, -1) + ',"confirm":true}', 400); await api(w, 'POST', base + '/apply', json + '{}', 400);
      await api(w, 'POST', base + '/preview', { edits: Array.from({ length: 21 }, (_, i) => ({ ...edit(g, h), number: i + 1 })) }, 413);
      await api(w, 'GET', prefix + `/issues/${g.number}/dependencies/reliable?dependencyId=${h.id}&dependencyId=${pr.id}`, undefined, 400);
      await api(w, 'HEAD', prefix + `/issues/${g.number}/dependencies/reliable?dependencyId=${h.id}`);
      await api(r, 'POST', '/auth/logout', {}); await context(r, g, h, 401); assert.equal(posts.length, before);
      for (const n of nodes) { const actual = await fixture(n.root, '/issues/' + n.number); assert.equal(actual.id, n.id); assert.equal(actual.title, n.title); assert.equal(actual.body, n.body); }
      assert.deepEqual(await Promise.all([root, peerRoot].map(selected => fixture(selected, '/git/refs'))), refs);
      const db = new DatabaseSync(file, { readOnly: true }); try { const rows = db.prepare('SELECT * FROM issue_dependency_operations').all(); assert.ok(rows.length >= 8); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|accessToken|blocks|dependencies"/); evidence.durableRecordCount = rows.length; } finally { db.close(); }
      assert.deepEqual(errors, []); evidence.strictHttpAndContentRefs = true;
    });
    completed = true; return `Portal reliable dependencies: ${checks.length} real OAuth groups`;
  } finally {
    await browser.close(); await app.close();
    writeFileSync(path.join(work, 'issue-dependencies-portal.json'), JSON.stringify({ completed, phase, checks, evidence, posts, errors, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedBusinessResponses: false, seededBusinessRows: false, fixtureMutationsSeparate: true, injectedFault: 'discard actual native 200 or actually revoke peer after commit', automaticWriteRetries: false, compensation: false, scope: 'PORTAL_SINGLE_BATCH_DEPENDENCIES', otherRelationsAccepted: false, fullR02_2: false, productionEnabled: false, newUi: false }, null, 2));
  }
}
