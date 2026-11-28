import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';

export async function verifyOrganizationSelfExitGate(adapter: GiteaAdapter, owner: Identity, member: Identity, reader: Identity, work: string) {
  const checks: string[] = [], evidence: Record<string, any> = {}; let completed = false;
  const send = async (url: string, actor = owner, method = 'GET', body?: unknown) => {
    assert.ok(url.startsWith('/api/v1/'));
    const r = await fetch(adapter.config.giteaUrl + url, { method, redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const chunks: Uint8Array[] = []; let size = 0; const stream = r.body?.getReader();
    if (stream) for (;;) { const next = await stream.read(); if (next.done) break; size += next.value.byteLength; if (size > 4 * 1024 * 1024) { await stream.cancel(); throw Error('Native self-exit probe exceeded response limit'); } chunks.push(next.value); }
    const bytes = Buffer.concat(chunks), text = bytes.toString('utf8'); assert.deepEqual(Buffer.from(text), bytes);
    return { status: r.status, data: text ? JSON.parse(text) : null };
  };
  const step = (name: string) => { checks.push(name); console.log('PASS organization self-exit native: ' + name); };
  try {
    const org = await send('/api/v1/orgs', owner, 'POST', { username: 'exit-native', full_name: 'Isolated exit fixture', visibility: 'private' }); assert.equal(org.status, 201);
    const root = '/api/v1/orgs/exit-native', teams: any[] = [];
    for (const name of ['first', 'second']) {
      const r = await send(root + '/teams', owner, 'POST', { name, permission: 'read', units: ['repo.code', 'repo.issues'], visibility: 'private', includes_all_repositories: false, can_create_org_repo: false }); assert.equal(r.status, 201); teams.push(r.data);
      assert.equal((await send(`/api/v1/teams/${r.data.id}/members/${member.user.login}`, owner, 'PUT')).status, 204);
    }
    const memberships = async () => {
      const orgs = await send('/api/v1/user/orgs?limit=50&page=1', member), current = await send('/api/v1/user/teams?limit=50&page=1', member);
      assert.equal(orgs.status, 200); assert.equal(current.status, 200);
      return { org: orgs.data.some((r: any) => r.id === org.data.id), teams: current.data.filter((r: any) => r.organization.id === org.data.id).map((r: any) => r.id).sort((a: number, b: number) => a - b) };
    };
    evidence.initial = { orgId: org.data.id, teamIds: teams.map(t => t.id), membership: await memberships() };
    step('fresh private organization and two direct-member teams created through native API');
    const teamPath = `/api/v1/teams/${teams[0].id}/members/${member.user.login}`, orgPath = root + '/members/' + member.user.login;
    evidence.readScope = { team: (await send(teamPath, reader, 'DELETE')).status, org: (await send(orgPath, reader, 'DELETE')).status };
    assert.equal(evidence.readScope.team, 403); assert.equal(evidence.readScope.org, 403);
    assert.equal((await memberships()).teams.length, 2); step('read organization grant cannot remove self membership');
    evidence.teamSelf = { status: (await send(teamPath, member, 'DELETE')).status, after: await memberships() };
    if (evidence.teamSelf.status === 204) { assert.equal(evidence.teamSelf.after.org, true); assert.deepEqual(evidence.teamSelf.after.teams, [teams[1].id]); assert.equal((await send(teamPath, owner, 'PUT')).status, 204); }
    else { assert.ok([403, 404].includes(evidence.teamSelf.status)); assert.equal(evidence.teamSelf.after.teams.length, 2); }
    step('ordinary member team self-removal permission and remaining membership measured');
    evidence.orgSelf = { status: (await send(orgPath, member, 'DELETE')).status, after: await memberships() };
    if (evidence.orgSelf.status === 204) { assert.equal(evidence.orgSelf.after.org, false); assert.deepEqual(evidence.orgSelf.after.teams, []); for (const t of teams) assert.equal((await send(`/api/v1/teams/${t.id}/members/${member.user.login}`, owner, 'PUT')).status, 204); }
    else { assert.ok([403, 404].includes(evidence.orgSelf.status)); assert.equal(evidence.orgSelf.after.teams.length, 2); }
    step('ordinary member organization self-removal permission and complete team effects measured');
    const all = await send(root + '/teams?limit=50&page=1'); assert.equal(all.status, 200); const owners = all.data.find((t: any) => t.name === 'Owners'); assert.ok(owners);
    evidence.lastOwner = { team: (await send(`/api/v1/teams/${owners.id}/members/${owner.user.login}`, owner, 'DELETE')).status, org: (await send(root + '/members/' + owner.user.login, owner, 'DELETE')).status };
    assert.ok(evidence.lastOwner.team >= 400); assert.ok(evidence.lastOwner.org >= 400); assert.equal((await send(`/api/v1/teams/${owners.id}/members/${owner.user.login}`)).status, 200);
    step('last owner self-removal rejected without deleting ownership');
    assert.equal((await send(`/api/v1/teams/${owners.id}/members/${member.user.login}`, owner, 'PUT')).status, 204);
    evidence.additionalOwner = { org: (await send(orgPath, member, 'DELETE')).status, after: await memberships() };
    if (evidence.additionalOwner.org === 204) assert.equal(evidence.additionalOwner.after.org, false);
    step('self-removal after explicit native owner promotion measured separately');
    evidence.decision = { memberTeam: evidence.teamSelf.status === 204 ? 'GO_NATIVE_ONLY' : 'NO_GO', memberOrganization: evidence.orgSelf.status === 204 ? 'GO_NATIVE_ONLY' : 'NO_GO' };
    completed = true;
  } finally { writeFileSync(path.join(work, 'organization-self-exit-native.json'), JSON.stringify({ completed, checks, evidence, nativeOnly: true, realOAuth: false, productionEnabled: false, mockedResponses: false, credentialsRecorded: false }, null, 2)); }
  return 'Organization self-exit native permissions measured; not product acceptance';
}
