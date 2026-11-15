import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';

export async function prepareSearchFiltersFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const repos: Repository[] = [];
  for (const name of ['filters-alpha', 'filters-beta', 'filters-hidden']) {
    const repo = await service.create(owner, { name, description: '', visibility: 'private' }); repos.push(repo);
    if (name !== 'filters-hidden') await service.setMember(owner, repo, member.user.login, 'write');
  }
  const send = async (index: number, suffix: string, method = 'GET', body?: unknown, actor = owner) => (await adapter.request<any>(`/api/v1/repos/${repos[index].owner}/${repos[index].name}` + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const labels = [], milestones = [], issues = [], pulls = [];
  for (let n = 0; n < 3; n++) {
    labels.push(await send(n, '/labels', 'POST', { name: 'triage', color: '112233', description: 'Synthetic' }));
    milestones.push(await send(n, '/milestones', 'POST', { title: 'release-one' }));
    const assignees = [n < 2 ? member.user.login : owner.user.login];
    issues.push(await send(n, '/issues', 'POST', { title: 'filterneedle assigned ' + n, body: 'PRIVATE-BODY', labels: [labels[n].id], milestone: milestones[n].id, assignees }));
    if (n < 2) {
      const secondary = await send(n, '/labels', 'POST', { name: 'secondary', color: '445566' }), milestone = await send(n, '/milestones', 'POST', { title: 'release-two' });
      await send(n, '/issues', 'POST', { title: 'filterneedle self ' + n, body: 'PRIVATE-SELF', labels: [secondary.id], milestone: milestone.id }, member);
    }
    await send(n, '/branches', 'POST', { old_branch_name: 'main', new_branch_name: 'topic' });
    await send(n, '/contents/fixture.txt', 'POST', { branch: 'topic', message: 'Synthetic change', content: Buffer.from('synthetic\n').toString('base64') });
    const pull = await send(n, '/pulls', 'POST', { base: 'main', head: 'topic', title: 'filterneedle pull ' + n, body: 'PRIVATE-PULL' });
    await send(n, '/issues/' + pull.number, 'PATCH', { milestone: milestones[n].id, assignees });
    await send(n, '/issues/' + pull.number + '/labels', 'POST', { labels: [labels[n].id] }); pulls.push(pull);
  }
  return { repos, send, labels, milestones, issues, pulls };
}
export async function verifySearchFiltersGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  try {
    const f = await prepareSearchFiltersFixture(adapter, service, owner, member);
    const search = async (type: string, filters: Record<string, string> = {}, actor = member) => {
      const params = new URLSearchParams({ q: 'filterneedle', type, state: 'all', page: '1', limit: '20', ...filters });
      const r = await adapter.request<any[]>('/api/v1/repos/issues/search?' + params, actor); assert.equal(r.status, 200); return r.data;
    };
    const refs = await Promise.all(f.repos.map((_, n) => f.send(n, '/git/refs')));
    observations.schema = (await adapter.request<any>('/swagger.v1.json', owner)).data.paths['/repos/issues/search'];
    for (const kind of ['issues', 'pulls']) {
      const all = await search(kind), assigned = await search(kind, { assigned: 'true' }), created = await search(kind, { created: 'true' });
      observations[kind] = { all, assigned, created };
      assert.equal(all.length, kind === 'issues' ? 4 : 2); assert.equal(assigned.length, 2); assert.equal(created.length, kind === 'issues' ? 2 : 0);
      assert.ok(assigned.every(r => r.assignees.some((u: any) => u.id === member.user.id)));
      const combinations: Record<string, string>[] = [{ owner: owner.user.login }, { created_by: owner.user.login }, { labels: 'triage' }, { milestones: 'release-one' }, { owner: owner.user.login, created_by: owner.user.login, assigned: 'true', labels: 'triage', milestones: 'release-one' }];
      for (const filters of combinations) {
        const rows = await search(kind, filters); observations[kind][JSON.stringify(filters)] = rows; assert.equal(rows.length, filters.owner && Object.keys(filters).length === 1 && kind === 'issues' ? 4 : 2);
      }
      assert.equal((await search(kind, { assigned: 'false', created: 'false' })).length, all.length);
      // Native created=true takes precedence over created_by, not an AND intersection.
      observations[kind].contradictoryAuthor = await search(kind, { created: 'true', created_by: owner.user.login });
      assert.deepEqual(observations[kind].contradictoryAuthor.map((r: any) => r.id), created.map(r => r.id));
      const stamp = all[0].updated_at;
      observations[kind].time = { stamp, sinceExact: await search(kind, { since: stamp }), beforeExact: await search(kind, { before: stamp }), future: await search(kind, { since: '2099-01-01T00:00:00Z' }), past: await search(kind, { before: '2000-01-01T00:00:00Z' }) };
      assert.deepEqual(observations[kind].time.future, []); assert.deepEqual(observations[kind].time.past, []);
      for (const boundary of ['sinceExact', 'beforeExact']) assert.ok(observations[kind].time[boundary].some((r: any) => r.id === all[0].id));
      observations[kind].missingLabels = await search(kind, { labels: 'does-not-exist' }); observations[kind].missingMilestone = await search(kind, { milestones: 'does-not-exist' });
      observations[kind].mixedLabels = await search(kind, { labels: 'does-not-exist,triage' }); assert.equal(observations[kind].mixedLabels.length, 2);
      observations[kind].orLabels = await search(kind, { labels: 'triage,secondary' }); observations[kind].orMilestones = await search(kind, { milestones: 'release-one,release-two' });
      assert.equal(observations[kind].orLabels.length, kind === 'issues' ? 4 : 2); assert.equal(observations[kind].orMilestones.length, kind === 'issues' ? 4 : 2);
      observations[kind].selfAndAssigned = await search(kind, { created: 'true', assigned: 'true' }); assert.deepEqual(observations[kind].selfAndAssigned, []);
      checks.push(kind + ': real native owner/author/self/assigned/label/milestone combined filters, false booleans, time boundaries and missing-name semantics recorded');
    }
    await f.send(0, '', 'PATCH', { archived: true }); observations.archived = await search('issues', { assigned: 'true' }); assert.equal(observations.archived.length, 2); await f.send(0, '', 'PATCH', { archived: false });
    await f.send(0, '', 'PATCH', { has_issues: false }); observations.unitDisabled = await search('issues', { assigned: 'true' }); await f.send(0, '', 'PATCH', { has_issues: true });
    await service.setMember(owner, f.repos[0], member.user.login, null); observations.revoked = await search('issues', { assigned: 'true' }); assert.equal(observations.revoked.length, 1);
    await service.setMember(owner, f.repos[0], member.user.login, 'write'); observations.regrantedAssigned = await search('issues', { assigned: 'true' });
    observations.regrantedDetail = await f.send(0, '/issues/' + f.issues[0].number);
    observations.regrantedAssignmentMismatches = observations.regrantedAssigned.filter((r: any) => !r.assignees?.some((u: any) => u.id === member.user.id)).map((r: any) => r.id);
    assert.deepEqual(await Promise.all(f.repos.map((_, n) => f.send(n, '/git/refs'))), refs); observations.refsPreserved = true;
    checks.push('actual archive/unit/revoke/regrant and native assignment false positives recorded; private hidden repository excluded and all Git refs preserved');
    completed = true; return `Discussion search filters native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'search-filters-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
