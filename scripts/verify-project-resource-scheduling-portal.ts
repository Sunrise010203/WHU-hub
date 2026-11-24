// Fixture writes use independent native credentials; product native responses are never substituted.
import assert from 'node:assert/strict';
import type { ProjectResourceSchedulingInput } from '../shared/project-resource-scheduling';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyProjectResourceSchedulingPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = api + '/projects/planning/resource-preview';
  const checks: string[] = [], errors: string[] = [], requests: Array<{ path: string; query: string; method: string; status: number }> = [], evidence: Record<string, unknown> = {};
  let phase = 'startup', completed = false, triggerPath = '', triggerAt = 0, triggerCount = 0, trigger: undefined | (() => Promise<void>);
  const observed: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), response = await fetch(url, init);
    if (u.pathname.startsWith('/api/v1/')) requests.push({ path: u.pathname, query: u.search, method: init?.method || 'GET', status: response.status });
    if (u.pathname === triggerPath && ++triggerCount === triggerAt && trigger) {
      // Drain the real native bytes before the independent mutation barrier. A slow
      // multi-request fixture must not turn an already completed native GET into a
      // synthetic adapter body timeout; no bytes/status/headers are substituted.
      const bytes = await response.arrayBuffer(), run = trigger; trigger = undefined;
      try { await run(); } catch (error) { console.error('Independent native mutation fixture failed:', error); throw error; }
      return new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
    }
    return response;
  };
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Resource scheduling read-only acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const dbFile = path.join(work, 'resource-scheduling-fields.sqlite');
  const open = (enabled = true) => createApp({ env: {
    MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret,
    WEB_PROJECTS_READ_ENABLED: 'true', WEB_PROJECTS_VIEW_ENABLED: 'true', WEB_PROJECTS_VIEW_LOGIC_ENABLED: 'true', WEB_PROJECTS_CUSTOM_FIELDS_ENABLED: 'true', WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'true', WEB_PROJECTS_MEMBERSHIP_ENABLED: 'true', WEB_PROJECTS_ITERATIONS_ENABLED: 'true', WEB_PROJECTS_RECURRING_ENABLED: 'true', WEB_PROJECTS_ROADMAP_ENABLED: 'true', WEB_PROJECTS_PORTFOLIO_ENABLED: 'true', WEB_PROJECTS_PLANNING_ENABLED: 'true', WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED: 'true', WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED: String(enabled),
    PROJECT_FIELDS_DB_PATH: dbFile, SECURITY_DB_PATH: path.join(work, 'recursive-planning-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'recursive-planning-campus.sqlite'), AGENT_ENABLED: 'false',
  }, fetch: observed });
  let app = await open(); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const redirect = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location); assert.equal(redirect.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const step = async (name: string, fn: () => Promise<void>) => { phase = name; await fn(); checks.push(name); console.log('PASS resource scheduling OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); let a = await login(owner), b = await login(reader);
    const source = await service.create(owner, { name: 'recursive-planning-source', description: '', visibility: 'private' }), peer = await service.create(owner, { name: 'recursive-planning-peer', description: '', visibility: 'private' });
    const roots = [source, peer].map(r => `/api/v1/repos/${r.owner}/${r.name}`), [root, other] = roots;
    // Fixture Git writes get a separate deadline; product adapter deadlines stay unchanged.
    const send = async (selected: string, suffix: string, method = 'GET', body?: unknown) => {
      const r = await fetch(adapter.config.giteaUrl + selected + suffix, { method, redirect: 'manual', signal: AbortSignal.timeout(60000), headers: { Authorization: 'Bearer ' + owner.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const text = await r.text(); assert.ok(r.ok, `${method} ${selected + suffix}: ${r.status} ${text.slice(0, 300)}`); return text ? JSON.parse(text) : null;
    };
    for (const [i, repo] of [source, peer].entries()) { await service.setMember(owner, repo, reader.user.login, 'read'); await send(roots[i], '', 'PATCH', { internal_tracker: { enable_issue_dependencies: true } }); }
    const project = await send(root, '/projects', 'POST', { title: 'Recursive source', template_type: 'none', card_type: 'text_only' }), second = await send(root, '/projects', 'POST', { title: 'Duplicate schedule', template_type: 'none', card_type: 'text_only' }), otherProject = await send(other, '/projects', 'POST', { title: 'Recursive peer', template_type: 'none', card_type: 'text_only' });
    const issue = await send(root, '/issues', 'POST', { title: 'Source issue', body: 'PRIVATE-SOURCE', projects: [project.id] }), unassigned = await send(root, '/issues', 'POST', { title: 'Unassigned issue', body: 'PRIVATE-UNASSIGNED', projects: [project.id] }), peerIssue = await send(other, '/issues', 'POST', { title: 'Peer member', body: 'PRIVATE-PEER', projects: [otherProject.id] });
    const base = (await send(root, '')).default_branch; await send(root, '/branches', 'POST', { new_branch_name: 'recursive-plan-pr', old_branch_name: base }); await send(root, '/contents/recursive-plan.txt', 'POST', { branch: 'recursive-plan-pr', message: 'Fictional recursive PR', content: Buffer.from('Synthetic\n').toString('base64') });
    const pull = await send(root, '/pulls', 'POST', { title: 'Recursive source PR', body: 'PRIVATE-PULL', base, head: 'recursive-plan-pr' }), pr = await send(root, '/issues/' + pull.number); await send(root, '/issues/' + pull.number, 'PATCH', { projects: [project.id] });
    // Removing all columns leaves genuine unassigned membership without SQL seeding.
    for (const c of await send(root, `/projects/${project.id}/columns`)) {
      const before = await send(root, `/projects/${project.id}/membership/reliable?target_id=0`);
      await send(root, `/projects/${project.id}/membership/reliable`, 'POST', { operation: 'delete-column', column_id: c.id, position: { unassigned: true, column_id: 0 }, expected_revision: before.revision });
    }
    assert.deepEqual(await send(root, `/projects/${project.id}/columns`), []);
    const fields = (repo: number, p: number) => api + `/repos/${repo}/projects/${p}/custom-fields`;
    const call = async (repo: number, p: number, suffix = '', body?: unknown) => { const r = await a.page.request.fetch(fields(repo, p) + suffix, { method: body === undefined ? 'GET' : 'POST', headers: a.headers, ...(body === undefined ? {} : { data: body }) }); const text = await r.text(); assert.equal(r.status(), 200, text.slice(0, 500)); return JSON.parse(text); };
    const target = async (repo: number, p: number) => { const ids: string[] = []; for (const name of ['Start', 'End']) { const s = await call(repo, p), next = await call(repo, p, '', { revision: s.revision, name, type: 'date' }); ids.push(next.fields.at(-1).id); } return { repositoryId: repo, projectId: p, source: { startFieldId: ids[0], endFieldId: ids[1] } }; };
    const targets = [await target(source.id, project.id), await target(peer.id, otherProject.id)];
    const set = async (t: typeof targets[number], n: number, start = '2028-03-01', end = '2028-03-03') => { const s = await call(t.repositoryId, t.projectId); await call(t.repositoryId, t.projectId, '/cards/' + n, { revision: s.revision, values: { [t.source.startFieldId]: start, [t.source.endFieldId]: end } }); };
    for (const row of [issue, unassigned, pr]) await set(targets[0], row.number); await set(targets[1], peerIssue.number);
    const edge = async (selected: string, node: any, dependency: any, operation: 'add' | 'remove') => { const v = await send(selected, `/issues/${node.number}/dependencies/reliable?dependency_id=${dependency.id}`); await send(selected, `/issues/${node.number}/dependencies/reliable`, 'POST', { operation, dependency_id: dependency.id, expected_revision: v.revision }); };
    await edge(root, issue, peerIssue, 'add'); await edge(root, pr, issue, 'add');
    const window = { windowStart: '2028-02-27', windowEnd: '2028-03-10' }, key = (repo: number, id: number) => repo + ':' + id;
    const known = [[source.id, issue.id], [source.id, unassigned.id], [source.id, pr.id], [peer.id, peerIssue.id]];
    const scheduling: ProjectResourceSchedulingInput = { horizonStart: '2028-03-01', horizonEnd: '2028-06-01', calendars: [{ id: 'week', workingWeekdays: [1, 2, 3, 4, 5], exceptions: [] }], resources: [{ id: 'shared', calendarId: 'week', capacity: 1 }], tasks: [] };
    const constraints: Record<string, { startOn?: string; finishBy?: string }> = {};
    const chart = async (status = 200, selected: any[] = targets, session = b, endpoint = route) => { const r = await session.page.request.post(endpoint, { headers: session.headers, data: endpoint === route ? { planning: { ...window, targets: selected }, scheduling: { ...scheduling, tasks: known.map(([repo, id]) => ({ key: key(repo, id), calendarId: 'week', workDays: 2, demands: [{ resourceId: 'shared', units: 1 }], ...constraints[key(repo, id)] })) } } : { ...window, targets: selected }, timeout: 120000 }); const text = await r.text(); assert.equal(r.status(), status, text.slice(0, 600)); assert.equal(r.headers()['cache-control'], 'no-store, private'); const v = JSON.parse(text); if (status !== 200) assert.deepEqual(Object.keys(v), ['error']); return endpoint === route && status === 200 ? { ...v.planning, resourceSchedule: v.schedule } : v; };
    const sql = () => { const db = new DatabaseSync(dbFile, { readOnly: true }); try { return db.prepare('SELECT * FROM project_field_documents ORDER BY scope,project').all(); } finally { db.close(); } };
    const arm = (p: string, at: number, fn: () => Promise<void>) => { triggerPath = p; triggerAt = at; triggerCount = 0; trigger = fn; };
    await step('original four-scope read-only actor sees complete Issue PR and genuine unassigned members with a live critical path', async () => {
      for (const repo of [source, peer]) { const current = await adapter.repo(reader, repo.id); assert.equal(current.permissions.write, false); assert.equal(current.permissions.admin, false); }
      const before = sql(), v = await chart(); assert.equal(v.graph.scope, 'selected-project-members-and-recursive-relations'); assert.equal(v.graph.nodes.length, 4); assert.equal(v.graph.edges.length, 2); assert.equal(v.graph.boundaryNodes, 0); assert.equal(v.graph.nodes.find((n: any) => n.issueId === pr.id).kind, 'pull'); assert.equal(v.portfolio.groups[0].roadmap.view.cards.length, 3); assert.equal(v.analysis.status, 'ready'); assert.equal(v.analysis.durationDays, 6); assert.equal(v.complete, true); assert.equal(v.nonAtomic, true); assert.doesNotMatch(JSON.stringify(v), /PRIVATE-|accessToken|oauthScopes/); assert.deepEqual(sql(), before); evidence.readOnlyCpm = true; evidence.genuineUnassigned = unassigned.id;
    });
    await step('real ordinary-reader resource scheduling respects shared capacity and FS without writes', async () => {
      const before = sql(), v = await chart(), schedule = v.resourceSchedule; assert.equal(schedule.status, 'ready'); assert.equal(schedule.optimal, false); assert.equal(schedule.tasks.length, 4);
      const used = new Set<string>(), tasks = new Map<string, any>(schedule.tasks.map((t: any) => [t.key, t]));
      for (const t of schedule.tasks) for (const date of t.workDates) { assert.ok(!used.has(date)); used.add(date); assert.ok([1,2,3,4,5].includes(new Date(date).getUTCDay())); }
      for (const e of v.graph.edges) assert.ok(tasks.get(e.from).finishDate <= tasks.get(e.to).startDate); assert.deepEqual(sql(), before); evidence.resourceReadOnlySingleReservation = true;
    });
    await step('real preview recomputes explicit capacity calendar and hard horizon without persistence', async () => {
      const before = (await chart()).resourceSchedule, rows = sql(); scheduling.resources[0].capacity = 10; const parallel = (await chart()).resourceSchedule; assert.notDeepEqual(parallel, before);
      const constrained = key(peer.id, peerIssue.id); constraints[constrained] = { startOn: '2028-03-06', finishBy: '2028-03-08' }; const fixed = (await chart()).resourceSchedule; assert.equal(fixed.status, 'ready'); assert.equal(fixed.tasks.find((t: any) => t.key === constrained).startDate, '2028-03-06');
      constraints[constrained].finishBy = '2028-03-07'; assert.equal((await chart()).resourceSchedule.status, 'unavailable'); delete constraints[constrained]; evidence.fixedStartAndDeadline = true;
      scheduling.calendars[0].exceptions.push({ date: '2028-03-01', working: false }); const holiday = (await chart()).resourceSchedule; assert.equal(holiday.status, 'ready'); assert.ok(holiday.tasks.every((t: any) => !t.workDates.includes('2028-03-01')));
      scheduling.horizonEnd = '2028-03-02'; const exhausted = (await chart()).resourceSchedule; assert.equal(exhausted.status, 'unavailable'); assert.equal(exhausted.reasons[0].code, 'priority_search_exhausted'); assert.ok(!('tasks' in exhausted));
      scheduling.horizonEnd = '2028-06-01'; scheduling.calendars[0].exceptions = []; scheduling.resources[0].capacity = 1; assert.deepEqual((await chart()).resourceSchedule, before); assert.deepEqual(sql(), rows); evidence.transientConfiguration = true;
    });
    const middle = await send(other, '/issues', 'POST', { title: 'Recursive middle', body: 'PRIVATE-MIDDLE' }), tail = await send(root, '/issues', 'POST', { title: 'Recursive tail', body: 'PRIVATE-TAIL' }), last = await send(other, '/issues', 'POST', { title: 'Recursive last', body: 'PRIVATE-LAST' });
    known.push([peer.id, middle.id], [source.id, tail.id], [peer.id, last.id]);
    await edge(root, pr, middle, 'add'); await edge(other, middle, tail, 'add'); await edge(root, tail, last, 'add');
    const lastPath = other + `/issues/${last.number}/dependencies/reliable`;
    let terminalCount = 0;
    await step('three-hop cross-repository boundaries survive zero display matches and remain explicitly unplanned', async () => {
      const at = requests.length, v = await chart(200, targets.map(t => ({ ...t, query: { q: 'never-match' } }))); assert.equal(v.portfolio.coverage.matchedCards, 0); assert.equal(v.graph.nodes.length, 7); assert.equal(v.graph.edges.length, 5); assert.equal(v.graph.boundaryNodes, 3); assert.deepEqual(v.graph.nodes.find((n: any) => n.issueId === last.id).occurrences, []); assert.equal(v.analysis.status, 'unavailable'); assert.ok(v.analysis.reasons.some((r: any) => r.code === 'boundary')); terminalCount = requests.slice(at).filter(r => r.path === lastPath).length; assert.equal(terminalCount, 7); evidence.terminalObservations = terminalCount;
      const direct = await chart(200, targets, b, api + '/projects/planning/preview'); assert.equal(direct.graph.scope, 'selected-project-members-and-direct-relations'); assert.equal(direct.graph.nodes.length, 5); evidence.legacyDirectUnchanged = true;
    });
    await step('actual close reopen and edge removal change the recursive network rather than reuse a snapshot', async () => {
      await send(other, '/issues/' + last.number, 'PATCH', { state: 'closed' }); assert.equal((await chart()).graph.nodes.find((n: any) => n.issueId === last.id).state, 'closed'); await send(other, '/issues/' + last.number, 'PATCH', { state: 'open' });
      await edge(root, tail, last, 'remove'); await chart(422); const removed = known.pop()!; assert.deepEqual(removed, [peer.id, last.id]); assert.equal((await chart()).graph.nodes.length, 6); await edge(root, tail, last, 'add'); known.push(removed); assert.equal((await chart()).graph.nodes.length, 7); evidence.actualEdgeAndState = true; evidence.staleUnknownTaskRejected = true;
    });
    await step('duplicate Project schedules stay distinct and explicitly conflicting after adding boundary members', async () => {
      await send(root, '/issues/' + issue.number, 'PATCH', { projects: [project.id, second.id] }); const duplicate = await target(source.id, second.id); await set(duplicate, issue.number, '2028-03-04', '2028-03-06');
      const v = await chart(200, [...targets, duplicate]); assert.equal(v.graph.nodes.find((n: any) => n.issueId === issue.id).occurrences.length, 2); assert.ok(v.analysis.reasons.some((r: any) => r.code === 'conflicting_schedule' && r.nodeKeys.includes(key(source.id, issue.id)))); await send(root, '/issues/' + issue.number, 'PATCH', { projects: [project.id] }); evidence.duplicateSchedules = true;
    });
    await step('current private scope revocation and disabled Issue PR units fail the whole response without leaking peers', async () => {
      assert.equal((await chart(422, [targets[0]], a)).error.code, 'PROJECT_PLANNING_SCOPE_REQUIRED'); await service.setMember(owner, peer, reader.user.login, null); const denied = await chart(404); assert.doesNotMatch(JSON.stringify(denied), /PRIVATE-|Recursive last|Recursive peer/); await service.setMember(owner, peer, reader.user.login, 'read');
      for (const flag of ['has_issues', 'has_pull_requests']) { await send(other, '', 'PATCH', { [flag]: false }); await chart(422); await send(other, '', 'PATCH', { [flag]: true }); } evidence.currentScopeUnits = true;
    });
    await step('terminal reliable rereads reject actual late edge state SQL member and Project schema changes', async () => {
      for (const kind of ['edge', 'state', 'sql', 'project'] as const) {
        phase = 'terminal late mutation: ' + kind;
        arm(lastPath, terminalCount, async () => { if (kind === 'edge') await edge(root, issue, peerIssue, 'remove'); if (kind === 'state') await send(root, '/issues/' + unassigned.number, 'PATCH', { state: 'closed' }); if (kind === 'sql') await set(targets[0], issue.number, '2028-03-02'); if (kind === 'project') await send(root, '/projects/' + project.id, 'PATCH', { title: 'Changed source' }); });
        await chart(409, targets.map(t => ({ ...t, query: { q: 'never-match' } }))); assert.equal(trigger, undefined);
        if (kind === 'edge') await edge(root, issue, peerIssue, 'add'); if (kind === 'state') await send(root, '/issues/' + unassigned.number, 'PATCH', { state: 'open' }); if (kind === 'sql') await set(targets[0], issue.number); if (kind === 'project') await send(root, '/projects/' + project.id, 'PATCH', { title: project.title });
      }
      const disconnected = await send(root, '/issues', 'POST', { title: 'Late disconnected member', body: 'PRIVATE-DISCONNECTED' });
      arm(lastPath, terminalCount, async () => { await send(root, '/issues/' + disconnected.number, 'PATCH', { projects: [project.id] }); }); await chart(409); assert.equal(trigger, undefined); await send(root, '/issues/' + disconnected.number, 'PATCH', { projects: [] }); evidence.actualDisconnectedLateMember = true;
    });
    await step('late revoke unit and logout changes cannot return previously observed private graph', async () => {
      arm(lastPath, terminalCount, async () => { await service.setMember(owner, source, reader.user.login, null); }); await chart(404); assert.equal(trigger, undefined); await service.setMember(owner, source, reader.user.login, 'read');
      arm(lastPath, terminalCount, async () => { await send(root, '', 'PATCH', { has_pull_requests: false }); }); await chart(422); assert.equal(trigger, undefined); await send(root, '', 'PATCH', { has_pull_requests: true });
      arm(lastPath, terminalCount, async () => { assert.equal((await b.page.request.post(origin + '/auth/logout', { headers: b.headers })).status(), 200); }); await chart(401); assert.equal(trigger, undefined); b = await login(reader); evidence.actualLateAuthorization = true;
    });
    await step('real native process restart preserves resource preview and all portal field facts', async () => { const before = await chart(), rows = sql(); await restartNative(); assert.deepEqual(await chart(), before); assert.deepEqual(sql(), rows); evidence.nativeRestart = true; });
    await step('strict HTTP independent default-off restart and unchanged fields bodies and Git refs remain read-only', async () => {
      const body = { ...window, targets }; for (const headers of [{ ...b.headers, 'X-CSRF-Token': 'bad' }, { ...b.headers, Origin: 'https://evil.invalid' }]) assert.equal((await b.page.request.post(route, { headers, data: body })).status(), 403);
      assert.equal((await b.page.request.post(route + '?extra=1', { headers: b.headers, data: body })).status(), 400); assert.equal((await b.page.request.post(route, { headers: b.headers, data: { ...body, edges: [] } })).status(), 400); assert.equal((await b.page.request.head(route, { headers: b.headers })).status(), 404);
      const before = await chart(), rows = sql(), refs = await Promise.all(roots.map(r => send(r, '/git/refs'))), cards = await Promise.all([[root, issue], [root, pr], [other, peerIssue], [other, last]].map(async ([r, n]) => send(r as string, '/issues/' + (n as any).number)));
      await app.close(); app = await open(false); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); a = await login(owner); b = await login(reader); assert.equal((await chart(503)).error.code, 'PROJECT_RESOURCE_SCHEDULING_DISABLED'); await chart(200, targets, b, api + '/projects/roadmap/preview'); await chart(200, targets, b, api + '/projects/planning/preview');
      await app.close(); app = await open(); await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); a = await login(owner); b = await login(reader); assert.deepEqual(await chart(), before); assert.deepEqual(sql(), rows); assert.deepEqual(await Promise.all(roots.map(r => send(r, '/git/refs'))), refs);
      // Real owner re-login changes creator.last_login in embedded Project DTOs.
      // Preserve every other field, including exact membership and creator identity.
      const assignments = (projects: any[] | null) => projects?.map(p => { if (!p.creator) return p; const { last_login: _loginTime, ...creator } = p.creator; return { ...p, creator }; }) ?? null;
      for (const [i, [r, n]] of [[root, issue], [root, pr], [other, peerIssue], [other, last]].entries()) { const now = await send(r as string, '/issues/' + (n as any).number); for (const field of ['id', 'title', 'body', 'state']) assert.deepEqual(now[field], cards[i][field]); assert.deepEqual(assignments(now.projects), assignments(cards[i].projects)); }
      assert.ok(requests.every(r => r.method === 'GET')); assert.deepEqual(errors, []); evidence.productNativeWrites = 0; evidence.sqlRefsBodiesPreserved = true; evidence.independentFlagRestart = true;
    });
    completed = true; return `Resource scheduling real OAuth: ${checks.length} groups`;
  } finally {
    await browser.close(); await app.close(); writeFileSync(path.join(work, 'project-resource-scheduling-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, requests, realOAuth: true, exactScopes: [...OAUTH_SCOPES], mockedResponses: false, seededBusinessRows: false, fullR02_4: false, productionEnabled: false, nonAtomic: true, productionCapacityAccepted: false }, null, 2));
  }
}
