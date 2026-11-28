import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { portfolioFlags } from './project-portfolio.test-fixture';
import { viewCard } from './project-view.test-fixture';
import { recursivePlanningFixture as fixture, recursivePlanningRoute as route, recursiveWindow as window } from './project-recursive-planning.test-fixture';

test('recursive planning is independently off by default and requires portfolio, not legacy planning', async t => {
  const f = await fixture(t, { WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED: undefined }); await f.preview(503);
  assert.equal((await f.request('POST', '/api/portal/v1/projects/roadmap/preview', { ...window, targets: f.targets })).statusCode, 200);
  for (const env of [{ ...portfolioFlags, WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED: 'yes' }, { ...portfolioFlags, WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED: 'true', WEB_PROJECTS_PORTFOLIO_ENABLED: 'false' }]) await assert.rejects(createApp({ env: { MODE: 'demo', NODE_ENV: 'test', ...env }, staticRoot: false }), /WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED/);
});
test('recursive planning uses reliable self contexts with read-only permissions and real PR aliases', async t => {
  const f = await fixture(t); f.repo.permissions.push = false; f.otherRepo.permissions.push = false;
  const r = await f.preview(), v = r.json(); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(v.complete, true); assert.equal(v.nonAtomic, true);
  assert.equal(v.graph.scope, 'selected-project-members-and-recursive-relations'); assert.equal(v.graph.nodes.length, 8); assert.equal(v.graph.boundaryNodes, 0); assert.equal(v.graph.nodes.find((n: any) => n.key === '10:24').kind, 'pull'); assert.equal(v.analysis.status, 'ready');
  assert.ok(f.recursive.nativeReads.includes('10:21')); assert.ok(!f.calls.some(c => /\/(dependencies|blocks)$/.test(c.path)));
});
test('unassigned full members and three-hop boundaries are retained even when every display query matches nothing', async t => {
  const f = await fixture(t); f.membership.rows.push({ ...viewCard(28, [], null, null, true), projects: null }, { ...viewCard(29), projects: null }); f.recursive.edges.push(['10:24', '10:27'], ['10:27', '10:28'], ['10:28', '10:29']);
  const v = (await f.preview(200, f.targets.map(t => ({ ...t, query: { q: 'never-match' } })))).json();
  assert.equal(v.portfolio.coverage.matchedCards, 0); assert.equal(v.graph.nodes.length, 11); assert.equal(v.graph.boundaryNodes, 3); assert.equal(v.graph.edges.length, 6); assert.equal(v.analysis.status, 'unavailable');
  assert.deepEqual(v.graph.nodes.find((n: any) => n.key === '10:29').occurrences, []); assert.ok(f.recursive.nativeReads.includes('10:29')); assert.equal(v.graph.nodes.find((n: any) => n.key === '10:25').occurrences.length, 1);
});
test('native current state, edge removal and inconsistent duplicate schedules are reflected, not cached', async t => {
  const f = await fixture(t); assert.equal((await f.preview()).json().graph.edges.length, 3); f.recursive.edges.pop(); f.otherRows[0].state = 'closed';
  const v = (await f.preview()).json(); assert.equal(v.graph.edges.length, 2); assert.equal(v.graph.nodes.find((n: any) => n.key === '20:121').state, 'closed');
  const duplicate = await f.target(10, 9); for (const row of f.membership.rows.filter(r => r.projects?.length)) await f.set(10, 9, row.number, { [duplicate.source.startFieldId]: '2028-03-02', [duplicate.source.endFieldId]: '2028-03-04' });
  assert.equal((await f.preview(200, [...f.targets, duplicate])).json().analysis.reasons[0].code, 'conflicting_schedule');
});
test('cycles are diagnosed from the full recursive graph and no fake CPM is returned', async t => {
  const f = await fixture(t); f.recursive.edges.push(['10:24', '10:21']); const v = (await f.preview()).json(); assert.equal(v.analysis.status, 'unavailable'); assert.deepEqual(v.analysis.cycles, [['10:21', '10:24']]); assert.equal('tasks' in v.analysis, false);
});
test('hidden peer, off-scope edge and later repo denial reject without private partial output', async t => {
  const f = await fixture(t); f.recursive.hidden.add('20:121'); const hidden = await f.preview(404); assert.ok(!hidden.body.includes('Task 121')); f.recursive.hidden.clear();
  await f.preview(422, [f.targets[0]]); f.portfolio.denied.add(20); const before = f.recursive.nativeReads.length; await f.preview(404); assert.equal(f.recursive.nativeReads.length, before);
});
test('legacy capability or malformed raw bytes never fall back to ordinary dependency lists', async t => {
  const f = await fixture(t); for (const [headers, body, status] of [[{}, '{}', 422], [{ 'X-Gitea-Issue-Dependencies': 'guarded-v1', 'Cache-Control': 'no-store, private', 'Content-Type': 'application/json' }, '{"issue":1,"issue":2}', 502]] as const) {
    f.recursive.before = p => p.endsWith('/dependencies/reliable') ? new Response(body, { headers }) : undefined; await f.preview(status);
  }
});
test('strict query body CSRF Origin HEAD and logout gates reject without recursive native reads', async t => {
  const f = await fixture(t), body = { ...window, targets: f.targets };
  assert.equal((await f.request('POST', route + '?extra=1', body)).statusCode, 400); assert.equal((await f.request('POST', route, { ...body, edges: [] })).statusCode, 400);
  assert.equal((await f.request('POST', route, body, { ...f.headers, origin: 'https://evil.invalid' })).statusCode, 403); assert.equal((await f.request('HEAD', route)).statusCode, 404);
  assert.equal(f.recursive.nativeReads.length, 0); await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); await f.preview(403);
  assert.equal((await f.app.inject({ method: 'GET', url: '/api/portal/v1/me', headers: f.headers })).json().user, null); assert.equal(f.recursive.nativeReads.length, 0);
});
for (const phase of [2, 3]) for (const change of ['edge', 'title', 'state', 'member', 'schema', 'actor', 'logout', 'issue', 'pull', 'project', 'revoke'] as const) test(`recursive terminal-node observation ${phase} rejects actual ${change} changes`, async t => {
  const f = await fixture(t); let reads = 0;
  f.recursive.before = async p => { if (p.endsWith('/other/issues/124/dependencies/reliable') && ++reads === phase) {
    if (change === 'edge') f.recursive.edges.pop(); if (change === 'title') f.membership.rows[0].title = 'Changed title'; if (change === 'state') f.membership.rows[0].state = 'open'; if (change === 'member') f.membership.rows[0].projects = [];
    if (change === 'schema') { const s = await f.schema(); await f.request('POST', '/api/portal/v1/repos/10/projects/4/custom-fields/' + s.fields[0].id + '/update', { revision: s.revision, name: 'Changed field' }); }
    if (change === 'actor') f.state.actor = 3; if (change === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); if (change === 'issue') f.repo.has_issues = false; if (change === 'pull') f.otherRepo.has_pull_requests = false; if (change === 'project') f.data.project.title = 'Changed Project'; if (change === 'revoke') f.portfolio.denied.add(10);
  } };
  const status = change === 'actor' || change === 'logout' ? 401 : change === 'issue' || change === 'pull' ? 422 : change === 'revoke' ? 404 : 409; await f.preview(status);
});

