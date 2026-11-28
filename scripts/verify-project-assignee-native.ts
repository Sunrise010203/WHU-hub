import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { verifyProjectEventsNative } from './verify-project-events-native';

export async function verifyProjectAssigneeNative(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>, startCoverage: () => string) {
  const checks: string[] = [], statuses: number[] = []; let completed = false, phase = 'native feed regression';
  try {
    const regression = await verifyProjectEventsNative(adapter, service, owner, reader, passwords, work, restartNative, startCoverage, async (identity, repository) => {
      const root = `/api/v1/repos/${repository.owner}/${repository.name}`;
      const read = async (suffix: string, actor = owner) => (await adapter.request<any>(root + suffix, actor)).data;
      const assigned = async (n: number) => { const value = (await read('/issues/' + n)).assignees; const users = value === null ? [] : value; assert.ok(Array.isArray(users)); return users.map((user: any) => user.id); };
      const fixture = async (suffix: string, method: string, body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
      await service.setMember(owner, repository, reader.user.login, 'write');
      const project = await fixture('/projects', 'POST', { title: 'Conditional assignee native', template_type: 'none', card_type: 'text_only' });
      const memberPath = `/projects/${project.id}/membership/reliable`, endpoint = root + `/projects/${project.id}/assignee/reliable`;
      const observe = (id: number) => read(memberPath + '?target_id=' + id, identity);
      const join = async (id: number) => { const before = await read(memberPath + '?target_id=' + id); return fixture(memberPath, 'POST', { operation: 'attach', target_id: id, position: { unassigned: true }, expected_revision: before.revision }); };
      const issue = async () => { const value = await fixture('/issues', 'POST', { title: 'Conditional assignee issue', body: 'PRIVATE-CONDITIONAL-BODY' }); await join(value.id); return value; };
      const options = async (id: number, user: Pick<Identity['user'], 'id' | 'login'> = owner.user) => { const before = await observe(id); const member = before.members.find((row: any) => row.issue_id === id); assert.ok(member); return { expected_revision: before.revision, member_id: member.id, target_id: id, assignee_id: user.id, assignee_login: user.login }; };
      const send = async (body: unknown, expected?: number) => {
        const response = await fetch(adapter.config.giteaUrl + endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { Authorization: 'Bearer ' + identity.accessToken, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const value = await response.json(); statuses.push(response.status); if (expected !== undefined) assert.equal(response.status, expected, JSON.stringify(value));
        if (response.ok) { assert.equal(response.headers.get('x-gitea-project-assignee'), 'empty-v1'); assert.equal(response.headers.get('cache-control'), 'no-store, private'); assert.equal(value.capability, 'project-assignee-empty-v1'); } else assert.equal(response.headers.get('x-gitea-project-assignee'), null);
        return { status: response.status, value };
      };
      phase = 'actual issue and pull conditional additions';
      const first = await issue(), pullAPI = (await read('/pulls?state=all&limit=50'))[0]; assert.ok(pullAPI?.number); assert.equal(pullAPI.merged, true); const pull = await read('/issues/' + pullAPI.number); assert.ok(pull.pull_request); await join(pull.id);
      for (const value of [first, pull]) { const r = await send(await options(value.id), 200); assert.equal(r.value.applied, true); assert.deepEqual(r.value.assignee_ids, [owner.user.id]); assert.deepEqual(await assigned(value.number), [owner.user.id]); }
      checks.push('original four-scope nonadmin OAuth performs real empty-set conditional additions for native Issue and merged Pull with exact readback');
      phase = 'preserve existing and concurrent conditional writes';
      const unchanged = await send(await options(first.id, reader.user), 200); assert.equal(unchanged.value.applied, false); assert.deepEqual(unchanged.value.assignee_ids, [owner.user.id]);
      const contested = await issue(), a = await options(contested.id), b = { ...a, assignee_id: reader.user.id, assignee_login: reader.user.login };
      const race = await Promise.all([send(a), send(b)]); assert.equal(race.filter(r => r.status === 200 && r.value.applied).length, 1); for (const r of race) assert.ok(r.status === 200 || r.status === 409); assert.equal((await assigned(contested.number)).length, 1);
      checks.push('existing manual assignee set preserved without insertion and two independent conditional requests have only one empty-set winner');
      phase = 'actual ordinary assignee race';
      const manual = await issue(), intent = await options(manual.id);
      const [conditional] = await Promise.all([send(intent), fixture('/issues/' + manual.number + '/assignees', 'POST', { assignees: [reader.user.login] })]); assert.ok(conditional.status === 200 || conditional.status === 409);
      const manualIDs = await assigned(manual.number); assert.ok(manualIDs.includes(reader.user.id)); assert.ok(manualIDs.length <= 2);
      checks.push('actual ordinary native manual assignment competes with conditional write and is never removed or replaced');
      phase = 'real member replacement and revision conflict';
      const moved = await issue(), old = await options(moved.id); let before = await read(memberPath + '?target_id=' + moved.id);
      await fixture(memberPath, 'POST', { operation: 'detach', target_id: moved.id, expected_revision: before.revision }); await join(moved.id);
      const replacement = await options(moved.id); assert.notEqual(old.member_id, replacement.member_id); await send({ ...replacement, member_id: old.member_id }, 409);
      await fixture('/issues/' + moved.number, 'PATCH', { title: 'Changed after observation' }); await send(replacement, 409); assert.deepEqual(await assigned(moved.number), []);
      checks.push('actual detach and reattach rejects the old native member row even with fresh revision; actual observed issue change rejects stale revision');
      phase = 'real current permission revocation and disabled units';
      const guarded = await issue(), guard = await options(guarded.id);
      await service.setMember(owner, repository, reader.user.login, 'read'); await send(guard, 403); await service.setMember(owner, repository, reader.user.login, 'write');
      for (const field of ['has_issues', 'has_pull_requests']) { const current = await options(guarded.id); await fixture('', 'PATCH', { [field]: false }); await send(current, 404); await fixture('', 'PATCH', { [field]: true }); }
      assert.deepEqual(await assigned(guarded.number), []);
      const target = (await adapter.request<any>('/api/v1/users/sandbox-scanner', owner)).data;
      await service.setMember(owner, repository, target.login, 'write'); const targetIntent = await options(guarded.id, target);
      await service.setMember(owner, repository, target.login, null); await send(targetIntent, 404); assert.deepEqual(await assigned(guarded.number), []);
      const badLogin = await options(guarded.id); await send({ ...badLogin, assignee_login: badLogin.assignee_login + '-not-current' }, 404);
      checks.push('actual writer revocation, Issue/Pull unit disabling and target actual collaborator revocation and exact login mismatch refuse without effects or success headers');
      phase = 'real restart and explicit new conditional operation';
      await restartNative(); assert.deepEqual(await assigned(first.number), [owner.user.id]);
      const restored = await send(await options(first.id), 200); assert.equal(restored.value.applied, false); assert.deepEqual(restored.value.assignee_ids, [owner.user.id]);
      assert.equal((await read('/issues/' + first.number)).body, 'PRIVATE-CONDITIONAL-BODY');
      checks.push('native restart retains the assignment; fresh explicit conditional observation preserves it without replaying an insertion, not retry/idempotency certification');
    });
    completed = true; return regression + `; native conditional assignee ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'project-assignee-native.json'), JSON.stringify({ completed, phase, checks, statuses, realOAuth: true, actualNativeAPIs: true, seededBusinessRows: false, mockedResponses: false, scope: 'NATIVE_CONDITIONAL_EMPTY_SET_ASSIGNMENT_ONLY_NOT_AUTOMATIC_ASSIGNEE_WORKER', automaticAssigneeWorker: false, durableDispatchIntent: false, fullR02_4: false, deployed: false }, null, 2)); }
}
