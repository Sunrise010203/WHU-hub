import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function prepareIssueBatchFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const repo = await service.create(owner, { name: 'issue-batch-native', description: '', visibility: 'private' });
  await service.setMember(owner, repo, member.user.login, 'write');
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const call = async (suffix: string, method = 'GET', body?: unknown, actor = owner) => {
    const r = await fetch(adapter.config.giteaUrl + root + suffix, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken, 'If-Match': '"deliberately-wrong"', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const bytes = await r.text(); return { status: r.status, data: bytes ? JSON.parse(bytes) : null };
  };
  const send = async (suffix: string, method = 'GET', body?: unknown, status = 200) => { const r = await call(suffix, method, body); assert.equal(r.status, status); return r.data; };
  const keep = await send('/labels', 'POST', { name: 'preserved', color: '123456' }, 201), label = await send('/labels', 'POST', { name: 'batch', color: 'ff0000' }, 201);
  const milestone = await send('/milestones', 'POST', { title: 'Closed target', description: 'Fixture only', state: 'closed' }, 201);
  const issues = [];
  for (let i = 0; i < 3; i++) issues.push(await send('/issues', 'POST', { title: `Selected fixture ${i + 1}`, body: `PRESERVED-BODY-${i}\r\n`, labels: [keep.id], assignees: [owner.user.login] }, 201));
  await send('/branches', 'POST', { old_branch_name: 'main', new_branch_name: 'pr-topic' }, 201);
  await send('/contents/BATCH.txt', 'POST', { branch: 'pr-topic', message: 'Fixture only PR change', content: Buffer.from('Fixture PR only\n').toString('base64') }, 201);
  const pull = await send('/pulls', 'POST', { base: 'main', head: 'pr-topic', title: 'Excluded PR alias' }, 201);
  return { repo, root, call, send, keep, label, milestone, issues, pull };
}
export async function verifyIssueBatchGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const f = await prepareIssueBatchFixture(adapter, service, owner, member), refs = await f.send('/git/refs'), before = f.issues[2];
    const requests = [
      { kind: 'state-close', method: 'PATCH', suffix: '', body: { state: 'closed' }, status: 201 },
      { kind: 'state-open', method: 'PATCH', suffix: '', body: { state: 'open' }, status: 201 },
      { kind: 'label-add', method: 'POST', suffix: '/labels', body: { labels: [f.label.id] }, status: 200 },
      { kind: 'label-remove', method: 'DELETE', suffix: '/labels/' + f.label.id, status: 204 },
      { kind: 'assignee-add', method: 'POST', suffix: '/assignees', body: { assignees: [member.user.login] }, status: 201 },
      { kind: 'assignee-remove', method: 'DELETE', suffix: '/assignees', body: { assignees: [member.user.login] }, status: 200 },
      { kind: 'milestone-set-closed', method: 'PATCH', suffix: '', body: { milestone: f.milestone.id }, status: 201 },
      { kind: 'milestone-clear', method: 'PATCH', suffix: '', body: { milestone: 0 }, status: 201 },
    ];
    observations.mutations = [];
    observations.pullAlias = await f.send('/issues/' + f.pull.number); assert.ok(observations.pullAlias.pull_request);
    for (const command of requests) {
      for (const original of f.issues.slice(0, 2)) {
        const r = await f.call('/issues/' + original.number + command.suffix, command.method, command.body, member); assert.equal(r.status, command.status, command.kind);
        const row = await f.send('/issues/' + original.number); assert.equal(row.id, original.id); assert.equal(row.title, original.title); assert.equal(row.body, original.body); assert.equal(row.is_locked, false); assert.equal(row.ref, original.ref);
        assert.ok(row.labels.some((l: any) => l.id === f.keep.id)); assert.ok(row.assignees.some((u: any) => u.id === owner.user.id));
        if (command.kind.startsWith('state-')) assert.equal(row.state, command.body!.state);
        if (command.kind.startsWith('label-')) assert.equal(row.labels.some((l: any) => l.id === f.label.id), command.kind === 'label-add');
        if (command.kind.startsWith('assignee-')) assert.equal(row.assignees.some((u: any) => u.id === member.user.id), command.kind === 'assignee-add');
        if (command.kind.startsWith('milestone-')) assert.equal(row.milestone?.id ?? null, command.kind === 'milestone-clear' ? null : f.milestone.id);
        observations.mutations.push({ kind: command.kind, status: r.status, issue: row });
      }
    }
    checks.push('all eight explicit state label assignee and closed-milestone set-clear operations have verified native statuses and preserve unrelated content and bindings');
    assert.deepEqual(await f.send('/issues/' + before.number), before); assert.deepEqual(await f.send('/git/refs'), refs);
    observations.assignable = await f.send('/assignees'); observations.assignableQuery = await f.send('/assignees?page=2&limit=1'); assert.deepEqual(observations.assignableQuery, observations.assignable);
    checks.push('unselected ordinary Issue and refs are preserved; current assignable catalog is unpaginated despite page-limit query');
    await f.send('', 'PATCH', { archived: true }); observations.archived = await f.call('/issues/' + f.issues[0].number, 'PATCH', { state: 'closed' }, member); await f.send('', 'PATCH', { archived: false });
    await f.send('', 'PATCH', { has_issues: false }); observations.disabled = await f.call('/issues/' + f.issues[0].number, 'PATCH', { state: 'closed' }, member); await f.send('', 'PATCH', { has_issues: true });
    await service.setMember(owner, f.repo, member.user.login, null); observations.revoked = await f.call('/issues/' + f.issues[1].number, 'PATCH', { state: 'closed' }, member); assert.equal(observations.revoked.status, 404);
    checks.push('wrong If-Match does not prevent native writes; archive-unit behavior recorded and actual membership revocation denies later writes, no transaction or CAS claim');
    completed = true; return `Issue batch native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'issue-batch-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
