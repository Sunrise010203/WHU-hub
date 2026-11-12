// Only new disposable repositories; native discovery precedes product contracts.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyIssueGovernanceGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, reader: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const send = async (p: string, method = 'GET', body?: unknown, actor = owner, headers = {}) => {
    const r = await fetch(adapter.config.giteaUrl + p, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null };
  };
  try {
    const spec = await send('/swagger.v1.json'); assert.equal(spec.status, 200);
    observations.schema = Object.fromEntries(Object.entries(spec.data.paths).filter(([p]) => /issues.*(dependencies|blocks|lock)/.test(p)).map(([p, v]) => [p, Object.keys(v as object)]));
    observations.definitions = { IssueMeta: spec.data.definitions.IssueMeta, LockIssueOption: spec.data.definitions.LockIssueOption };
    const repo = await service.create(owner, { name: 'issue-governance-native', description: '', visibility: 'private' });
    await service.setMember(owner, repo, member.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
    const a = await send(root + '/issues', 'POST', { title: 'Issue A', body: 'A body' }, member), b = await send(root + '/issues', 'POST', { title: 'Issue B', body: 'B body' }); assert.equal(a.status, 201); assert.equal(b.status, 201);
    observations.repoId = repo.id;
    const p = `/issues/${a.data.number}`, q = `/issues/${b.data.number}`, meta = { owner: repo.owner, repo: repo.name, index: b.data.number };
    const request = (suffix: string, method = 'GET', body?: unknown, actor = owner, headers = {}) => send(root + suffix, method, body, actor, headers);
    const invariant = (r: any) => [r.id, r.number, r.title, r.body, r.state, r.user.id, r.labels, r.assignees, r.milestone];
    const refs = async () => (await request('/git/refs')).data.map((r: any) => [r.ref, r.object.sha]); const refsBefore = await refs();
    const add = await request(p + '/dependencies', 'POST', meta, member); assert.equal(add.status, 201); observations.addStatus = add.status;
    const dependencies = await request(p + '/dependencies?limit=1&page=1', 'GET', undefined, reader), blocks = await request(q + '/blocks?limit=1&page=1');
    assert.deepEqual(dependencies.data.map((r: any) => r.number), [b.data.number]); assert.deepEqual(blocks.data.map((r: any) => r.number), [a.data.number]); assert.deepEqual((await request(p + '/dependencies?limit=1&page=2')).data, []);
    observations.directionAndPagination = true;
    observations.cycleStatus = (await request(q + '/dependencies', 'POST', { ...meta, index: a.data.number }, member)).status; assert.equal(observations.cycleStatus, 500); assert.deepEqual((await request(q + '/dependencies')).data, []);
    observations.selfStatus = (await request(p + '/dependencies', 'POST', { ...meta, index: a.data.number }, member)).status; assert.equal(observations.selfStatus, 201);
    observations.selfPersisted = (await request(p + '/dependencies')).data.some((r: any) => r.id === a.data.id); assert.equal(observations.selfPersisted, true);
    assert.equal((await request(p + '/dependencies', 'DELETE', { ...meta, index: a.data.number }, member)).status, 201);
    observations.duplicateStatus = (await request(p + '/dependencies', 'POST', meta, member)).status; assert.equal(observations.duplicateStatus, 500);
    observations.readonlyRemoveStatus = (await request(p + '/dependencies', 'DELETE', meta, reader)).status; assert.equal(observations.readonlyRemoveStatus, 404);
    observations.removeStatus = (await request(p + '/dependencies', 'DELETE', meta, member)).status; assert.equal(observations.removeStatus, 201);
    assert.deepEqual((await request(p + '/dependencies')).data, []);
    observations.removeAgainStatus = (await request(p + '/dependencies', 'DELETE', meta, member)).status; assert.equal(observations.removeAgainStatus, 500);
    checks.push('dependency add/list/reverse/cycle/self/duplicate/read/remove observed');
    assert.equal((await request(p + '/lock', 'PUT', {}, member)).status, 403); assert.equal((await request(p + '/lock', 'PUT', {}, reader)).status, 403);
    assert.equal((await request(p + '/lock', 'PUT', {}, owner, { 'If-Match': '"wrong"' })).status, 204);
    assert.equal((await request(p)).data.is_locked, true);
    observations.lockedReadCommentStatus = (await request(p + '/comments', 'POST', { body: 'Read comment when locked' }, reader)).status;
    observations.lockedWriteCommentStatus = (await request(p + '/comments', 'POST', { body: 'Writer comment when locked' }, member)).status;
    assert.equal(observations.lockedReadCommentStatus, 403); assert.equal(observations.lockedWriteCommentStatus, 201);
    assert.equal((await request(p + '/lock', 'DELETE', undefined, member)).status, 403); assert.equal((await request(p + '/lock', 'DELETE')).status, 204); assert.equal((await request(p)).data.is_locked, false);
    observations.nativeCAS = false; checks.push('admin-only lock/unlock; locked read denied but writer may comment; no CAS');
    assert.equal((await request(p + '/pin', 'POST', undefined, member)).status, 403); assert.equal((await request(p + '/pin', 'POST')).status, 204);
    const pinned = await request('/issues/pinned', 'GET', undefined, reader); assert.equal(pinned.status, 200); assert.deepEqual(pinned.data.map((r: any) => r.id), [a.data.id]);
    observations.pinnedRow = { pinOrder: (await request(p)).data.pin_order, listPinOrder: pinned.data[0].pin_order };
    assert.equal((await request(q + '/pin', 'POST')).status, 204); assert.deepEqual((await request('/issues/pinned')).data.map((r: any) => r.id), [a.data.id, b.data.id]);
    assert.equal((await request(p + '/pin', 'DELETE')).status, 204); assert.deepEqual((await request('/issues/pinned')).data.map((r: any) => r.id), [b.data.id]); assert.equal((await request(q + '/pin', 'DELETE')).status, 204);
    assert.deepEqual(invariant((await request(p)).data), invariant(a.data)); assert.deepEqual(await refs(), refsBefore);
    checks.push('admin-only pin/unpin, reader list, other pin order/content/refs preserved');
    assert.equal((await request('', 'PATCH', { has_issues: false })).status, 200);
    observations.disabledUnit = { lockStatus: (await request(p + '/lock', 'PUT', {})).status, pinStatus: (await request(p + '/pin', 'POST')).status };
    assert.equal((await request('', 'PATCH', { has_issues: true })).status, 200);
    assert.equal((await request('', 'PATCH', { archived: true })).status, 200);
    observations.archived = { lockStatus: (await request(q + '/lock', 'PUT', {})).status, pinStatus: (await request(q + '/pin', 'POST')).status };
    checks.push('disabled unit and archived native write statuses recorded; portal must guard independently'); completed = true;
    return `Issue governance native: ${checks.length} groups; dependency writes not product-approved by this probe`;
  } finally { writeFileSync(path.join(work, 'issue-governance-native.json'), JSON.stringify({ completed, checks, observations, productionEnabled: false, scope: 'NATIVE_ONLY' }, null, 2)); }
}
