import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

// Native typed relation acceptance; not a portal relation writer.
export async function verifyIssueRelationsNative(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>) {
  const origin = adapter.config.portalOrigin, native = adapter.config.giteaUrl;
  const source = await service.create(owner, { name: 'guarded-relation-source', description: '', visibility: 'private' });
  const peer = await service.create(owner, { name: 'guarded-relation-peer', description: '', visibility: 'private' });
  const roots = [source, peer].map(r => `/api/v1/repos/${r.owner}/${r.name}`);
  const fixture = async (root: string, suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  await service.setMember(owner, source, writer.user.login, 'write'); await service.setMember(owner, peer, writer.user.login, 'write');
  await service.setMember(owner, source, reader.user.login, 'read'); await service.setMember(owner, peer, reader.user.login, 'read');
  for (const root of roots) await fixture(root, '', 'PATCH', { has_issues: true, internal_tracker: { enable_issue_dependencies: true } });
  const nodes: any[] = [];
  const issue = async (root: string, title: string) => { const value = await fixture(root, '/issues', 'POST', { title, body: 'PRIVATE-SYNTHETIC-RELATION-BODY' }); const n = { root, id: value.id, number: value.number, title: value.title, body: value.body }; nodes.push(n); return n; };
  const a = await issue(roots[0], 'Source task'), b = await issue(roots[0], 'Second task'), c = await issue(roots[1], 'Private peer'), e = await issue(roots[0], 'Independent task');
  const base = (await fixture(roots[0], '')).default_branch;
  await fixture(roots[0], '/branches', 'POST', { new_branch_name: 'guarded-relation-pull', old_branch_name: base });
  await fixture(roots[0], '/contents/relation-fixture.txt', 'POST', { branch: 'guarded-relation-pull', message: 'Synthetic relation PR fixture', content: Buffer.from('Synthetic\n').toString('base64') });
  const pull = await fixture(roots[0], '/pulls', 'POST', { title: 'Synthetic relation PR', body: 'PRIVATE-SYNTHETIC-RELATION-PR', base, head: 'guarded-relation-pull' });
  const p = await fixture(roots[0], '/issues/' + pull.number), pr = { root: roots[0], id: p.id, number: p.number, title: p.title, body: p.body }; nodes.push(pr);
  await fixture(b.root, '/issues/' + b.number + '/dependencies', 'POST', { owner: source.owner, repo: source.name, index: e.number });
  const refs = await Promise.all(roots.map(root => fixture(root, '/git/refs')));
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Reliable native relation acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const auth = new Map<number, string>(), requests: any[] = [], checks: string[] = [], errors: string[] = [], evidence: Record<string, unknown> = {};
  let completed = false, phase = 'startup';
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'dependencies-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)); assert.equal(target.origin, new URL(native).origin);
    const response = await fetch(url, init);
    if (target.pathname === '/api/v1/user' && response.status === 200) {
      const id = (await response.clone().json()).id, authorization = new Headers(init?.headers).get('Authorization');
      if ([owner, writer, reader].some(x => x.user.id === id) && authorization) auth.set(id, authorization);
    }
    return response;
  } }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const page = await browser.newPage(); page.on('pageerror', err => errors.push(err.message)); page.setDefaultTimeout(20000);
    const redirect = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location); assert.equal(redirect.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); assert.equal((await (await page.request.get(origin + '/api/portal/v1/me')).json()).user.id, actor.user.id); assert.ok(auth.get(actor.user.id));
    return page;
  };
  const call = async (actor: Identity, source: any, method: string, suffix = '', body?: unknown, status = 200) => {
    const url = native + source.root + '/issues/' + source.number + '/relations/reliable' + suffix;
    const response = await fetch(url, { method, headers: { Authorization: auth.get(actor.user.id)!, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
    const text = await response.text(); requests.push({ actorId: actor.user.id, method, path: new URL(url).pathname, status: response.status });
    assert.equal(response.status, status, text.slice(0, 500)); assert.equal(response.headers.get('cache-control'), 'no-store, private');
    if (status === 200) { assert.equal(response.headers.get('x-gitea-issue-relations'), 'guarded-v1'); const value = JSON.parse(text); assert.equal(value.capability, 'issue-relations-guarded-v1'); assert.equal(value.complete, true); return value; }
    assert.equal(response.headers.get('x-gitea-issue-relations'), null); return JSON.parse(text);
  };
  const context = (actor: Identity, source: any, dep: any, status = 200) => call(actor, source, 'GET', '?target_id=' + dep.id, undefined, status);
  const change = (actor: Identity, source: any, dep: any, type: 'parent' | 'duplicate' | 'related', operation: 'add' | 'remove', revision: string, status = 200) => call(actor, source, 'POST', '', { target_id: dep.id, type, operation, expected_revision: revision }, status);
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS native relation OAuth: ' + name); };
  const edges = (v: any) => v.relations.map((x: any) => [x.type, x.source.id, x.target.id]);
  const mutate = async (actor: Identity, source: any, target: any, type: 'parent' | 'duplicate' | 'related', operation: 'add' | 'remove', status = 200) => change(actor, source, target, type, operation, (await context(actor, source, target)).revision, status);
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); await login(owner); await login(writer); await login(reader);
    assert.equal((await adapter.repo(writer, source.id)).permissions.write, true); assert.equal((await adapter.repo(writer, source.id)).permissions.admin, false);
    const dependenciesBefore = await Promise.all(nodes.map(n => fixture(n.root, '/issues/' + n.number + '/dependencies')));
    const states = new Map(nodes.map(n => [n.id, 'open']));
    await step('ordinary four-scope OAuth writer adds and removes all three native types including PR and cross-repository endpoints', async () => {
      for (const type of ['parent', 'duplicate', 'related'] as const) {
        const before = await context(writer, pr, c); assert.equal(before.issue.kind, 'pull'); assert.equal(before.target.id, c.id); assert.equal(before.target.repository_id, peer.id);
        const after = await change(writer, pr, c, type, 'add', before.revision);
        const row = type === 'related' && pr.id > c.id ? [type, c.id, pr.id] : [type, pr.id, c.id]; assert.deepEqual(edges(after), [row]);
        assert.deepEqual(edges(await context(reader, c, pr)), [row]);
        await change(writer, pr, c, type, 'add', before.revision, 409); await change(writer, pr, c, type, 'add', after.revision, 409);
        assert.deepEqual(edges(await mutate(writer, pr, c, type, 'remove')), []);
        const reverse = await mutate(writer, c, pr, type, 'add'); assert.equal(reverse.target.kind, 'pull');
        assert.equal((await context(reader, pr, c)).relations.length, 1); await mutate(writer, c, pr, type, 'remove');
      }
      evidence.nonAdminTypedPRRoundTrips = true;
    });
    await step('canonical related is symmetric and reverse-removable while related triangles remain valid', async () => {
      await mutate(writer, a, b, 'related', 'add'); await mutate(writer, b, c, 'related', 'add'); await mutate(writer, c, a, 'related', 'add');
      await mutate(writer, b, a, 'related', 'add', 409);
      assert.equal((await mutate(writer, b, a, 'related', 'remove')).relations.length, 1);
      assert.deepEqual(edges(await context(reader, a, b)), [['related', a.id, c.id]]);
      await mutate(writer, b, c, 'related', 'remove'); await mutate(writer, a, c, 'related', 'remove'); evidence.symmetricCanonical = true;
    });
    await step('parent and duplicate have independent single-target acyclic graphs without implicit reparenting or closure', async () => {
      for (const type of ['parent', 'duplicate'] as const) {
        await mutate(writer, a, b, type, 'add'); await mutate(writer, b, c, type, 'add');
        await mutate(writer, c, a, type, 'add', 409); await mutate(writer, a, e, type, 'add', 409); await mutate(writer, e, e, type, 'add', 400);
      }
      assert.equal((await fixture(a.root, '/issues/' + a.number)).state, 'open');
      for (const type of ['parent', 'duplicate'] as const) { await mutate(writer, a, b, type, 'remove'); await mutate(writer, b, c, type, 'remove'); }
      evidence.independentAcyclicSingleTarget = true;
    });
    await step('complete child progress follows actual Issue and PR state without propagating state', async () => {
      await mutate(writer, a, c, 'parent', 'add'); await mutate(writer, pr, c, 'parent', 'add');
      const before = await context(writer, c, e); assert.deepEqual(before.children, { open: 2, closed: 0, total: 2 });
      await fixture(a.root, '/issues/' + a.number, 'PATCH', { state: 'closed' }); states.set(a.id, 'closed');
      await change(writer, c, e, 'related', 'add', before.revision, 409);
      const after = await context(reader, c, e); assert.deepEqual(after.children, { open: 1, closed: 1, total: 2 }); assert.equal(after.issue.state, 'open');
      assert.equal(after.relations.find((x: any) => x.source.id === pr.id).source.kind, 'pull');
      await fixture(a.root, '/issues/' + a.number, 'PATCH', { state: 'open' }); states.set(a.id, 'open');
      await mutate(writer, a, c, 'parent', 'remove'); await mutate(writer, pr, c, 'parent', 'remove'); evidence.currentChildStates = true;
    });
    await step('reader cannot write; actual target downgrade denies parent and related but permits explicit duplicate with read', async () => {
      const prepared = await context(writer, a, c); await change(reader, a, c, 'duplicate', 'add', (await context(reader, a, c)).revision, 404);
      await service.setMember(owner, peer, writer.user.login, 'read');
      for (const type of ['parent', 'related'] as const) await change(writer, a, c, type, 'add', prepared.revision, 404);
      await mutate(writer, a, c, 'duplicate', 'add'); await mutate(writer, a, c, 'duplicate', 'remove');
      await service.setMember(owner, peer, writer.user.login, 'write'); evidence.currentTargetPolicy = true;
    });
    await step('actual hidden existing peer revocation rejects whole context and mutation without private details', async () => {
      await mutate(writer, a, c, 'related', 'add'); const before = await context(writer, a, b);
      await service.setMember(owner, peer, writer.user.login, null);
      const hidden = await context(writer, a, b, 404); assert.deepEqual(Object.keys(hidden).sort(), ['message', 'url']);
      assert.doesNotMatch(JSON.stringify(hidden), /Private peer|PRIVATE-SYNTHETIC|guarded-relation-peer|relations|children/);
      await change(writer, a, b, 'parent', 'add', before.revision, 404);
      await service.setMember(owner, peer, writer.user.login, 'write'); await mutate(writer, a, c, 'related', 'remove'); evidence.hiddenCompleteDenial = true;
    });
    await step('actor source target and external graph confirmations bind revision and actual source downgrade denies write', async () => {
      const before = await context(writer, a, b);
      await change(owner, a, b, 'parent', 'add', before.revision, 409); await change(writer, a, pr, 'parent', 'add', before.revision, 409);
      await change(writer, e, b, 'parent', 'add', before.revision, 409);
      await mutate(owner, a, c, 'related', 'add'); await change(writer, a, b, 'parent', 'add', before.revision, 409); await mutate(owner, a, c, 'related', 'remove');
      const live = await context(writer, a, b); await service.setMember(owner, source, writer.user.login, 'read');
      await change(writer, a, b, 'duplicate', 'add', live.revision, 404); await service.setMember(owner, source, writer.user.login, 'write'); evidence.currentSourceAndRevision = true;
    });
    await step('actual source and target archives remain readable nonwritable; disabled Issue and PR units fail closed', async () => {
      for (const i of [0, 1]) {
        await fixture(roots[i], '', 'PATCH', { archived: true }); const value = await context(writer, a, c);
        assert.equal(i === 0 ? value.repository_archived : value.target_repository_archived, true); await change(writer, a, c, 'duplicate', 'add', value.revision, 409);
        await fixture(roots[i], '', 'PATCH', { archived: false });
      }
      await fixture(roots[0], '', 'PATCH', { has_pull_requests: false }); await context(writer, a, pr, 404); await fixture(roots[0], '', 'PATCH', { has_pull_requests: true });
      await fixture(roots[1], '', 'PATCH', { has_issues: false }); await context(writer, a, c, 404); await fixture(roots[1], '', 'PATCH', { has_issues: true }); evidence.archivedAndUnitPolicies = true;
    });
    await step('strict JSON query and size checks reject invalid inputs without writes', async () => {
      const value = await context(writer, a, b), body = JSON.stringify({ target_id: b.id, type: 'related', operation: 'add', expected_revision: value.revision });
      for (const bad of [body.slice(0, -1) + ',"extra":true}', body.slice(0, -1) + ',"type":"parent"}', body + '{}']) await call(writer, a, 'POST', '', bad, 400);
      await call(writer, a, 'POST', '', JSON.stringify({ target_id: b.id, type: 'related', operation: 'add', expected_revision: 'a'.repeat(5000) }), 413);
      for (const query of ['?target_id=' + b.id + '&page=1', '?target_id=' + b.id + '&target_id=' + pr.id, '?target_id=0' + b.id]) await call(writer, a, 'GET', query, undefined, 400);
      assert.deepEqual(edges(await context(reader, a, b)), []); evidence.strictInputs = true;
    });
    await step('concurrent real native requests cannot commit a parent cycle and typed rows survive actual native restart', async () => {
      const ca = await context(writer, a, b), cb = await context(writer, b, a);
      const responses = await Promise.all([[a, b, ca], [b, a, cb]].map(async ([s, t, v]) => {
        const response = await fetch(native + s.root + '/issues/' + s.number + '/relations/reliable', { method: 'POST', headers: { Authorization: auth.get(writer.user.id)!, 'Content-Type': 'application/json' }, body: JSON.stringify({ target_id: t.id, type: 'parent', operation: 'add', expected_revision: v.revision }) });
        requests.push({ actorId: writer.user.id, method: 'POST', path: s.root + '/issues/' + s.number + '/relations/reliable', status: response.status, concurrent: true }); await response.text(); return response.status;
      }));
      assert.deepEqual(responses.sort(), [200, 409]); const before = await context(reader, a, b); assert.equal(before.relations.length, 1);
      await restartNative(); assert.deepEqual(await context(reader, a, b), before);
      const edge = before.relations[0]; await mutate(writer, edge.source.id === a.id ? a : b, edge.target.id === a.id ? a : b, 'parent', 'remove'); evidence.realConcurrentAndRestart = true;
    });
    await step('original Issue PR titles bodies states merge status refs and dependencies remain unchanged', async () => {
      for (const node of nodes) { const v = await fixture(node.root, '/issues/' + node.number); assert.equal(v.id, node.id); assert.equal(v.title, node.title); assert.equal(v.body, node.body); assert.equal(v.state, states.get(node.id)); assert.deepEqual(edges(await context(owner, node, a)), []); }
      assert.equal((await fixture(pr.root, '/pulls/' + pr.number)).merged, false);
      assert.deepEqual(await Promise.all(roots.map(root => fixture(root, '/git/refs'))), refs);
      assert.deepEqual(await Promise.all(nodes.map(n => fixture(n.root, '/issues/' + n.number + '/dependencies'))), dependenciesBefore); assert.deepEqual(errors, []); evidence.preservation = true;
    });
    completed = true; return `Native guarded typed relations OAuth: ${checks.length} groups`;
  } finally {
    auth.clear(); await browser.close(); await app.close();
    writeFileSync(path.join(work, 'issue-relations-native.json'), JSON.stringify({ completed, phase, checks, evidence, errors, requests, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, fixtureMutationsSeparate: true, scope: 'NATIVE_TYPED_RELATIONS_API_ONLY_NOT_PORTAL_CONSUMER', fullR02_2: false, unknownReplayImplemented: false, productionEnabled: false, newUi: false }, null, 2));
  }
}
