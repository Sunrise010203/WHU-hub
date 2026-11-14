import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';

export async function prepareTeamReviewerFixture(adapter: GiteaAdapter, owner: Identity, writer: Identity, provisioner: Identity) {
  assert.notEqual(provisioner.user.id, owner.user.id); assert.notEqual(provisioner.user.id, writer.user.id);
  const call = async (p: string, method = 'GET', body?: unknown, actor = provisioner) => (await adapter.request<any>('/api/v1' + p, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const org = await call('/orgs', 'POST', { username: 'reviewer-org', full_name: 'Synthetic reviewer organization', visibility: 'private' });
  const owners = (await call('/orgs/reviewer-org/teams')).find((t: any) => t.name === 'Owners'); assert.ok(owners);
  await call('/teams/' + owners.id + '/members/' + owner.user.login, 'PUT');
  const repo = await call('/orgs/reviewer-org/repos', 'POST', { name: 'team-reviewers', private: true, auto_init: true });
  const teams: Record<string, any> = {};
  for (const [name, permission, member] of [['writers', 'write', writer.user.login], ['reviewers', 'read', provisioner.user.login], ['unbound', 'read', owner.user.login]] as const) {
    teams[name] = await call('/orgs/reviewer-org/teams', 'POST', { name, permission, units: ['repo.code', 'repo.issues', 'repo.pulls'], includes_all_repositories: false });
    await call('/teams/' + teams[name].id + '/members/' + member, 'PUT');
    if (name !== 'unbound') await call('/teams/' + teams[name].id + '/repos/reviewer-org/' + repo.name, 'PUT');
  }
  const root = '/repos/reviewer-org/' + repo.name;
  await call(root + '/branches', 'POST', { new_branch_name: 'topic', old_branch_name: 'main' }, owner);
  await call(root + '/contents/fixture.txt', 'POST', { branch: 'topic', message: 'Synthetic team review fixture', content: Buffer.from('synthetic\n').toString('base64') }, owner);
  const pull = await call(root + '/pulls', 'POST', { base: 'main', head: 'topic', title: 'Synthetic team request', body: 'PRIVATE-TEAM-PR' }, owner);
  return { org, repo, teams, root, pull, call };
}
export async function prepareTeamReviewerFork(f: Awaited<ReturnType<typeof prepareTeamReviewerFixture>>, owner: Identity, writer: Identity) {
  const source = await f.call(f.root + '/forks', 'POST', { name: 'team-reviewer-source' }, writer), root = '/repos/' + writer.user.login + '/' + source.name;
  await f.call(root + '/contents/fork.txt', 'POST', { branch: 'main', message: 'Synthetic direct Fork reviewer fixture', content: Buffer.from('synthetic fork\n').toString('base64') }, writer);
  await f.call(root + '/collaborators/' + owner.user.login, 'PUT', { permission: 'read' }, writer);
  const pull = await f.call(f.root + '/pulls', 'POST', { base: 'main', head: writer.user.login + ':main', title: 'Synthetic cross-Fork team request', body: 'PRIVATE-FORK' }, writer);
  return { source, root, pull };
}
export async function verifyTeamReviewerGate(adapter: GiteaAdapter, owner: Identity, writer: Identity, provisioner: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const spec = (await adapter.request<any>('/swagger.v1.json', owner)).data; observations.schema = { options: spec.definitions.PullReviewRequestOptions, paths: Object.keys(spec.paths).filter(p => /teams.*(search|repos)|repos.*(teams|reviewers)$/.test(p)) };
    const f = await prepareTeamReviewerFixture(adapter, owner, writer, provisioner), fork = await prepareTeamReviewerFork(f, owner, writer), refs = [await f.call(f.root + '/git/refs'), await f.call(fork.root + '/git/refs', 'GET', undefined, writer)], route = f.root + '/pulls/' + f.pull.number + '/requested_reviewers';
    const raw = async (p: string, actor = owner, method = 'GET', body?: unknown) => {
      const r = await fetch(adapter.config.giteaUrl + '/api/v1' + p, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken, 'If-Match': '"wrong"', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const text = await r.text(); return { status: r.status, data: text ? JSON.parse(text) : null, total: r.headers.get('x-total-count') };
    };
    for (const [role, actor] of [['owner', owner], ['writer', writer]] as const) {
      observations[role] = {};
      for (const p of [f.root + '/teams?page=1&limit=20', '/orgs/reviewer-org/teams?page=1&limit=20', '/orgs/reviewer-org/teams/search?q=reviewers&page=1&limit=20', '/teams/' + f.teams.reviewers.id, '/teams/' + f.teams.reviewers.id + '/repos/reviewer-org/' + f.repo.name]) observations[role][p] = await raw(p, actor);
    }
    checks.push('exact original-scope owner and nonowner writer team catalog/detail/repository-binding visibility recorded');
    observations.personal = await raw(route, owner, 'POST', { reviewers: [writer.user.login] }); assert.equal(observations.personal.status, 201);
    observations.teamAdded = await raw(route, writer, 'POST', { team_reviewers: [f.teams.reviewers.name] });
    observations.afterAdd = await raw(f.root + '/pulls/' + f.pull.number);
    assert.equal(observations.teamAdded.status, 201); assert.ok(observations.afterAdd.data.requested_reviewers_teams.some((t: any) => t.id === f.teams.reviewers.id)); assert.ok(observations.afterAdd.data.requested_reviewers.some((u: any) => u.id === writer.user.id));
    observations.teamRemoved = await raw(route, writer, 'DELETE', { team_reviewers: [f.teams.reviewers.name] }); assert.equal(observations.teamRemoved.status, 204);
    observations.afterRemove = await raw(f.root + '/pulls/' + f.pull.number); assert.deepEqual(observations.afterRemove.data.requested_reviewers_teams, []); assert.ok(observations.afterRemove.data.requested_reviewers.some((u: any) => u.id === writer.user.id));
    checks.push('nonowner writer adds and removes one team with exact native team_reviewers payload while preserving individual requests');
    observations.unbound = await raw(route, writer, 'POST', { team_reviewers: [f.teams.unbound.name] }); observations.missing = await raw(route, writer, 'POST', { team_reviewers: ['does-not-exist'] });
    for (let n = 0; n < 21; n++) { const team = await f.call('/orgs/reviewer-org/teams', 'POST', { name: 'catalog-' + n, permission: 'read', units: ['repo.code', 'repo.pulls'] }); await f.call('/teams/' + team.id + '/repos/reviewer-org/' + f.repo.name, 'PUT'); }
    observations.catalog = await raw(f.root + '/teams', writer); observations.catalogPage1 = await raw(f.root + '/teams?page=1&limit=1', writer); observations.catalogPage2 = await raw(f.root + '/teams?page=2&limit=1', writer);
    assert.equal(observations.catalog.data.length, 24); const teamIds = (r: any) => r.data.map((t: any) => t.id).sort((a: number, b: number) => a - b); assert.deepEqual(teamIds(observations.catalogPage1), teamIds(observations.catalog)); assert.deepEqual(teamIds(observations.catalogPage2), teamIds(observations.catalog));
    observations.doubleAdd = [await raw(route, writer, 'POST', { team_reviewers: [f.teams.reviewers.name] }), await raw(route, writer, 'POST', { team_reviewers: [f.teams.reviewers.name] })];
    observations.doubleRemove = [await raw(route, writer, 'DELETE', { team_reviewers: [f.teams.reviewers.name] }), await raw(route, writer, 'DELETE', { team_reviewers: [f.teams.reviewers.name] })];
    checks.push('24 bound teams returned despite page/limit parameters; duplicate writes and wrong If-Match recorded without inventing native CAS');
    const forkRoute = f.root + '/pulls/' + fork.pull.number + '/requested_reviewers';
    observations.forkAdded = await raw(forkRoute, owner, 'POST', { team_reviewers: [f.teams.reviewers.name] }); assert.equal(observations.forkAdded.status, 201);
    observations.forkRemoved = await raw(forkRoute, owner, 'DELETE', { team_reviewers: [f.teams.reviewers.name] }); assert.equal(observations.forkRemoved.status, 204);
    await f.call(fork.root + '/collaborators/' + owner.user.login, 'DELETE', undefined, writer); observations.sourceRevoked = await raw(fork.root); observations.baseStillReadable = await raw(f.root + '/pulls/' + fork.pull.number); assert.equal(observations.sourceRevoked.status, 404); assert.equal(observations.baseStillReadable.status, 200);
    await f.call(fork.root + '/collaborators/' + owner.user.login, 'PUT', { permission: 'read' }, writer);
    await f.call(f.root, 'PATCH', { archived: true }); observations.archived = await raw(route, writer, 'POST', { team_reviewers: [f.teams.reviewers.name] }); await f.call(f.root, 'PATCH', { archived: false });
    await f.call(f.root, 'PATCH', { has_pull_requests: false }); observations.unitDisabled = await raw(route, writer, 'POST', { team_reviewers: [f.teams.reviewers.name] }); await f.call(f.root, 'PATCH', { has_pull_requests: true });
    await f.call(f.root + '/pulls/' + f.pull.number, 'PATCH', { state: 'closed' }); observations.closed = await raw(route, writer, 'POST', { team_reviewers: [f.teams.reviewers.name] }); await f.call(f.root + '/pulls/' + f.pull.number, 'PATCH', { state: 'open' });
    checks.push('direct Fork team requests and actual source-only revocation recorded; native archive/unit/closed behavior requires independent portal guards');
    await f.call('/teams/' + f.teams.writers.id + '/members/' + writer.user.login, 'DELETE'); observations.revoked = await raw(route, writer, 'POST', { team_reviewers: [f.teams.reviewers.name] }); assert.equal(observations.revoked.status, 404);
    assert.deepEqual([await f.call(f.root + '/git/refs'), await f.call(fork.root + '/git/refs', 'GET', undefined, writer)], refs); observations.refsPreserved = true; observations.fixtureOnlyOrganizationWrite = true;
    checks.push('unbound/missing team behavior and actual writer revocation observed; all Git refs preserved');
    completed = true; return `Team reviewer requests native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'team-reviewer-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
