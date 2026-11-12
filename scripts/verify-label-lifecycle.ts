// Disposable native gate; credentials and DB files never enter the report.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyLabelLifecycle(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], traffic: { path: string; method: string; status: number }[] = [], observations: Record<string, unknown> = {};
  let completed = false;
  const send = async (url: string, actor = owner, method = 'GET', body?: unknown, extra: Record<string, string> = {}) => {
    const r = await fetch(adapter.config.giteaUrl + '/api/v1' + url, { method, headers: { Authorization: `Bearer ${actor.accessToken}`, ...extra, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(10000) });
    traffic.push({ path: url, method, status: r.status }); const text = await r.text(); return { status: r.status, data: text ? JSON.parse(text) : undefined };
  };
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('PASS label lifecycle native: ' + name); };
  try {
    observations.version = (await send('/version')).data.version;
    const repo = await service.create(owner, { name: 'label-lifecycle-native', description: 'Disposable label lifecycle', visibility: 'private' });
    const foreign = await service.create(owner, { name: 'label-lifecycle-foreign', description: 'Disposable foreign labels', visibility: 'private' });
    const root = `/repos/${repo.owner}/${repo.name}`, other = `/repos/${foreign.owner}/${foreign.name}`;
    const create = async (base: string, name: string) => { const r = await send(base + '/labels', owner, 'POST', { name, color: '00aabb', description: '', exclusive: false, is_archived: false }); assert.equal(r.status, 201); return r.data; };
    const label = await create(root, 'editable'), anchor = await create(root, 'anchor'), alien = await create(other, 'foreign');
    await step('ordinary reader can read but cannot edit or delete repository label definitions', async () => {
      assert.equal((await send(root + '/labels/' + label.id, member)).status, 404); await service.setMember(owner, repo, member.user.login, 'read');
      assert.equal((await send(root + '/labels/' + label.id, member)).status, 200);
      for (const method of ['PATCH', 'DELETE']) assert.ok([403, 404].includes((await send(root + '/labels/' + label.id, member, method, method === 'PATCH' ? { name: 'denied' } : undefined)).status));
      assert.equal((await send(root + '/labels/' + label.id)).data.name, 'editable');
    });
    await service.setMember(owner, repo, member.user.login, 'write');
    const first = await service.open(owner, repo, 'issues', { title: 'First unchanged issue', body: 'Keep first body' });
    const second = await service.open(owner, repo, 'issues', { title: 'Second unchanged issue', body: 'Keep second body' });
    assert.equal((await send(root + '/branches', owner, 'POST', { new_branch_name: 'label-pr', old_branch_name: 'main' })).status, 201);
    assert.equal((await send(root + '/contents/lifecycle.txt', owner, 'POST', { branch: 'label-pr', message: 'Native PR fixture', content: Buffer.from('fixture\n').toString('base64') })).status, 201);
    const pull = await service.open(owner, repo, 'pulls', { title: 'Unchanged PR', body: 'Keep PR body', head: 'label-pr', base: 'main' });
    const numbers = [first.number, second.number, pull.number];
    for (const number of numbers) assert.equal((await send(root + `/issues/${number}/labels`, owner, 'POST', { labels: [label.id, anchor.id] })).status, 200);
    await step('non-admin writer edits only fields; stale If-Match is ignored, not a compare-and-swap', async () => {
      const r = await send(root + '/labels/' + label.id, member, 'PATCH', { name: '修改后的标签', color: '112233', description: 'Updated description' }, { 'If-Match': '"deliberately-stale"' });
      assert.equal(r.status, 200); assert.equal(r.data.id, label.id); assert.equal(r.data.name, '修改后的标签'); assert.equal(r.data.color, '112233'); assert.equal(r.data.description, 'Updated description'); assert.equal(r.data.exclusive, false); assert.equal(r.data.is_archived, false);
      observations.wrongIfMatchAccepted = true;
      for (const number of numbers) { const rows = (await send(root + `/issues/${number}/labels`)).data; assert.equal(rows.find((v: any) => v.id === label.id).name, '修改后的标签'); assert.ok(rows.some((v: any) => v.id === anchor.id)); }
    });
    await step('foreign ID lookup/edit rejected; native DELETE may acknowledge a no-op, foreign state must remain intact', async () => {
      const statuses: Record<string, number> = {};
      for (const method of ['GET', 'PATCH', 'DELETE']) statuses[method] = (await send(root + '/labels/' + alien.id, member, method, method === 'PATCH' ? { name: 'alien-edit' } : undefined)).status;
      assert.equal(statuses.GET, 404); assert.equal(statuses.PATCH, 404); assert.ok([204, 404].includes(statuses.DELETE)); observations.foreignId = statuses;
      assert.equal((await send(other + '/labels/' + alien.id)).data.name, 'foreign');
    });
    await step('definition deletion detaches both Issues and PR; unrelated label and issue/PR content survive', async () => {
      assert.equal((await send(root + '/labels/' + label.id, member, 'DELETE')).status, 204); assert.equal((await send(root + '/labels/' + label.id)).status, 404);
      for (const [index, number] of numbers.entries()) { assert.deepEqual((await send(root + `/issues/${number}/labels`)).data.map((v: any) => v.id), [anchor.id]); const row = (await send(root + '/issues/' + number)).data; assert.equal(row.title, [first.title, second.title, pull.title][index]); assert.equal(row.body, ['Keep first body', 'Keep second body', 'Keep PR body'][index]); }
    });
    await step('archived native behavior recorded, portal must enforce its own archive prohibition', async () => {
      assert.equal((await send(root, owner, 'PATCH', { archived: true })).status, 200);
      const edit = await send(root + '/labels/' + anchor.id, member, 'PATCH', { name: 'after-archive' });
      const remove = await send(root + '/labels/' + anchor.id, member, 'DELETE');
      observations.archived = { editStatus: edit.status, deleteStatus: remove.status, finalLookup: (await send(root + '/labels/' + anchor.id)).status };
    });
    completed = true;
  } finally { writeFileSync(path.join(work, 'label-lifecycle-native.json'), JSON.stringify({ completed, realGitea: true, realOAuth: false, scopedFixtureTokens: true, productScopeChanged: false, productionEnabled: false, observations, checks, traffic }, null, 2)); }
  return `label lifecycle native gate: ${checks.length} groups; no CAS; deletion detaches Issues/PR`;
}
