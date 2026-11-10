import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GiteaAdapter } from './gitea';
import { OrganizationManagement } from './organization-management';
import { OrganizationInvitations } from './organization-invitations';
import type { Identity } from './domain';

function fixture() {
  const actor: Identity = { user: { id: 1, login: 'alice', name: 'Alice' }, oauthScopes: ['write:user', 'write:repository', 'write:issue', 'write:organization'] };
  const org = { id: 3, name: 'lab', full_name: 'Lab' }, raw: any = { id: 2, name: 'contributors', organization: null, permission: 'none', description: '', units: ['repo.code', 'repo.issues'], units_map: { 'repo.code': 'read', 'repo.issues': 'read' }, includes_all_repositories: false, can_create_org_repo: false, visibility: 'private' };
  const state = { owner: true, targetOwner: false, listed: true, repoOwner: 3, uncertain: false, changedActor: false }, writes: string[] = [];
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url, init) => {
    const p = new URL(String(url)).pathname, m = init?.method || 'GET';
    if (m !== 'GET') { writes.push(`${m} ${p}`); if (state.uncertain) throw Error('lost native response'); }
    if (p === '/api/v1/orgs/lab') return Response.json(org);
    if (p.includes('/orgs/lab/permissions')) return Response.json({ is_owner: p.includes('/users/alice/') ? state.owner : state.targetOwner, can_write: true });
    if (p === '/api/v1/orgs/lab/teams') return Response.json(state.listed ? [raw] : []);
    if (p === '/api/v1/teams/2') { if (m === 'PATCH') { const body = JSON.parse(String(init?.body)); raw.units_map = body.units_map; } return Response.json(raw); }
    if (p === '/api/v1/users/bob') return Response.json({ id: 4, login: 'bob' });
    if (p === '/api/v1/users/alice') return Response.json({ id: 1, login: 'alice' });
    if (p === '/api/v1/repositories/8') return Response.json({ id: 8, name: 'project', owner: { id: state.repoOwner, login: state.repoOwner === 3 ? 'lab' : 'other' }, archived: false });
    if (p === '/api/v1/orgs/lab/members/bob') return new Response(null, { status: 204 });
    return new Response(null, { status: 404 });
  });
  const current = async () => state.changedActor ? { ...actor, user: { ...actor.user, id: 99 } } : actor;
  const open = () => OrganizationManagement.open(adapter, current, 'lab');
  return { open, actor, state, raw, writes, adapter, current };
}
test('organization mutation requires an exact write grant and current ownership, not can_write', async () => {
  const f = fixture(); f.state.owner = false; await assert.rejects(f.open(), (e: any) => e.code === 'ORGANIZATION_OWNER_REQUIRED'); assert.equal(f.writes.length, 0);
  f.state.owner = true; f.actor.oauthScopes = ['all']; await assert.rejects(f.open(), (e: any) => e.code === 'ORGANIZATION_REAUTH_REQUIRED');
});
test('native units_map permissions and omitted organization require scoped team proof', async () => {
  const f = fixture(), service = await f.open(), teams = await service.page('teams', 1); assert.equal(teams.items[0].permission, 'read'); assert.equal(teams.items[0].editable, true);
  f.state.listed = false; await assert.rejects(service.teamRole(2, { revision: teams.items[0].revision, permission: 'write', confirm: true })); assert.equal(f.writes.length, 0);
});
test('stale and advanced teams cannot be overwritten or used for invitations', async () => {
  for (const change of [(r: any) => { r.includes_all_repositories = true; }, (r: any) => { r.can_create_org_repo = true; }, (r: any) => { r.name = 'Owners'; r.permission = 'owner'; }, (r: any) => { r.units_map['repo.wiki'] = 'admin'; }]) {
    const f = fixture(), s = await f.open(), before = (await s.page('teams', 1)).items[0]; change(f.raw);
    await assert.rejects(s.teamRole(2, { revision: before.revision, permission: 'write', confirm: true })); assert.equal(f.writes.length, 0);
  }
});
test('owner revocation and actor changes before writes fail closed', async () => {
  const f = fixture(), s = await f.open(); f.state.owner = false; await assert.rejects(s.createTeam({ name: 'other', permission: 'read', confirm: true })); assert.equal(f.writes.length, 0);
  const g = fixture(), t = await g.open(); g.state.changedActor = true; await assert.rejects(t.createTeam({ name: 'other', permission: 'read', confirm: true })); assert.equal(g.writes.length, 0);
});
test('self/owner removal and cross-organization repository binding are rejected before dispatch', async () => {
  const f = fixture(), s = await f.open(); await assert.rejects(s.removeMember({ login: 'alice', userId: 1, confirm: true })); f.state.targetOwner = true; await assert.rejects(s.removeMember({ login: 'bob', userId: 4, confirm: true }));
  f.state.repoOwner = 99; const team = (await s.page('teams', 1)).items[0]; await assert.rejects(s.binding(2, { repoId: 8, revision: team.revision, bound: true, confirm: true })); assert.equal(f.writes.length, 0);
});
test('unknown native team-role result dispatches once and never retries', async () => {
  const f = fixture(), s = await f.open(), team = (await s.page('teams', 1)).items[0]; f.state.uncertain = true;
  await assert.rejects(s.teamRole(2, { revision: team.revision, permission: 'write', confirm: true }), (e: any) => e.code === 'ORGANIZATION_WRITE_UNCERTAIN'); assert.equal(f.writes.length, 1);
});
const inviteData = () => ({ org: { id: 3, login: 'lab', name: 'Lab' }, team: { id: 2, orgId: 3, name: 'contributors', permission: 'read' as const, revision: 'a'.repeat(64), editable: true }, issuer: { id: 1, login: 'alice' }, recipient: { id: 4, login: 'bob' } });
test('invitations persist consent/state without credentials and isolate recipient/sender lists', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'whu-invitations-')), 'invitations.sqlite'); let store = new OrganizationInvitations(file, 'http://localhost');
  const item = store.create(inviteData()); assert.equal(store.list(99, false, 1).items.length, 0); assert.equal(store.list(4, false, 1).items[0].state, 'pending'); assert.equal(store.list(1, true, 1).items[0].id, item.id);
  assert.throws(() => store.create(inviteData()), (e: any) => e.status === 409); store.transition(item.id, 'pending', 'accepted'); store.transition(item.id, 'accepted', 'applying'); store.close();
  store = new OrganizationInvitations(file, 'http://localhost'); assert.equal(store.get(item.id)?.state, 'applying'); assert.doesNotMatch(JSON.stringify(store.get(item.id)), /accessToken|oauthScopes|password/); assert.throws(() => store.transition(item.id, 'accepted', 'applying')); store.close();
  assert.throws(() => new OrganizationInvitations(file, 'https://other.invalid'), /another Gitea origin/);
});
test('expired invitations cannot be accepted or dispatched; stale consent never grants new team permissions', async t => {
  const store = new OrganizationInvitations(':memory:', 'http://localhost'); t.after(() => store.close()); const item = store.create(inviteData());
  t.mock.method(Date, 'now', () => Date.parse(item.expiresAt) + 1); assert.throws(() => store.transition(item.id, 'pending', 'accepted')); t.mock.restoreAll();
  store.transition(item.id, 'pending', 'accepted'); const f = fixture(), s = await f.open(); await assert.rejects(s.applyInvitation(store.get(item.id)!, store)); assert.equal(f.writes.length, 0);
});
