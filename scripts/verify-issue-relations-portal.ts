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
import type { RelationEdit } from '../shared/issue-relations';
import { verifyIssueRelationCrash } from './verify-issue-relations-crash';

export async function verifyIssueRelationsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative?: () => Promise<void>) {
  const origin = adapter.config.portalOrigin, native = adapter.config.giteaUrl;
  const source = await service.create(owner, { name: 'relation-portal-source', description: '', visibility: 'private' }), peer = await service.create(owner, { name: 'relation-portal-peer', description: '', visibility: 'private' });
  const root = `/api/v1/repos/${source.owner}/${source.name}`, peerRoot = `/api/v1/repos/${peer.owner}/${peer.name}`;
  const fixture = async (selected: string, suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(selected + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  for (const actor of [writer, reader]) { await service.setMember(owner, source, actor.user.login, actor === writer ? 'write' : 'read'); await service.setMember(owner, peer, actor.user.login, actor === writer ? 'write' : 'read'); }
  for (const selected of [root, peerRoot]) await fixture(selected, '', 'PATCH', { has_issues: true, internal_tracker: { enable_issue_dependencies: true } });
  const nodes: any[] = [];
  const issue = async (selected: string, title: string) => { const value = await fixture(selected, '/issues', 'POST', { title, body: 'PRIVATE-SYNTHETIC-RELATION-BODY' }); const n = { root: selected, id: value.id, number: value.number, title: value.title, body: value.body }; nodes.push(n); return n; };
  const a = await issue(root, 'Source task'), b = await issue(root, 'Second task'), c = await issue(peerRoot, 'Private peer task'), d = await issue(root, 'Cycle task'), e = await issue(root, 'Lost-response task'), f = await issue(root, 'Revoked task'), g = await issue(root, 'Stale task'), h = await issue(root, 'State candidate');
  const branch = (await fixture(root, '')).default_branch;
  await fixture(root, '/branches', 'POST', { new_branch_name: 'relation-portal-pull', old_branch_name: branch });
  await fixture(root, '/contents/relation-fixture.txt', 'POST', { branch: 'relation-portal-pull', message: 'Synthetic relation fixture', content: Buffer.from('Synthetic\n').toString('base64') });
  const pull = await fixture(root, '/pulls', 'POST', { title: 'Synthetic relation PR', body: 'PRIVATE-SYNTHETIC-RELATION-PR', base: branch, head: 'relation-portal-pull' });
  const p = await fixture(root, '/issues/' + pull.number), pr = { root, id: p.id, number: p.number, title: p.title, body: p.body }; nodes.push(pr);
  await fixture(root, '/issues/' + b.number + '/dependencies', 'POST', { owner: peer.owner, repo: peer.name, index: c.number });
  const refs = await Promise.all([root, peerRoot].map(r => fixture(r, '/git/refs')));
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Portal reliable relations acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const file = path.join(work, 'relation-portal-security.sqlite'), posts: any[] = [], checks: string[] = [], errors: string[] = [], evidence: Record<string, unknown> = {};
  let mode: 'none' | 'loss' | 'revoke' = 'none', completed = false, phase = 'startup', completedOperation = '';
  const open = (enabled: boolean) => createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_STRUCTURED_RELATIONS_ENABLED: String(enabled), SECURITY_DB_PATH: file, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const target = new URL(String(url)), method = init?.method || 'GET'; assert.equal(target.origin, new URL(native).origin);
    const isWrite = method === 'POST' && target.pathname.endsWith('/relations/reliable');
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
  const prefix = `/api/portal/v1/repos/${source.id}`, base = prefix + '/issue-relations';
  const api = async (page: Page, method: string, route: string, body?: unknown, status = 200) => {
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json();
    const r = await page.request.fetch(origin + route, { method, timeout: 240000, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { data: typeof body === 'string' ? body : JSON.stringify(body) }) });
    assert.equal(r.status(), status, (await r.text()).slice(0, 1000)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return method === 'HEAD' ? undefined : r.json();
  };
  const edit = (source: any, target: any, type: RelationEdit['type'] = 'related', operation: 'add' | 'remove' = 'add'): RelationEdit => ({ kind: source.id === pr.id ? 'pull' : 'issue', number: source.number, targetId: target.id, type, operation });
  const context = (page: Page, source: any, target: any, status = 200) => api(page, 'GET', prefix + `/${source.id === pr.id ? 'pulls' : 'issues'}/${source.number}/relations/reliable?targetId=${target.id}`, undefined, status);
  const confirmation = async (page: Page, edits: RelationEdit[]) => ({ operationId: randomUUID(), edits, expectedRevision: (await api(page, 'POST', base + '/preview', { edits })).revision, confirm: true, nonAtomic: true });
  const apply = async (page: Page, edits: RelationEdit[]) => api(page, 'POST', base + '/apply', await confirmation(page, edits));
  const operation = (page: Page, id: string, status = 200) => api(page, 'GET', base + '/operations/' + id, undefined, status);
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS portal reliable relations: ' + name); };
  const nativeChange = async (source: any, target: any, type: RelationEdit['type'], operation: 'add' | 'remove') => {
    const route = '/issues/' + source.number + '/relations/reliable', before = await fixture(source.root, route + '?target_id=' + target.id);
    return fixture(source.root, route, 'POST', { target_id: target.id, type, operation, expected_revision: before.revision });
  };
  const dependencies = new Map<number, unknown>();
  for (const n of nodes) dependencies.set(n.id, await fixture(n.root, '/issues/' + n.number + '/dependencies'));
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); let w = await login(writer), r = await login(reader);
    assert.equal((await adapter.repo(writer, source.id)).permissions.admin, false);
    await step('real four-scope ordinary writer and reader use all three types with Issue and PR in both directions and repeated UUID dispatches zero writes', async () => {
      assert.equal((await context(r, a, pr)).context.target.kind, 'pull');
      for (const type of ['parent', 'duplicate', 'related'] as const) {
        const input = await confirmation(w, [edit(a, pr, type)]), result = await api(w, 'POST', base + '/apply', input); assert.deepEqual(result.steps.map((s: any) => s.status), ['verified']);
        assert.equal((await context(r, pr, a)).context.relations.length, 1);
        const count = posts.length; assert.deepEqual(await api(w, 'POST', base + '/apply', input), result); assert.equal(posts.length, count);
        await apply(w, [edit(a, pr, type, 'remove')]); await apply(w, [edit(pr, a, type)]); await apply(w, [edit(pr, a, type, 'remove')]);
      }
      evidence.allTypesIssuePRSingleAndRepeat = true;
    });
    await step('ordered mixed typed cross-repository batch advances other selected source parent children and preserves a pre-existing no-op', async () => {
      await nativeChange(d, c, 'related', 'add');
      const before = posts.length, result = await apply(w, [edit(a, b, 'parent'), edit(b, c, 'parent'), edit(d, c), edit(pr, a, 'duplicate')]);
      assert.deepEqual(result.steps.map((s: any) => s.status), ['verified', 'verified', 'unchanged', 'verified']); assert.equal(posts.length - before, 3);
      assert.deepEqual((await context(r, b, c)).context.children, { open: 1, closed: 0, total: 1 }); evidence.orderedMixedBatchAndNoop = true;
    });
    await step('reverse canonical related removal and current closed child progress do not close parent or PR and stale child confirmation rejects before writes', async () => {
      await apply(w, [edit(a, pr)]); await apply(w, [edit(pr, a, 'related', 'remove')]);
      await apply(w, [edit(pr, b, 'parent'), edit(b, pr)]);
      const input = await confirmation(w, [edit(b, d)]), before = posts.length;
      await fixture(root, '/issues/' + a.number, 'PATCH', { state: 'closed' }); await api(w, 'POST', base + '/apply', input, 409);
      const current = (await context(r, b, d)).context; assert.deepEqual(current.children, { open: 1, closed: 1, total: 2 }); assert.equal(current.issue.state, 'open');
      await fixture(root, '/issues/' + a.number, 'PATCH', { state: 'open' }); assert.equal(posts.length, before); evidence.canonicalAndCurrentProgress = true;
    });
    await step('actual native transitive parent cycle rejects after verified prefix and persists unknown step without continuing or compensating', async () => {
      const input = await confirmation(w, [edit(b, c, 'parent', 'remove'), edit(d, a, 'parent'), edit(b, d, 'parent'), edit(g, h)]), before = posts.length;
      await api(w, 'POST', base + '/apply', input, 503); assert.equal(posts.length - before, 3); assert.equal(posts.at(-1).status, 409);
      const result = await operation(w, input.operationId); assert.equal(result.operation.state, 'unknown'); assert.deepEqual(result.operation.steps.map((s: any) => s.status), ['verified', 'verified', 'unknown', 'not_dispatched']);
      const graph = (await context(r, b, d)).context; assert.equal(graph.relations.some((e: any) => e.type === 'parent' && e.source.id === b.id), false);
      assert.ok((await context(r, d, a)).context.relations.some((e: any) => e.type === 'parent' && e.target.id === a.id));
      await api(w, 'POST', base + '/apply', input); assert.equal(posts.length - before, 3); evidence.realPartialCycle = true;
    });
    await step('actual state source downgrade target write downgrade and hidden existing peer reject before dispatch while duplicate permits target read', async () => {
      const input = await confirmation(w, [edit(g, h)]), before = posts.length;
      await fixture(root, '/issues/' + h.number, 'PATCH', { state: 'closed' }); await api(w, 'POST', base + '/apply', input, 409);
      const next = await confirmation(w, [edit(g, h)]); await service.setMember(owner, source, writer.user.login, 'read'); await api(w, 'POST', base + '/apply', next, 403); await service.setMember(owner, source, writer.user.login, 'write');
      await service.setMember(owner, peer, writer.user.login, 'read');
      for (const type of ['parent', 'related'] as const) await api(w, 'POST', base + '/preview', { edits: [edit(f, c, type)] }, 403);
      assert.equal(posts.length, before); await apply(w, [edit(f, c, 'duplicate')]); await apply(w, [edit(f, c, 'duplicate', 'remove')]); await service.setMember(owner, peer, writer.user.login, 'write');
      await service.setMember(owner, peer, reader.user.login, null); const hidden = await context(r, d, h, 404); assert.doesNotMatch(JSON.stringify(hidden), /PRIVATE|Private|relations|children|targetId/); await service.setMember(owner, peer, reader.user.login, 'read'); evidence.currentAuthority = true;
    });
    await step('both actual archived repositories remain readable but nonwritable and actual Issue PR units fail closed', async () => {
      const before = posts.length;
      for (const selected of [root, peerRoot]) {
        await fixture(selected, '', 'PATCH', { archived: true }); const value = (await context(w, g, c)).context; assert.equal(selected === root ? value.repository_archived : value.target_repository_archived, true);
        await api(w, 'POST', base + '/preview', { edits: [edit(g, c, 'duplicate')] }, 409); await fixture(selected, '', 'PATCH', { archived: false });
      }
      await fixture(root, '', 'PATCH', { has_pull_requests: false }); await context(w, g, pr, 404); await fixture(root, '', 'PATCH', { has_pull_requests: true });
      await fixture(peerRoot, '', 'PATCH', { has_issues: false }); await context(w, g, c, 404); await fixture(peerRoot, '', 'PATCH', { has_issues: true });
      await fixture(root, '', 'PATCH', { has_issues: false }); await context(w, g, h, 404); await fixture(root, '', 'PATCH', { has_issues: true }); assert.equal(posts.length, before); evidence.actualArchiveUnits = true;
    });
    await step('full twenty distinct real typed selections execute in order without truncation and a repeat UUID never adds a twenty-first native write', async () => {
      const targets = []; for (let i = 0; i < 20; i++) targets.push(await issue(root, 'Capacity target ' + i));
      const edits = targets.map(n => edit(g, n)), input = await confirmation(w, edits), before = posts.length, result = await api(w, 'POST', base + '/apply', input);
      completedOperation = input.operationId; assert.equal(result.state, 'completed'); assert.equal(result.steps.length, 20); assert.ok(result.steps.every((s: any) => s.status === 'verified')); assert.equal(posts.length - before, 20);
      await api(w, 'POST', base + '/apply', input); assert.equal(posts.length - before, 20); assert.equal((await context(r, g, h)).context.relations.length, 20);
      await api(w, 'POST', base + '/preview', { edits: [...edits, edit(g, h)] }, 413); assert.equal(posts.length - before, 20); evidence.actualTwentyAndTwentyOne = true;
    });
    await step('discarded actual native success stays UNKNOWN across native and portal restart and flag-off read-only recovery never replays', async () => {
      const input = await confirmation(w, [edit(e, pr)]), before = posts.length; mode = 'loss'; await api(w, 'POST', base + '/apply', input, 503); assert.equal(posts.length, before + 1);
      assert.equal((await operation(w, input.operationId)).operation.state, 'unknown'); assert.equal((await operation(w, input.operationId)).current[0].relations.length, 1);
      await app.close(); if (restartNative) { await restartNative(); evidence.nativeRestarted = true; } app = await open(false); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); w = await login(writer);
      const read = await operation(w, input.operationId); assert.equal(read.operation.state, 'unknown'); assert.equal(read.operation.steps[0].status, 'unknown'); await context(w, e, pr, 503); await api(w, 'POST', base + '/apply', input, 503);
      await app.close(); app = await open(true); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); w = await login(writer); r = await login(reader);
      assert.equal((await api(w, 'POST', base + '/apply', input)).state, 'unknown'); assert.equal(posts.length, before + 1); evidence.lossRestartFlagOff = true;
    });
    await step('actual peer revocation after native commit yields UNKNOWN and denies operation reads until current read permission returns', async () => {
      const input = await confirmation(w, [edit(f, c)]), before = posts.length; mode = 'revoke'; await api(w, 'POST', base + '/apply', input, 503); assert.equal(posts.length, before + 1);
      const hidden = await operation(w, input.operationId, 404); assert.doesNotMatch(JSON.stringify(hidden), /PRIVATE|steps|targetId|Private/);
      await service.setMember(owner, peer, writer.user.login, 'read'); assert.equal((await operation(w, input.operationId)).operation.state, 'unknown'); await api(w, 'POST', base + '/apply', input); assert.equal(posts.length, before + 1);
      await service.setMember(owner, peer, writer.user.login, 'write'); evidence.postCommitRevocation = true;
    });
    await step('real portal process termination at durable dispatch boundary recovers UNKNOWN with absent edge and never forwards or replays native write', async () => {
      const crash = await issue(root, 'Crash boundary source'); await verifyIssueRelationCrash(adapter, owner, writer, source, crash, h, work, login); evidence.actualProcessCrash = true;
    });
    await step('strict HTTP input Origin CSRF logout and unauthorized operation reads preserve durable privacy and zero unexpected writes', async () => {
      const before = posts.length, input = await confirmation(w, [edit(g, h)]), me = await (await w.request.get(origin + '/api/portal/v1/me')).json();
      assert.equal((await w.request.post(origin + base + '/apply', { headers: { Origin: 'https://invalid.example', 'X-CSRF-Token': me.csrfToken }, data: input })).status(), 403);
      assert.equal((await w.request.post(origin + base + '/apply', { headers: { Origin: origin }, data: input })).status(), 403);
      const body = JSON.stringify(input); for (const raw of [body.slice(0, -1) + ',"confirm":true}', body + '{}', body.slice(0, -1) + ',"extra":true}']) await api(w, 'POST', base + '/apply', raw, 400);
      await api(w, 'POST', base + '/preview?extra=1', { edits: [edit(g, h)] }, 400);
      await api(w, 'GET', prefix + `/issues/${g.number}/relations/reliable?targetId=${h.id}&targetId=${pr.id}`, undefined, 400);
      await api(w, 'HEAD', prefix + `/issues/${g.number}/relations/reliable?targetId=${h.id}`);
      await api(r, 'POST', base + '/preview', { edits: [edit(g, h)] }, 403); await operation(r, completedOperation, 404);
      await api(r, 'POST', '/auth/logout', {}); await context(r, g, h, 401); assert.equal(posts.length, before); evidence.httpBoundaries = true;
    });
    await step('all original and added Issue PR bodies titles states merge status refs and nonempty native dependencies remain intact without stored graph or credentials', async () => {
      for (const n of nodes) { const current = await fixture(n.root, '/issues/' + n.number); assert.equal(current.id, n.id); assert.equal(current.title, n.title); assert.equal(current.body, n.body); assert.equal(current.state, n.id === h.id ? 'closed' : 'open'); assert.deepEqual(await fixture(n.root, '/issues/' + n.number + '/dependencies'), dependencies.get(n.id) || []); }
      assert.equal((await fixture(root, '/pulls/' + pr.number)).merged, false); assert.deepEqual(await Promise.all([root, peerRoot].map(r => fixture(r, '/git/refs'))), refs);
      const db = new DatabaseSync(file, { readOnly: true }); try { const rows = db.prepare('SELECT * FROM issue_relation_operations').all(); assert.ok(rows.length >= 15); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|accessToken|"relations":|"children":/); evidence.durableRecordCount = rows.length; } finally { db.close(); }
      assert.deepEqual(errors, []); evidence.preservation = true;
    });
    completed = true; return `Portal reliable typed relations: ${checks.length} real OAuth groups`;
  } finally {
    await browser.close(); await app.close();
    writeFileSync(path.join(work, 'issue-relations-portal.json'), JSON.stringify({ completed, phase, checks, evidence, posts, errors, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedBusinessResponses: false, seededBusinessRows: false, fixtureMutationsSeparate: true, injectedFault: 'discard actual native 200 or revoke peer after actual commit', automaticWriteRetries: false, compensation: false, scope: 'PORTAL_SINGLE_BATCH_TYPED_RELATIONS', fullR02_2: false, productionEnabled: false, newUi: false }, null, 2));
  }
}
