// Runs only against the fresh fictional fixture created by verify-collaboration.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { GiteaAdapter } from '../server/gitea';
import { GiteaCollaboration, mapPull } from '../server/collaboration';
import { OrganizationManagement } from '../server/organization-management';
import { OrganizationInvitations } from '../server/organization-invitations';
import { ReleaseContext } from '../server/releases';
import { releaseObservation } from '../shared/management';
import { NotificationContext } from '../server/notifications';
import { markNotificationRead } from '../server/notification-write';
import { mergeForkPull } from '../server/fork-merge';
import { PortalError, type Identity } from '../server/domain';
import { verifyManagementPortal } from './verify-management-portal';

export const MANAGEMENT_PROBE_SCOPES = ['write:user', 'write:repository', 'write:issue', 'write:organization', 'write:notification'];
export async function verifyManagement(adapter: GiteaAdapter, alice: Identity, bob: Identity, passwords: Map<string, string>, work: string, portal: boolean) {
  const checks: string[] = [], ids: Record<string, any> = {};
  const store = new OrganizationInvitations(path.join(work, 'invitations.sqlite'), adapter.config.giteaUrl);
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('PASS management: ' + name); };
  const current = async () => alice, audit = () => {}, service = new GiteaCollaboration(adapter);
  const access = (actor: Identity) => async (id: number) => ({ identity: actor, repo: await adapter.repo(actor, id) });
  const send = async (url: string, method = 'GET', body?: any, actor = alice) => adapter.request<any>(url, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  try {
    await step('private organization creation, owner-only lists and simple team creation/edit', async () => {
      const org = await OrganizationManagement.create(adapter, current, { login: 'management-lab', name: 'Management fixture', confirm: true }); ids.org = org;
      const management = await OrganizationManagement.open(adapter, current, org.login);
      let team;
      try { team = await management.createTeam({ name: 'contributors', permission: 'read', confirm: true }); }
      catch (e) { writeFileSync(path.join(work, 'native-team-observation.json'), JSON.stringify((await send(`/api/v1/orgs/${org.login}/teams`)).data, null, 2)); throw e; }
      assert.equal(team.editable, true);
      team = await management.teamRole(team.id, { revision: team.revision, permission: 'write', confirm: true }); assert.equal(team.permission, 'write'); ids.team = team;
      await assert.rejects(OrganizationManagement.open(adapter, async () => bob, org.login));
      assert.ok((await management.page('teams', 1)).items.some(t => t.id === team.id));
    });
    await step('recipient-bound invitation acceptance does not join; owner explicitly applies, never replays', async () => {
      const management = await OrganizationManagement.open(adapter, current, ids.org.login);
      const item = await management.invite({ teamId: ids.team.id, revision: ids.team.revision, login: bob.user.login, confirm: true }, store);
      assert.equal(store.list(bob.user.id, false, 1).items[0].id, item.id);
      const accepted = store.transition(item.id, 'pending', 'accepted');
      assert.equal((await send('/api/v1/teams/' + ids.team.id + '/members')).data.some((m: any) => m.id === bob.user.id), false);
      const applied = await management.applyInvitation(accepted, store); assert.equal(applied.state, 'applied');
      await assert.rejects(management.applyInvitation(applied, store));
      ids.invitation = item.id;
    });
    await step('member/owner role changes preserve current owner; organization and team removal', async () => {
      const management = await OrganizationManagement.open(adapter, current, ids.org.login);
      await management.memberRole({ login: bob.user.login, userId: bob.user.id, expectedRole: 'member', role: 'owner', confirm: true });
      await assert.rejects(management.removeMember({ login: bob.user.login, userId: bob.user.id, confirm: true }));
      await management.memberRole({ login: bob.user.login, userId: bob.user.id, expectedRole: 'owner', role: 'member', confirm: true });
      const repo = (await send(`/api/v1/orgs/${ids.org.login}/repos`, 'POST', { name: 'bound-project', private: true, auto_init: true })).data; ids.orgRepo = repo.id;
      await management.binding(ids.team.id, { repoId: repo.id, revision: ids.team.revision, bound: true, confirm: true });
      assert.ok((await management.teamPage(ids.team.id, 'repos', 1)).items.some(r => r.id === repo.id));
      await management.binding(ids.team.id, { repoId: repo.id, revision: ids.team.revision, bound: false, confirm: true });
      await management.removeMember({ login: bob.user.login, userId: bob.user.id, revision: ids.team.revision, confirm: true }, ids.team.id);
      const again = await management.invite({ teamId: ids.team.id, revision: ids.team.revision, login: bob.user.login, confirm: true }, store);
      await management.applyInvitation(store.transition(again.id, 'pending', 'accepted'), store);
      await management.removeMember({ login: bob.user.login, userId: bob.user.id, confirm: true });
      assert.equal((await management.page('members', 1)).items.some(u => u.id === bob.user.id), false);
    });
    const repo = await service.create(alice, { name: 'management-release', description: 'Disposable fixture', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`; ids.repo = repo.id;
    await step('existing-tag draft is explicitly published and read back; stale snapshots and read-only writers rejected', async () => {
      const sha = (await send(root + '/branches/main')).data.commit.id;
      await send(root + '/tags', 'POST', { tag_name: 'v1-fixture', target: sha });
      const context = await ReleaseContext.open(adapter, repo.id, access(alice), audit);
      const draft = await context.create({ tagName: 'v1-fixture', tagObjectSha: sha, commitSha: sha, name: 'Fixture release', body: 'Publication test', prerelease: false }); ids.release = draft.id;
      await assert.rejects(context.publish(draft.id, { expected: 'stale', confirm: true }));
      const published = await context.publish(draft.id, { expected: releaseObservation(draft), confirm: true }); assert.equal(published.draft, false);
      await service.setMember(alice, repo, bob.user.login, 'read');
      await assert.rejects((await ReleaseContext.open(adapter, repo.id, access(bob), audit)).publish(draft.id, { expected: releaseObservation(published), confirm: true }));
    });
    await step('current recipient read state writes only the selected thread; other recipients denied', async () => {
      await send(root + '/subscription', 'PUT', { subscribed: true, ignored: false }, bob);
      await service.open(alice, repo, 'issues', { title: 'Read-state fixture', body: 'Synthetic issue' });
      let list = await NotificationContext.list(adapter, async () => bob, access(bob), {});
      for (let i = 0; !list.items.length && i < 30; i++) { await new Promise(r => setTimeout(r, 300)); list = await NotificationContext.list(adapter, async () => bob, access(bob), {}); }
      assert.ok(list.items.length); const item = list.items[0]; ids.notification = item;
      await assert.rejects(markNotificationRead(adapter, async () => alice, access(alice), item.id, { expected: item, confirm: true }));
      await send(root, 'PATCH', { has_issues: false });
      await assert.rejects(markNotificationRead(adapter, async () => bob, access(bob), item.id, { expected: item, confirm: true }), (e: any) => e.status === 422 && e.code === 'NOTIFICATION_UNIT_DISABLED');
      assert.equal((await send('/api/v1/notifications/threads/' + item.id, 'GET', undefined, bob)).data.unread, true);
      await send(root, 'PATCH', { has_issues: true });
      assert.equal((await markNotificationRead(adapter, async () => bob, access(bob), item.id, { expected: item, confirm: true })).unread, false);
      assert.equal((await NotificationContext.list(adapter, async () => bob, access(bob), {})).items.some(n => n.id === item.id), false);
    });
    await step('direct private Fork merge binds both repositories and native atomic head/protection enforcement', async () => {
      const fork = (await send(root + '/forks', 'POST', { name: 'management-fork' }, bob)).data;
      const source = `/api/v1/repos/${bob.user.login}/${fork.name}`; let ready = false;
      for (let i = 0; i < 40; i++) { try { ready = !!(await send(source + '/branches/main', 'GET', undefined, bob)).data.commit.id; } catch {} if (ready) break; await new Promise(r => setTimeout(r, 300)); }
      assert.ok(ready);
      await service.setMember(bob, await adapter.repo(bob, fork.id), alice.user.login, 'read');
      await send(source + '/branches', 'POST', { old_branch_name: 'main', new_branch_name: 'contribution' }, bob);
      await send(source + '/contents/contribution.txt', 'POST', { branch: 'contribution', message: 'Fork change', content: Buffer.from('contribution\n').toString('base64') }, bob);
      const raw = (await send(root + '/pulls', 'POST', { title: 'Fork fixture', base: 'main', head: `${bob.user.login}:contribution` }, bob)).data;
      let pull = mapPull(raw);
      for (let i = 0; pull.mergeable !== true && i < 40; i++) { await new Promise(r => setTimeout(r, 300)); pull = mapPull((await send(root + '/pulls/' + pull.number)).data); }
      ids.pull = pull;
      const input = { headRepoId: fork.id, baseSha: pull.baseSha, headSha: pull.headSha, baseBranch: pull.base, headBranch: pull.head, method: 'merge', confirm: true };
      await service.setMember(bob, await adapter.repo(bob, fork.id), alice.user.login, null);
      await assert.rejects(mergeForkPull(adapter, repo.id, pull.number, input, access(alice), async () => {}), (e: any) => e.status === 404);
      await service.setMember(bob, await adapter.repo(bob, fork.id), alice.user.login, 'read');
      const stale = await send(root + `/pulls/${pull.number}/merge`, 'POST', { do: 'merge', head_commit_id: '0'.repeat(40), force_merge: false }).then(() => false, e => e instanceof PortalError && e.status === 409); assert.equal(stale, true);
      await send(root + '/branch_protections', 'POST', { rule_name: 'main', enable_push: false, enable_force_push: false, required_approvals: 1, block_admin_merge_override: true });
      await assert.rejects(mergeForkPull(adapter, repo.id, pull.number, input, access(alice), async () => {}));
      // An independent reviewer supplies the native approval, never force or loosen protection.
      await service.setMember(alice, repo, bob.user.login, 'write');
      await send(root + `/pulls/${pull.number}/reviews`, 'POST', { event: 'APPROVED', body: 'Independent fixture approval', commit_id: pull.headSha }, alice);
      const result = await mergeForkPull(adapter, repo.id, pull.number, input, access(alice), async () => {}); assert.equal(result.merged, true);
    });
    if (portal) await verifyManagementPortal(adapter, alice, bob, passwords, work, ids, checks);
    return `Management native ${checks.length} checks${portal ? ' and real portal OAuth' : ''}`;
  } finally { store.close(); writeFileSync(path.join(work, 'management-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, checks, scope: portal ? 'NATIVE_AND_REAL_PORTAL_OAUTH' : 'NATIVE_SERVICE_GATE', defaultOff: true, externalImportEnabled: false }, null, 2)); }
}
