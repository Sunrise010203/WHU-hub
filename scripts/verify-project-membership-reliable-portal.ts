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
import type { MembershipEdit } from '../shared/project-membership';
import { verifyProjectMembershipCrash } from './verify-project-membership-crash';

export async function verifyProjectMembershipReliablePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>, manager: Identity) {
  const origin = adapter.config.portalOrigin, native = adapter.config.giteaUrl;
  const repo = await service.create(owner, { name: 'membership-portal-source', description: '', visibility: 'private' });
  for (const actor of [writer, reader]) await service.setMember(owner, repo, actor.user.login, actor === writer ? 'write' : 'read');
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const fixture = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) }) })).data;
  const project = await fixture('/projects', 'POST', { title: 'Portal membership', template_type: 'none', card_type: 'text_only' });
  const control = await fixture('/projects', 'POST', { title: 'Native control', template_type: 'none', card_type: 'text_only' });
  const nodes: any[] = [];
  const issue = async (title: string) => { const n = await fixture('/issues', 'POST', { title, body: 'PRIVATE-SYNTHETIC-MEMBER-BODY-' + title }); nodes.push(n); return n; };
  const a = await issue('First member'), b = await issue('Second member'), c = await issue('Third member'), loss = await issue('Lost response'), revoke = await issue('Revoked result'), race = await issue('Concurrent member'), tail = await issue('Undispatched suffix');
  const branch = (await fixture('')).default_branch;
  await fixture('/branches', 'POST', { new_branch_name: 'portal-membership-pull', old_branch_name: branch });
  await fixture('/contents/membership.txt', 'POST', { branch: 'portal-membership-pull', message: 'Synthetic member fixture', content: Buffer.from('Synthetic\n').toString('base64') });
  const pull = await fixture('/pulls', 'POST', { title: 'Synthetic member PR', body: 'PRIVATE-SYNTHETIC-MEMBER-PR', base: branch, head: 'portal-membership-pull' });
  const pr = await fixture('/issues/' + pull.number); nodes.push(pr);
  const refs = await fixture('/git/refs');
  const nativeChange = async (id: number, edit: Record<string, unknown>, target = 0) => {
    const route = `/projects/${id}/membership/reliable`, before = await fixture(route + '?target_id=' + target);
    return fixture(route, 'POST', { ...edit, expected_revision: before.revision });
  };
  const none = { unassigned: true, columnId: 0 } as const, nativeNone = { unassigned: true, column_id: 0 };
  const controlBefore = await nativeChange(control.id, { operation: 'attach', target_id: a.id, position: nativeNone }, a.id);
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Reliable membership portal acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const file = path.join(work, 'membership-portal-security.sqlite'), checks: string[] = [], posts: any[] = [], errors: string[] = [], evidence: Record<string, unknown> = {};
  let phase = 'startup', completed = false, fault: 'none' | 'loss' | 'revoke' = 'none', raceOnWrite = 0, completedOperation = '', first: any, second: any;
  const open = (enabled: boolean) => createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_PROJECTS_NATIVE_MEMBERSHIP_ENABLED: String(enabled), SECURITY_DB_PATH: file, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite'), AGENT_ENABLED: 'false' }, fetch: async (url, init) => {
    const target = new URL(String(url)); assert.equal(target.origin, new URL(native).origin);
    const isWrite = init?.method === 'POST' && target.pathname.endsWith('/membership/reliable');
    const record = isWrite ? { path: target.pathname, status: 0 } : undefined; if (record) posts.push(record);
    if (isWrite && posts.length === raceOnWrite) { raceOnWrite = 0; await nativeChange(project.id, { operation: 'attach', target_id: race.id, position: nativeNone }, race.id); evidence.realConcurrentNativeChange = true; }
    const response = await fetch(url, init); if (record) record.status = response.status;
    if (isWrite && response.status === 200 && (fault === 'loss' || fault === 'revoke')) {
      const selected = fault; fault = 'none';
      if (selected === 'loss') { await response.body?.cancel(); evidence.actualDiscardedNative200 = true; throw Error('Synthetic transport loss after actual native membership commit'); }
      await service.setMember(owner, repo, writer.user.login, null); evidence.actualPostCommitRevocation = true;
    }
    return response;
  } });
  let app = await open(true);
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity, portalOrigin = origin) => {
    const page = await browser.newPage(); page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(25000);
    const redirect = await page.request.get(portalOrigin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location);
    assert.equal(redirect.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(portalOrigin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(portalOrigin + '/'); assert.equal((await (await page.request.get(portalOrigin + '/api/portal/v1/me')).json()).user.id, actor.user.id); return page;
  };
  const base = `/api/portal/v1/repos/${repo.id}/projects/${project.id}/membership`;
  const api = async (page: Page, method: string, suffix: string, body?: unknown, status = 200, selectedBase = base) => {
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json();
    const response = await page.request.fetch(origin + selectedBase + suffix, { method, timeout: 300000, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { data: typeof body === 'string' ? body : JSON.stringify(body) }) });
    assert.equal(response.status(), status, (await response.text()).slice(0, 1200)); assert.equal(response.headers()['cache-control'], 'no-store, private'); return method === 'HEAD' ? undefined : response.json();
  };
  const context = async (page: Page, target = 0, status = 200) => api(page, 'GET', '/reliable?targetId=' + target, undefined, status);
  const confirmation = async (page: Page, edits: MembershipEdit[]) => ({ operationId: randomUUID(), edits, expectedRevision: (await api(page, 'POST', '/preview', { edits })).revision, confirm: true, nonAtomic: true });
  const apply = async (page: Page, edits: MembershipEdit[]) => api(page, 'POST', '/apply', await confirmation(page, edits));
  const operation = (page: Page, id: string, status = 200) => api(page, 'GET', '/operations/' + id, undefined, status);
  const attach = (node: any): MembershipEdit => ({ operation: 'attach', targetId: node.id, position: none });
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS portal reliable membership: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); let w = await login(writer), r = await login(reader);
    assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false);
    await step('four-scope nonadmin writer creates true no-column Issue PR memberships and repeated operation UUID never dispatches again', async () => {
      assert.deepEqual((await context(w)).context.columns, []);
      for (const n of [a, b, c, pr]) { const input = await confirmation(w, [attach(n)]), result = await api(w, 'POST', '/apply', input); assert.equal(result.state, 'completed'); assert.equal(result.steps[0].status, 'verified'); const before = posts.length; assert.deepEqual(await api(w, 'POST', '/apply', input), result); assert.equal(posts.length, before); completedOperation = input.operationId; }
      const current = (await context(r)).context; assert.equal(current.members.length, 4); assert.ok(current.members.every((m: any) => m.unassigned && m.column_id === null)); assert.deepEqual(current.columns, []); evidence.realUnassignedIssuePR = true;
    });
    await step('explicit placement and clearing column retain membership while no-column detach preserves discussion and another Project', async () => {
      first = await fixture(`/projects/${project.id}/columns`, 'POST', { title: 'First' }); second = await fixture(`/projects/${project.id}/columns`, 'POST', { title: 'Destination' });
      await apply(w, [{ operation: 'place', targetId: a.id, position: { unassigned: false, columnId: first.id } }]);
      await apply(w, [{ operation: 'place', targetId: a.id, position: none }, { operation: 'detach', targetId: pr.id }]);
      const current = (await context(r, pr.id)).context; assert.equal(current.members.some((m: any) => m.issue_id === pr.id), false); assert.equal(current.members.find((m: any) => m.issue_id === a.id).column_id, null);
      assert.equal((await fixture('/issues/' + pr.number)).body, pr.body); assert.deepEqual((await fixture(`/projects/${control.id}/membership/reliable?target_id=0`)).members, controlBefore.members); evidence.placeClearDetach = true;
    });
    await step('lossless int64 rank refuses overflow then exact full order and explicit destination deletion preserve all cards', async () => {
      await apply(w, [{ operation: 'place', targetId: a.id, position: { unassigned: false, columnId: first.id } }, { operation: 'place', targetId: b.id, position: { unassigned: false, columnId: first.id } }]);
      await fixture(`/projects/${project.id}/issues/${a.id}/move`, 'POST', `{"column_id":${first.id},"sorting":9223372036854775807}`);
      assert.equal((await context(w)).context.members.find((m: any) => m.issue_id === a.id).sorting, '9223372036854775807');
      const count = posts.length; await api(w, 'POST', '/preview', { edits: [{ operation: 'place', targetId: c.id, position: { unassigned: false, columnId: first.id } }] }, 422); assert.equal(posts.length, count);
      await apply(w, [{ operation: 'reorder', columnId: first.id, issueIds: [b.id, a.id] }]); assert.deepEqual((await fixture(`/projects/${project.id}/columns/${first.id}/issues`)).map((n: any) => n.id), [b.id, a.id]);
      await api(w, 'POST', '/preview', { edits: [{ operation: 'reorder', columnId: first.id, issueIds: [a.id] }] }, 409);
      await apply(w, [{ operation: 'delete-column', columnId: first.id, position: { unassigned: false, columnId: second.id } }]);
      const current = (await context(r)).context; assert.equal(current.columns.some((c: any) => c.id === first.id), false); assert.ok(current.members.filter((m: any) => [a.id, b.id].includes(m.issue_id)).every((m: any) => m.column_id === second.id)); evidence.orderAndColumnDestination = true;
    });
    await step('ordered batch mixes known no-op native attach place and full reorder without overwriting prior batch changes', async () => {
      const result = await apply(w, [{ operation: 'place', targetId: c.id, position: none }, attach(pr)]);
      assert.deepEqual(result.steps.map((s: any) => s.status), ['unchanged', 'verified']);
      const mixed = await apply(w, [{ operation: 'place', targetId: c.id, position: { unassigned: false, columnId: second.id } }, { operation: 'reorder', columnId: second.id, issueIds: [c.id, a.id, b.id] }]);
      assert.deepEqual(mixed.steps.map((s: any) => s.status), ['verified', 'verified']); assert.deepEqual((await fixture(`/projects/${project.id}/columns/${second.id}/issues`)).map((n: any) => n.id), [c.id, a.id, b.id]); evidence.orderedMixedBatch = true;
    });
    await step('actual stale content permission downgrade archive closed Project and three unit changes reject before any dispatch', async () => {
      const input = await confirmation(w, [attach(loss)]), count = posts.length;
      await fixture('/issues/' + loss.number, 'PATCH', { title: loss.title + ' changed' }); await api(w, 'POST', '/apply', input, 409); await fixture('/issues/' + loss.number, 'PATCH', { title: loss.title });
      await service.setMember(owner, repo, writer.user.login, 'read'); await api(w, 'POST', '/preview', { edits: [attach(loss)] }, 403); await service.setMember(owner, repo, writer.user.login, 'write');
      await fixture('', 'PATCH', { archived: true }); await context(w); await api(w, 'POST', '/preview', { edits: [attach(loss)] }, 409); await fixture('', 'PATCH', { archived: false });
      await fixture(`/projects/${project.id}`, 'PATCH', { state: 'closed' }); await api(w, 'POST', '/preview', { edits: [attach(loss)] }, 409); await api(w, 'POST', '/preview', { edits: [{ operation: 'delete-project' }] }); await fixture(`/projects/${project.id}`, 'PATCH', { state: 'open' });
      for (const field of ['has_projects', 'has_issues', 'has_pull_requests']) { await fixture('', 'PATCH', { [field]: false }); await context(w, 0, 422); await fixture('', 'PATCH', { [field]: true }); }
      assert.equal(posts.length, count); evidence.currentAuthStateUnits = true;
    });
    await step('real HTTP Projects-only writer with read-only Code Issue Pull can mutate both member kinds while Code push alone cannot', async () => {
      const setup = async (p: string, method = 'GET', body?: unknown) => (await adapter.request<any>('/api/v1' + p, manager, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
      const org = await setup('/orgs', 'POST', { username: 'membership-portal-unit-org', visibility: 'private' }), selected = await setup(`/orgs/${org.username}/repos`, 'POST', { name: 'unit-access', private: true, auto_init: true });
      const selectedRoot = `/repos/${org.username}/${selected.name}`, units = (write: boolean) => ({ 'repo.code': write ? 'read' : 'write', 'repo.issues': 'read', 'repo.pulls': 'read', 'repo.projects': write ? 'write' : 'read' });
      const teams: any[] = [];
      for (const [actor, write] of [[writer, true], [reader, false]] as const) { const team = await setup(`/orgs/${org.username}/teams`, 'POST', { name: write ? 'project-writers' : 'code-writers', units_map: units(write), includes_all_repositories: false, can_create_org_repo: false }); await setup(`/teams/${team.id}/members/${actor.user.login}`, 'PUT'); await setup(`/teams/${team.id}/repos/${org.username}/${selected.name}`, 'PUT'); teams.push(team); }
      const selectedProject = await setup(selectedRoot + '/projects', 'POST', { title: 'Unit-specific project', template_type: 'none', card_type: 'text_only' }), issue = await setup(selectedRoot + '/issues', 'POST', { title: 'Unit Issue', body: 'PRIVATE-UNIT-ISSUE' });
      await setup(selectedRoot + '/branches', 'POST', { new_branch_name: 'unit-pull', old_branch_name: selected.default_branch }); await setup(selectedRoot + '/contents/unit.txt', 'POST', { branch: 'unit-pull', message: 'Synthetic unit fixture', content: Buffer.from('Synthetic\n').toString('base64') });
      const pull = await setup(selectedRoot + '/pulls', 'POST', { title: 'Unit PR', body: 'PRIVATE-UNIT-PR', head: 'unit-pull', base: selected.default_branch }), pr = await setup(selectedRoot + '/issues/' + pull.number), refs = await setup(selectedRoot + '/git/refs');
      const unitBase = `/api/portal/v1/repos/${selected.id}/projects/${selectedProject.id}/membership`, call = (page: Page, method: string, suffix: string, data?: unknown, status = 200) => api(page, method, suffix, data, status, unitBase);
      assert.equal((await adapter.repo(writer, selected.id)).permissions.write, false); assert.equal((await adapter.repo(reader, selected.id)).permissions.write, true);
      const edits = [issue, pr].map(attach), preview = await call(w, 'POST', '/preview', { edits }), count = posts.length;
      const result = await call(w, 'POST', '/apply', { operationId: randomUUID(), edits, expectedRevision: preview.revision, confirm: true, nonAtomic: true }); assert.equal(result.state, 'completed'); assert.equal(posts.length - count, 2);
      const detach = [{ operation: 'detach', targetId: issue.id }], before = await call(w, 'POST', '/preview', { edits: detach }); await call(r, 'POST', '/preview', { edits: detach }, 403);
      await setup(`/teams/${teams[0].id}`, 'PATCH', { name: teams[0].name, units_map: { ...units(true), 'repo.projects': 'read' } }); await call(w, 'POST', '/apply', { operationId: randomUUID(), edits: detach, expectedRevision: before.revision, confirm: true, nonAtomic: true }, 403);
      await setup(`/teams/${teams[0].id}`, 'PATCH', { name: teams[0].name, units_map: units(true) }); assert.equal(posts.length - count, 2);
      const current = (await call(w, 'GET', '/reliable?targetId=0')).context; assert.deepEqual(current.members.map((m: any) => m.issue_id).sort((a: number, b: number) => a - b), [issue.id, pr.id].sort((a, b) => a - b));
      for (const n of [issue, pr]) { const row = await setup(selectedRoot + '/issues/' + n.number); assert.equal(row.title, n.title); assert.equal(row.body, n.body); assert.equal(row.state, n.state); } assert.deepEqual(await setup(selectedRoot + '/git/refs'), refs); evidence.actualUnitOnlyHttp = true;
    });
    await step('twenty distinct real native members execute in order with full coverage and no twenty-first or repeat dispatch', async () => {
      const selected = []; for (let i = 0; i < 20; i++) selected.push(await issue('Capacity member ' + i));
      const edits = selected.map(attach), input = await confirmation(w, edits), count = posts.length, result = await api(w, 'POST', '/apply', input); assert.equal(result.state, 'completed'); assert.equal(result.steps.length, 20); assert.ok(result.steps.every((s: any) => s.status === 'verified')); assert.equal(posts.length - count, 20);
      await api(w, 'POST', '/apply', input); assert.equal(posts.length - count, 20); await api(w, 'POST', '/preview', { edits: [...edits, attach(loss)] }, 413); assert.equal((await context(r)).context.members.length, 24); evidence.twentyFullNativeMembers = true;
    });
    await step('real competing native change rejects dispatched stale second step after verified prefix and never applies suffix or compensation', async () => {
      const input = await confirmation(w, [attach(loss), attach(race), attach(tail)]), count = posts.length;
      raceOnWrite = count + 2; await api(w, 'POST', '/apply', input, 503);
      assert.equal(posts.length - count, 2); assert.equal(posts.at(-1).status, 409);
      const current = await operation(w, input.operationId); assert.equal(current.operation.state, 'unknown'); assert.deepEqual(current.operation.steps.map((s: any) => s.status), ['verified', 'unknown', 'not_dispatched']); assert.equal(current.current[0].members.some((m: any) => m.issue_id === tail.id), false);
      await api(w, 'POST', '/apply', input); assert.equal(posts.length - count, 2); evidence.realPartialConflict = true;
    });
    await step('actual lost success stays UNKNOWN across native and portal restart and flag-off read-only recovery never retries', async () => {
      const input = await confirmation(w, [{ operation: 'detach', targetId: loss.id }]), count = posts.length; fault = 'loss'; await api(w, 'POST', '/apply', input, 503); assert.equal(posts.length, count + 1);
      assert.equal((await operation(w, input.operationId)).operation.state, 'unknown'); assert.equal((await context(r)).context.members.some((m: any) => m.issue_id === loss.id), false);
      await app.close(); await restartNative(); app = await open(false); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); w = await login(writer);
      assert.equal((await operation(w, input.operationId)).operation.state, 'unknown'); await context(w, 0, 503); await api(w, 'POST', '/apply', input, 503);
      await app.close(); app = await open(true); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); w = await login(writer); r = await login(reader);
      assert.equal((await api(w, 'POST', '/apply', input)).state, 'unknown'); assert.equal(posts.length, count + 1); evidence.lossNativePortalRestartFlagOff = true;
    });
    await step('actual postcommit revoke hides operation and read-only restore can inspect UNKNOWN but cannot redispatch', async () => {
      const input = await confirmation(w, [attach(revoke)]), count = posts.length; fault = 'revoke'; await api(w, 'POST', '/apply', input, 503); assert.equal(posts.length, count + 1);
      const hidden = await operation(w, input.operationId, 404); assert.doesNotMatch(JSON.stringify(hidden), /PRIVATE|steps|members|targetId/);
      await service.setMember(owner, repo, writer.user.login, 'read'); assert.equal((await operation(w, input.operationId)).operation.state, 'unknown'); await api(w, 'POST', '/apply', input); assert.equal(posts.length, count + 1); await service.setMember(owner, repo, writer.user.login, 'write'); evidence.revokeAndReadonlyRecovery = true;
    });
    await step('real portal termination after durable dispatch claim recovers unknown with absent native membership and no replay', async () => {
      const crash = await issue('Crash boundary member'); await verifyProjectMembershipCrash(adapter, owner, writer, repo, project, crash, work, login); evidence.actualProcessCrash = true;
    });
    await step('strict HTTP Origin CSRF JSON query HEAD logout and other actor operation privacy reject with no extra writes', async () => {
      const count = posts.length, input = await confirmation(w, [attach(tail)]), me = await (await w.request.get(origin + '/api/portal/v1/me')).json();
      assert.equal((await w.request.post(origin + base + '/apply', { headers: { Origin: 'https://invalid.example', 'X-CSRF-Token': me.csrfToken }, data: input })).status(), 403); assert.equal((await w.request.post(origin + base + '/apply', { headers: { Origin: origin }, data: input })).status(), 403);
      const body = JSON.stringify(input); for (const raw of [body.slice(0, -1) + ',"confirm":true}', body + '{}', body.slice(0, -1) + ',"extra":true}']) await api(w, 'POST', '/apply', raw, 400);
      await context(w, 0); await api(w, 'GET', '/reliable?targetId=0&targetId=1', undefined, 400); await api(w, 'HEAD', '/reliable?targetId=0'); await api(r, 'POST', '/preview', { edits: [attach(tail)] }, 403); await operation(r, completedOperation, 404);
      const logout = await r.request.post(origin + '/auth/logout', { headers: { Origin: origin, 'X-CSRF-Token': (await (await r.request.get(origin + '/api/portal/v1/me')).json()).csrfToken }, data: {} }); assert.equal(logout.status(), 200); await context(r, 0, 401); assert.equal(posts.length, count); evidence.httpBoundaries = true;
    });
    await step('explicit final column-to-unassigned and Project delete preserve every former Issue PR other membership and Git ref', async () => {
      await apply(w, [{ operation: 'delete-column', columnId: second.id, position: none }]); const before = (await context(w)).context; assert.deepEqual(before.columns, []); assert.ok(before.members.every((m: any) => m.unassigned));
      const result = await apply(w, [{ operation: 'delete-project' }]); assert.equal(result.state, 'completed'); const deleted = (await context(w)).context; assert.equal(deleted.exists, false); assert.deepEqual(deleted.members, []);
      for (const n of nodes) { const current = await fixture('/issues/' + n.number); assert.equal(current.id, n.id); assert.equal(current.title, n.title); assert.equal(current.body, n.body); assert.equal(current.state, n.state); }
      assert.deepEqual((await fixture(`/projects/${control.id}/membership/reliable?target_id=0`)).members, controlBefore.members); assert.equal((await fixture('/pulls/' + pr.number)).merged, false); assert.deepEqual(await fixture('/git/refs'), refs);
      const db = new DatabaseSync(file, { readOnly: true }); try { const rows = db.prepare('SELECT * FROM project_membership_operations').all(); assert.ok(rows.length >= 15); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|accessToken|"members":|"issues":|"columns":/); evidence.durableRecords = rows.length; } finally { db.close(); }
      assert.deepEqual(errors, []); evidence.deleteAndContentPreservation = true;
    });
    completed = true; return `Portal reliable project membership: ${checks.length} real OAuth groups`;
  } finally {
    await browser.close(); await app.close();
    writeFileSync(path.join(work, 'project-membership-reliable-portal.json'), JSON.stringify({ completed, phase, checks, evidence, posts, errors, realOAuth: true, scopes: [...OAUTH_SCOPES], mockedBusinessResponses: false, seededBusinessRows: false, automaticRetries: false, compensation: false, fullR02_3: false, deployed: false }, null, 2));
  }
}
