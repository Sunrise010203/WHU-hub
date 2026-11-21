import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

// Native API acceptance only; this does not implement a portal dependency writer.
export async function verifyIssueDependenciesNative(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, native = adapter.config.giteaUrl;
  const source = await service.create(owner, { name: 'guarded-dependency-source', description: '', visibility: 'private' });
  const peer = await service.create(owner, { name: 'guarded-dependency-peer', description: '', visibility: 'private' });
  const roots = [source, peer].map(r => `/api/v1/repos/${r.owner}/${r.name}`);
  const fixture = async (root: string, suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  await service.setMember(owner, source, writer.user.login, 'write'); await service.setMember(owner, peer, writer.user.login, 'read');
  await service.setMember(owner, source, reader.user.login, 'read'); await service.setMember(owner, peer, reader.user.login, 'read');
  for (const root of roots) await fixture(root, '', 'PATCH', { has_issues: true, internal_tracker: { enable_issue_dependencies: true } });
  const nodes: any[] = [];
  const issue = async (root: string, title: string) => { const value = await fixture(root, '/issues', 'POST', { title, body: 'PRIVATE-SYNTHETIC-DEPENDENCY-BODY' }); const n = { root, id: value.id, number: value.number, title: value.title, body: value.body }; nodes.push(n); return n; };
  const a = await issue(roots[0], 'Source task'), b = await issue(roots[0], 'Second task'), c = await issue(roots[1], 'Private peer'), e = await issue(roots[0], 'Independent task');
  const base = (await fixture(roots[0], '')).default_branch;
  await fixture(roots[0], '/branches', 'POST', { new_branch_name: 'guarded-dependency-pull', old_branch_name: base });
  await fixture(roots[0], '/contents/dependency-fixture.txt', 'POST', { branch: 'guarded-dependency-pull', message: 'Synthetic dependency PR fixture', content: Buffer.from('Synthetic\n').toString('base64') });
  const pull = await fixture(roots[0], '/pulls', 'POST', { title: 'Synthetic dependency PR', body: 'PRIVATE-SYNTHETIC-DEPENDENCY-PR', base, head: 'guarded-dependency-pull' });
  const p = await fixture(roots[0], '/issues/' + pull.number), pr = { root: roots[0], id: p.id, number: p.number, title: p.title, body: p.body }; nodes.push(pr);
  const refs = await Promise.all(roots.map(root => fixture(root, '/git/refs')));
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Reliable native dependency acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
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
    const url = native + source.root + '/issues/' + source.number + '/dependencies/reliable' + suffix;
    const response = await fetch(url, { method, headers: { Authorization: auth.get(actor.user.id)!, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
    const text = await response.text(); requests.push({ actorId: actor.user.id, method, path: new URL(url).pathname, status: response.status });
    assert.equal(response.status, status, text.slice(0, 500)); assert.equal(response.headers.get('cache-control'), 'no-store, private');
    if (status === 200) { assert.equal(response.headers.get('x-gitea-issue-dependencies'), 'guarded-v1'); const value = JSON.parse(text); assert.equal(value.capability, 'issue-dependencies-guarded-v1'); assert.equal(value.complete, true); return value; }
    assert.equal(response.headers.get('x-gitea-issue-dependencies'), null); return JSON.parse(text);
  };
  const context = (actor: Identity, source: any, dep: any, status = 200) => call(actor, source, 'GET', '?dependency_id=' + dep.id, undefined, status);
  const change = (actor: Identity, source: any, dep: any, operation: 'add' | 'remove', revision: string, status = 200) => call(actor, source, 'POST', '', { dependency_id: dep.id, operation, expected_revision: revision }, status);
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS native dependency OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); await login(owner); await login(writer); await login(reader);
    assert.equal((await adapter.repo(writer, source.id)).permissions.write, true); assert.equal((await adapter.repo(writer, source.id)).permissions.admin, false);
    await step('ordinary non-admin writer uses real four-scope OAuth to read and add/remove a PR dependency with independent native readback', async () => {
      const before = await context(writer, a, pr); assert.equal(before.dependency.id, pr.id); assert.equal(before.dependency.kind, 'pull'); assert.equal(before.issue.repository_id, source.id); assert.deepEqual(before.dependencies, []);
      const after = await change(writer, a, pr, 'add', before.revision); assert.deepEqual(after.dependencies.map((x: any) => x.id), [pr.id]); assert.deepEqual((await fixture(a.root, '/issues/' + a.number + '/dependencies')).map((x: any) => x.id), [pr.id]);
      await change(writer, a, pr, 'add', before.revision, 409); await change(writer, a, pr, 'add', after.revision, 409);
      const removed = await change(writer, a, pr, 'remove', after.revision); assert.deepEqual(removed.dependencies, []);
      const reverse = await context(writer, pr, a); assert.equal(reverse.issue.kind, 'pull');
      const reverseAdded = await change(writer, pr, a, 'add', reverse.revision); assert.deepEqual(reverseAdded.dependencies.map((x: any) => x.id), [a.id]);
      assert.deepEqual((await context(writer, a, pr)).blocks.map((x: any) => x.id), [pr.id]); await change(writer, pr, a, 'remove', reverseAdded.revision); evidence.prAndRepeat = true;
    });
    await step('strict full inputs reject unknown and duplicate JSON, trailing documents and extra queries without native writes', async () => {
      const value = await context(writer, a, b), body = JSON.stringify({ dependency_id: b.id, operation: 'add', expected_revision: value.revision });
      for (const bad of [body.slice(0, -1) + ',"extra":true}', body.slice(0, -1) + ',"operation":"remove"}', body + '{}']) await call(writer, a, 'POST', '', bad, 400);
      await call(writer, a, 'GET', '?dependency_id=' + b.id + '&page=1', undefined, 400); await call(writer, a, 'GET', '?dependency_id=' + b.id + '&dependency_id=' + pr.id, undefined, 400);
      assert.deepEqual((await context(writer, a, b)).dependencies, []); evidence.strictInputNoWrites = true;
    });
    await step('cross-repository native dependencies share the old channel guard and reject three-node and self cycles', async () => {
      let value = await context(writer, a, b); await change(writer, a, b, 'add', value.revision);
      value = await context(writer, b, c); await change(writer, b, c, 'add', value.revision);
      value = await context(owner, c, a); await change(owner, c, a, 'add', value.revision, 409);
      value = await context(writer, e, e); await change(writer, e, e, 'add', value.revision, 409);
      const graph = await context(writer, b, c); assert.deepEqual(graph.blocks.map((x: any) => x.id), [a.id]); assert.deepEqual(graph.dependencies.map((x: any) => x.id), [c.id]); evidence.nativeCrossRepoCycle = true;
    });
    await step('read-only actor can inspect a complete authorized context but cannot mutate, and actual hidden peer revocation returns no partial graph or contents', async () => {
      const visible = await context(reader, a, c); await change(reader, a, c, 'add', visible.revision, 404);
      await service.setMember(owner, peer, writer.user.login, null);
      const hidden = await context(writer, b, a, 404); assert.deepEqual(Object.keys(hidden).sort(), ['message', 'url']); assert.doesNotMatch(JSON.stringify(hidden), /Private peer|PRIVATE-SYNTHETIC|guarded-dependency-peer|dependencies|blocks/);
      await change(writer, b, c, 'remove', (await context(owner, b, c)).revision, 404);
      await service.setMember(owner, peer, writer.user.login, 'read'); evidence.realHiddenRevocation = true;
    });
    await step('actual candidate state changes and an independent old REST edge invalidate prepared context without replaying another write', async () => {
      const before = await context(writer, e, c); await fixture(c.root, '/issues/' + c.number, 'PATCH', { state: 'closed' }); await change(writer, e, c, 'add', before.revision, 409);
      const old = await context(writer, e, b); await fixture(e.root, '/issues/' + e.number + '/dependencies', 'POST', { owner: peer.owner, repo: peer.name, index: c.number }); await change(writer, e, b, 'add', old.revision, 409);
      const live = await context(writer, e, c); assert.deepEqual(live.dependencies.map((x: any) => x.id), [c.id]); assert.equal(live.dependency.state, 'closed'); evidence.actualStateAndChannelChange = true;
    });
    await step('actor candidate and path identity confirmations are bound while real writer downgrade denies before mutation', async () => {
      const before = await context(writer, e, b); await change(owner, e, b, 'add', before.revision, 409); await change(writer, e, pr, 'add', before.revision, 409);
      await change(owner, c, b, 'add', (await context(owner, e, b)).revision, 409);
      await service.setMember(owner, source, writer.user.login, 'read'); await change(writer, e, b, 'add', before.revision, 404); await service.setMember(owner, source, writer.user.login, 'write'); evidence.realWriterDowngrade = true;
    });
    await step('actual source archive and dependency policy reject writes while read remains complete; disabled PR units fail closed', async () => {
      await fixture(roots[0], '', 'PATCH', { archived: true }); const archived = await context(owner, e, b); assert.equal(archived.repository_archived, true); await change(owner, e, b, 'add', archived.revision, 409); await fixture(roots[0], '', 'PATCH', { archived: false });
      await fixture(roots[0], '', 'PATCH', { has_issues: true, internal_tracker: { enable_issue_dependencies: false } }); const disabled = await context(owner, e, b); assert.equal(disabled.dependencies_enabled, false); await change(owner, e, b, 'add', disabled.revision, 422); await fixture(roots[0], '', 'PATCH', { has_issues: true, internal_tracker: { enable_issue_dependencies: true } });
      await fixture(roots[0], '', 'PATCH', { has_pull_requests: false }); await context(writer, e, pr, 404); await fixture(roots[0], '', 'PATCH', { has_pull_requests: true }); evidence.actualPolicies = true;
    });
    await step('original issue and PR content and both repositories refs are preserved and no portal dependency consumer is claimed', async () => {
      for (const node of nodes) { const value = await fixture(node.root, '/issues/' + node.number); assert.equal(value.id, node.id); assert.equal(value.title, node.title); assert.equal(value.body, node.body); }
      assert.deepEqual(await Promise.all(roots.map(root => fixture(root, '/git/refs'))), refs); assert.deepEqual(errors, []); evidence.refsAndBodiesPreserved = true;
    });
    completed = true; return `Native guarded dependencies OAuth: ${checks.length} groups`;
  } finally {
    auth.clear(); await browser.close(); await app.close();
    writeFileSync(path.join(work, 'issue-dependencies-native.json'), JSON.stringify({ completed, phase, checks, evidence, errors, requests, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, fixtureMutationsSeparate: true, scope: 'NATIVE_DEPENDENCY_API_ONLY_NOT_PORTAL_CONSUMER', fullR02_2: false, unknownReplayImplemented: false, productionEnabled: false, newUi: false }, null, 2));
  }
}