for (const at of [1, 3, 7]) test(`a disconnected member added at terminal observation ${at} cannot disappear from a zero-match graph`, async t => {
  const f = await fixture(t); let reads = 0;
  f.recursive.before = p => { if (p.endsWith('/other/issues/124/dependencies/reliable') && ++reads === at) f.membership.rows.find(r => r.id === 27)!.projects = [{ id: 4, type: 'repository', repo_id: 10 }]; };
  await f.preview(409, f.targets.map(t => ({ ...t, query: { q: 'never-match' } }))); assert.ok(reads >= at);
});
test('reliable Project membership capability is mandatory even for an otherwise valid recursive graph', async t => {
  const f = await fixture(t); f.recursive.before = p => p.includes('/membership/reliable') ? Response.json({}) : undefined;
  await f.preview(422); assert.equal(f.recursive.nativeReads.length, 0);
});
test('duplicate keys invalid UTF8 and oversized request bodies fail before native graph reads', async t => {
  const f = await fixture(t), body = JSON.stringify({ ...window, targets: f.targets });
  for (const [payload, status] of [[body.replace('"targets":', '"targets":[],"targets":'), 400], [Buffer.from([0x7b, 0x22, 0xc3, 0x28, 0x22, 0x3a, 0x31, 0x7d]), 400], [JSON.stringify({ padding: 'x'.repeat(33 * 1024) }), 413]] as const) {
    const r = await f.app.inject({ method: 'POST', url: route, headers: { ...f.headers, 'content-type': 'application/json' }, payload }); assert.equal(r.statusCode, status, r.body);
  }
  assert.equal(f.recursive.nativeReads.length, 0);
});
test('more than 200 reachable nodes reject the entire request rather than truncate its public graph', async t => {
  const f = await fixture(t);
  for (let id = 200; id < 393; id++) f.membership.rows.push({ ...viewCard(id), projects: null });
  f.recursive.edges.push(['10:24', '10:200']); for (let id = 200; id < 392; id++) f.recursive.edges.push(['10:' + id, '10:' + (id + 1)]);
  const r = await f.preview(413); assert.deepEqual(Object.keys(r.json()), ['error']);
});
for (const change of ['edge', 'member', 'sql'] as const) test(`the last Project metadata await cannot conceal an earlier ${change} mutation`, async t => {
  const f = await fixture(t), path = '/api/v1/repos/owner/other/projects/8', before = f.calls.filter(c => c.path === path).length; await f.preview(); const count = f.calls.filter(c => c.path === path).length - before; let visits = 0;
  f.recursive.before = async p => { if (p === path && ++visits === count) {
    if (change === 'edge') f.recursive.edges.pop();
    if (change === 'member') f.membership.rows.find(r => r.id === 27)!.projects = [{ id: 4, type: 'repository', repo_id: 10 }];
    if (change === 'sql') await f.set(10, 4, 21, { [f.targets[0].source.startFieldId]: '2028-03-02' });
  } };
  await f.preview(409); assert.ok(visits >= count);
});
test('the full portfolio graph and analysis share a 256KiB budget even with zero display matches', async t => {
  const f = await fixture(t);
  for (const r of [...f.membership.rows, ...f.otherRows]) r.title = 'x'.repeat(1024);
  for (let id = 200; id < 390; id++) f.membership.rows.push({ ...viewCard(id), title: 'x'.repeat(1024), projects: null });
  f.recursive.edges.push(['10:24', '10:200']); for (let id = 200; id < 390; id++) for (let offset = 1; offset <= 5 && id + offset < 390; offset++) f.recursive.edges.push(['10:' + id, '10:' + (id + offset)]);
  const r = await f.preview(413, f.targets.map(t => ({ ...t, query: { q: 'never-match' } }))); assert.equal(r.json().error.code, 'PROJECT_PLANNING_LIMIT'); assert.deepEqual(Object.keys(r.json()), ['error']);
});
