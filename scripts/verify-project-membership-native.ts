import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { parseMembershipContext } from '../server/project-membership-contract';

// Native candidate acceptance, not a portal membership writer or UNKNOWN recovery.
export async function verifyProjectMembershipNative(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>) {
  const origin = adapter.config.portalOrigin, native = adapter.config.giteaUrl;
  const repo = await service.create(owner, { name: 'guarded-project-membership', description: '', visibility: 'private' });
  await service.setMember(owner, repo, writer.user.login, 'write');
  await service.setMember(owner, repo, reader.user.login, 'read');
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const fixture = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) }) })).data;
  const project = await fixture('/projects', 'POST', { title: 'Explicit positions', template_type: 'none', card_type: 'text_only' });
  const control = await fixture('/projects', 'POST', { title: 'Control membership', template_type: 'none', card_type: 'text_only' });
  const nodes: any[] = [];
  for (const title of ['First card', 'Second card', 'Rank boundary card', 'Concurrent card']) nodes.push(await fixture('/issues', 'POST', { title, body: 'PRIVATE-SYNTHETIC-MEMBERSHIP-' + title }));
  const [a, b, d, concurrent] = nodes;
  const base = (await fixture('')).default_branch;
  await fixture('/branches', 'POST', { new_branch_name: 'membership-fixture', old_branch_name: base });
  await fixture('/contents/membership-fixture.txt', 'POST', { branch: 'membership-fixture', message: 'Synthetic membership fixture', content: Buffer.from('Synthetic\n').toString('base64') });
  const pull = await fixture('/pulls', 'POST', { title: 'Native member pull', body: 'PRIVATE-SYNTHETIC-MEMBER-PR', base, head: 'membership-fixture' });
  const pr = await fixture('/issues/' + pull.number); nodes.push(pr);
  const refs = await fixture('/git/refs');
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Reliable native membership acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const auth = new Map<number, string>(), checks: string[] = [], requests: any[] = [], errors: string[] = [];
  const evidence: Record<string, unknown> = {};
  let completed = false, phase = 'startup', nativeSuccessCount = 0, decodedSuccessCount = 0;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'membership-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const target = new URL(String(url)); assert.equal(target.origin, new URL(native).origin);
    const response = await fetch(url, init);
    if (target.pathname === '/api/v1/user' && response.status === 200) {
      const id = (await response.clone().json()).id, authorization = new Headers(init?.headers).get('Authorization');
      if ([owner, writer, reader].some(x => x.user.id === id) && authorization) auth.set(id, authorization);
    }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const page = await browser.newPage(); page.on('pageerror', err => errors.push(err.message)); page.setDefaultTimeout(20000);
    const redirect = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location);
    assert.equal(redirect.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    assert.equal((await (await page.request.get(origin + '/api/portal/v1/me')).json()).user.id, actor.user.id); assert.ok(auth.get(actor.user.id));
  };
  const call = async (actor: Identity, id: number, method: string, body?: unknown, status = 200, query = '') => {
    const suffix = `/projects/${id}/membership/reliable` + query;
    const response = await fetch(native + root + suffix, { method, redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { Authorization: auth.get(actor.user.id)!, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
    const data = new Uint8Array(await response.arrayBuffer()), raw = new TextDecoder('utf-8', { fatal: true }).decode(data);
    requests.push({ actorId: actor.user.id, method, path: root + suffix, status: response.status });
    assert.equal(response.status, status, raw.slice(0, 500));
    if (status !== 200) { assert.equal(response.headers.get('x-gitea-project-membership'), null); return JSON.parse(raw); }
    assert.equal(response.headers.get('cache-control'), 'no-store, private'); assert.equal(response.headers.get('x-gitea-project-membership'), 'guarded-v1');
    nativeSuccessCount++;
    const targetId = method === 'GET' ? Number(new URLSearchParams(query).get('target_id')) : body && typeof body === 'object' && 'target_id' in body ? Number(body.target_id) : 0;
    const value = parseMembershipContext({ status: response.status, headers: response.headers, data }, { repositoryId: repo.id, owner: repo.owner, repository: repo.name, projectId: id, targetId });
    decodedSuccessCount++; assert.equal(value.capability, 'project-membership-guarded-v1'); assert.equal(value.complete, true);
    assert.equal(value.project_id, id); assert.equal(value.repository_id, repo.id); assert.match(value.revision, /^[0-9a-f]{64}$/);
    for (const row of [...value.members, ...value.other_memberships]) {
      assert.match(row.sorting, /^(0|-?[1-9][0-9]*)$/); assert.equal(BigInt(row.sorting).toString(), row.sorting);
      assert.equal(row.column_id === null, row.unassigned);
    }
    return value;
  };
  const context = (actor = writer, target = 0, id = project.id, status = 200) => call(actor, id, 'GET', undefined, status, '?target_id=' + target);
  const change = (before: any, input: Record<string, unknown>, actor = writer, status = 200) => call(actor, before.project_id, 'POST', { ...input, expected_revision: before.revision }, status);
  const mutate = async (input: Record<string, unknown>, target = 0, id = project.id, actor = writer) => change(await context(actor, target, id), input, actor);
  const unassigned = { unassigned: true, column_id: 0 };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS native membership OAuth: ' + name); };
  let first: any, second: any, controlRow: any;
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    await login(owner); await login(writer); await login(reader);
    assert.equal((await adapter.repo(writer, repo.id)).permissions.write, true); assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false);
    await step('real four-scope nonadmin writer creates true no-column Issue and PR memberships without SQL or default creation', async () => {
      const empty = await context(); assert.deepEqual(empty.columns, []); assert.deepEqual(await context(), empty);
      for (const node of [a, b, pr]) {
        const value = await mutate({ operation: 'attach', target_id: node.id, position: unassigned }, node.id);
        const row = value.members.find((r: any) => r.issue_id === node.id); assert.equal(row.unassigned, true); assert.equal(row.column_id, null); assert.equal(row.stored_column_id, 0);
        assert.deepEqual(value.columns, []); assert.equal(value.issues.find((r: any) => r.issue.id === node.id).issue.kind, node === pr ? 'pull' : 'issue');
      }
      assert.equal((await fixture('/issues/' + pr.number)).projects.some((p: any) => p.id === project.id), true);
      assert.deepEqual(await fixture(`/projects/${project.id}/columns`), []); evidence.realUnassignedIssueAndPR = true;
    });
    await step('real placement and lossless rank overflow guard precede exact complete order', async () => {
      first = await fixture(`/projects/${project.id}/columns`, 'POST', { title: 'First' });
      second = await fixture(`/projects/${project.id}/columns`, 'POST', { title: 'Destination' });
      for (const node of [a, b]) await mutate({ operation: 'place', target_id: node.id, position: { unassigned: false, column_id: first.id } }, node.id);
      await fixture(`/projects/${project.id}/issues/${a.id}/move`, 'POST', `{"column_id":${first.id},"sorting":9223372036854775807}`);
      const full = await context(writer, d.id); assert.equal(full.members.find((r: any) => r.issue_id === a.id).sorting, '9223372036854775807');
      await change(full, { operation: 'attach', target_id: d.id, position: { unassigned: false, column_id: first.id } }, writer, 422);
      assert.equal((await context()).members.some((r: any) => r.issue_id === d.id), false);
      const ordered = await mutate({ operation: 'reorder', column_id: first.id, issue_ids: [b.id, a.id] });
      assert.equal(ordered.members.find((r: any) => r.issue_id === b.id).sorting, '0'); assert.equal(ordered.members.find((r: any) => r.issue_id === a.id).sorting, '1');
      assert.deepEqual((await fixture(`/projects/${project.id}/columns/${first.id}/issues`)).map((r: any) => r.id), [b.id, a.id]);
      await change(ordered, { operation: 'reorder', column_id: first.id, issue_ids: [a.id] }, writer, 409);
      await change(ordered, { operation: 'reorder', column_id: first.id, issue_ids: [a.id, a.id] }, writer, 409);
      evidence.losslessOverflowAndCompleteOrder = true;
    });
    await step('old native movement clears explicit unassigned and control membership remains native and unchanged', async () => {
      const value = await mutate({ operation: 'attach', target_id: a.id, position: unassigned }, a.id, control.id);
      controlRow = value.members.find((r: any) => r.issue_id === a.id);
      await fixture(`/projects/${project.id}/issues/${pr.id}/move`, 'POST', { column_id: first.id, sorting: 2 });
      const current = await context(); const row = current.members.find((r: any) => r.issue_id === pr.id);
      assert.equal(row.unassigned, false); assert.equal(row.column_id, first.id); assert.deepEqual(current.other_memberships, [controlRow]);
      const legacyRows = await fixture(`/projects/${project.id}/columns/${first.id}/issues`);
      assert.equal(legacyRows.some((r: any) => Object.hasOwn(r, 'sorting')), false); evidence.oldRankContractRemainsInsufficient = true;
    });
    await step('actor target content and other-Project membership changes invalidate confirmations before write', async () => {
      const before = await context(writer, d.id);
      await change(before, { operation: 'attach', target_id: d.id, position: unassigned }, owner, 409);
      await change(before, { operation: 'attach', target_id: concurrent.id, position: unassigned }, writer, 409);
      await fixture('/issues/' + d.number, 'PATCH', { body: 'Changed native body' });
      await change(before, { operation: 'attach', target_id: d.id, position: unassigned }, writer, 409);
      await fixture('/issues/' + d.number, 'PATCH', { body: d.body });
      const prepared = await context(writer, d.id);
      await mutate({ operation: 'attach', target_id: d.id, position: unassigned }, d.id, control.id);
      await change(prepared, { operation: 'attach', target_id: d.id, position: unassigned }, writer, 409);
      await mutate({ operation: 'detach', target_id: d.id }, d.id, control.id);
      assert.equal((await context()).members.some((r: any) => r.issue_id === d.id), false); evidence.staleGuards = true;
    });
    await step('real reader downgrade and revoked private access reject current writes and hidden contexts', async () => {
      const before = await context(reader, d.id);
      await change(before, { operation: 'attach', target_id: d.id, position: unassigned }, reader, 403);
      const live = await context(writer, d.id); await service.setMember(owner, repo, writer.user.login, 'read');
      await change(live, { operation: 'attach', target_id: d.id, position: unassigned }, writer, 403);
      await service.setMember(owner, repo, writer.user.login, null);
      const hidden = await context(writer, d.id, project.id, 404); assert.doesNotMatch(JSON.stringify(hidden), /PRIVATE-SYNTHETIC|First card|Native member pull/);
      await change(live, { operation: 'attach', target_id: d.id, position: unassigned }, writer, 404);
      await service.setMember(owner, repo, writer.user.login, 'write'); evidence.currentRevocation = true;
    });
    await step('archive closed Project and each disabled unit deny writes while historical authorized reads remain explicit', async () => {
      await fixture('', 'PATCH', { archived: true }); const archived = await context(); assert.equal(archived.repository_archived, true);
      await change(archived, { operation: 'delete-project' }, writer, 423); await fixture('', 'PATCH', { archived: false });
      await fixture(`/projects/${project.id}`, 'PATCH', { state: 'closed' });
      await change(await context(writer, d.id), { operation: 'attach', target_id: d.id, position: unassigned }, writer, 409);
      await fixture(`/projects/${project.id}`, 'PATCH', { state: 'open' });
      for (const field of ['has_issues', 'has_pull_requests', 'has_projects']) {
        const before = await context(writer, d.id); await fixture('', 'PATCH', { [field]: false });
        const expected = field === 'has_projects' ? 403 : 404;
        await context(writer, d.id, project.id, expected); await change(before, { operation: 'attach', target_id: d.id, position: unassigned }, writer, expected);
        await fixture('', 'PATCH', { [field]: true });
      }
      evidence.currentArchiveClosedAndUnits = true;
    });
    await step('strict native query JSON duplicate unknown trailing and size validation has no side effects', async () => {
      const before = await context(writer, d.id), body = JSON.stringify({ operation: 'attach', target_id: d.id, position: unassigned, expected_revision: before.revision });
      for (const bad of [body.slice(0, -1) + ',"extra":true}', body.slice(0, -1) + ',"operation":"delete-project"}', body + '{}']) await call(writer, project.id, 'POST', bad, 400);
      await call(writer, project.id, 'POST', ' '.repeat(64 * 1024 + 1), 413);
      for (const query of ['?target_id=01', '?target_id=0&page=1', '?target_id=0&target_id=1']) await call(writer, project.id, 'GET', undefined, 400, query);
      assert.deepEqual(await context(writer, d.id), before); evidence.strictInputs = true;
    });
    await step('explicit default-column deletion moves complete members to a real column then true unassigned; detach preserves PR', async () => {
      const noDefault = await context();
      await fixture(`/projects/${project.id}/columns/${first.id}/default`, 'POST');
      await change(noDefault, { operation: 'delete-column', column_id: first.id, position: unassigned }, writer, 409);
      const before = await context(); assert.equal(before.columns.find((r: any) => r.id === first.id).default, true);
      const moved = await change(before, { operation: 'delete-column', column_id: first.id, position: { unassigned: false, column_id: second.id } });
      assert.equal(moved.columns.find((r: any) => r.id === second.id).default, true); assert.equal(moved.members.length, 3);
      assert.ok(moved.members.every((r: any) => r.column_id === second.id && r.unassigned === false));
      const cleared = await change(moved, { operation: 'delete-column', column_id: second.id, position: unassigned });
      assert.deepEqual(cleared.columns, []); assert.ok(cleared.members.every((r: any) => r.column_id === null && r.unassigned === true));
      const detached = await mutate({ operation: 'detach', target_id: pr.id }, pr.id); assert.equal(detached.members.some((r: any) => r.issue_id === pr.id), false);
      assert.deepEqual((await context(writer, a.id, control.id)).members, [controlRow]); assert.equal((await fixture('/issues/' + pr.number)).id, pr.id); evidence.explicitDeletionAndDetach = true;
    });
    await step('two real concurrent requests have one winner and exact native state survives a real process restart', async () => {
      const before = await context(writer, concurrent.id), body = { operation: 'attach', target_id: concurrent.id, position: unassigned, expected_revision: before.revision };
      const results = await Promise.all([0, 1].map(async () => {
        const response = await fetch(native + root + `/projects/${project.id}/membership/reliable`, { method: 'POST', headers: { Authorization: auth.get(writer.user.id)!, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const data = new Uint8Array(await response.arrayBuffer()); requests.push({ actorId: writer.user.id, method: 'POST', status: response.status, concurrent: true });
        if (response.status === 200) {
          nativeSuccessCount++;
          const v = parseMembershipContext({ status: response.status, headers: response.headers, data }, { repositoryId: repo.id, owner: repo.owner, repository: repo.name, projectId: project.id, targetId: concurrent.id });
          decodedSuccessCount++; assert.equal(v.members.filter(r => r.issue_id === concurrent.id).length, 1);
        }
        return response.status;
      }));
      assert.deepEqual(results.sort(), [200, 409]); const applied = await context(reader, concurrent.id);
      await restartNative(); assert.deepEqual(await context(reader, concurrent.id), applied); evidence.realConcurrentAndRestart = true;
    });
    await step('closed Project deletion preserves all Issue PR content state refs and other Project members; missing is only current observation', async () => {
      await fixture(`/projects/${project.id}`, 'PATCH', { state: 'closed' });
      const deleted = await mutate({ operation: 'delete-project' }); assert.equal(deleted.exists, false); assert.equal(deleted.project, null);
      assert.deepEqual(deleted.columns, []); assert.deepEqual(deleted.members, []); assert.deepEqual(await context(), deleted);
      assert.deepEqual((await context(writer, a.id, control.id)).members, [controlRow]);
      for (const node of nodes) {
        const current = await fixture('/issues/' + node.number); assert.equal(current.id, node.id); assert.equal(current.title, node.title); assert.equal(current.body, node.body); assert.equal(current.state, node.state); assert.equal(current.ref, node.ref);
      }
      assert.equal((await fixture('/pulls/' + pr.number)).merged, false); assert.deepEqual(await fixture('/git/refs'), refs); assert.deepEqual(errors, []);
      evidence.preservation = true; evidence.missingNotCausalDeletionProof = true;
    });
    assert.ok(nativeSuccessCount > 0); assert.equal(decodedSuccessCount, nativeSuccessCount);
    completed = true; return `Native guarded Project membership OAuth: ${checks.length} groups`;
  } finally {
    auth.clear(); await browser.close(); await app.close();
    writeFileSync(path.join(work, 'project-membership-native.json'), JSON.stringify({ completed, phase, checks, evidence, errors, requests, nativeSuccessCount, decodedSuccessCount, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, fixtureMutationsSeparate: true, scope: 'NATIVE_PROJECT_MEMBERSHIP_API_AND_PORTAL_DECODER_ONLY_NOT_PORTAL_WRITER', fullR02_3: false, unknownReplayImplemented: false, productionEnabled: false, newUi: false }, null, 2));
  }
}
