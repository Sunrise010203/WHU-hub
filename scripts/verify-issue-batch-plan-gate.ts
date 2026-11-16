import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueBatchFixture } from './verify-issue-batch-gate';

export async function verifyIssueBatchPlanGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const f = await prepareIssueBatchFixture(adapter, service, owner, member), refs = await f.send('/git/refs'), unselected = await f.send('/issues/' + f.issues[2].number), pull = await f.send('/pulls/' + f.pull.number);
    const plan = [
      { number: f.issues[1].number, title: 'Different second 测试', body: '' },
      { number: f.issues[0].number, title: 'Different first 测试', body: '## Explicit replacement\r\nUnicode 正文\r\n---\r\n' },
    ];
    observations.content = [];
    for (const edit of plan) {
      const original = f.issues.find(i => i.number === edit.number), r = await f.call('/issues/' + edit.number, 'PATCH', { title: edit.title, body: edit.body }, member); assert.equal(r.status, 201);
      const actual = await f.send('/issues/' + edit.number); assert.equal(actual.title, edit.title); assert.equal(actual.body, edit.body); assert.equal(r.data.title, edit.title); assert.equal(r.data.body, edit.body);
      for (const key of ['id', 'number', 'state', 'ref', 'is_locked', 'labels', 'assignees', 'milestone', 'assets', 'projects']) assert.deepEqual(actual[key], original[key], key);
      observations.content.push({ number: edit.number, status: r.status, title: actual.title, body: actual.body });
    }
    checks.push('actual ordinary writer PATCH preserves distinct explicit titles and exact Unicode CRLF or empty bodies while retaining unrelated Issue fields');
    const number = plan[0].number, commands = [
      { method: 'PATCH', suffix: '', body: { state: 'closed' }, status: 201 },
      { method: 'POST', suffix: '/labels', body: { labels: [f.label.id] }, status: 200 },
      { method: 'POST', suffix: '/assignees', body: { assignees: [member.user.login] }, status: 201 },
      { method: 'PATCH', suffix: '', body: { milestone: f.milestone.id }, status: 201 },
    ];
    observations.sequence = [];
    for (const command of commands) { const r = await f.call('/issues/' + number + command.suffix, command.method, command.body, member); assert.equal(r.status, command.status); observations.sequence.push({ ...command, actualStatus: r.status }); }
    const row = await f.send('/issues/' + number); assert.equal(row.title, plan[0].title); assert.equal(row.body, ''); assert.equal(row.state, 'closed'); assert.equal(row.milestone.id, f.milestone.id); assert.deepEqual(new Set(row.labels.map((l: any) => l.id)), new Set([f.keep.id, f.label.id])); assert.deepEqual(new Set(row.assignees.map((u: any) => u.id)), new Set([owner.user.id, member.user.id]));
    checks.push('different minimal native mutations compose on one Issue without replacing preserved labels assignees or explicit content');
    const actualPull = await f.send('/pulls/' + f.pull.number), stablePull = (v: any) => { const copy = structuredClone(v); for (const side of ['base', 'head']) delete copy[side].repo.open_issues_count; return copy; };
    // Closing the selected Issue legitimately changes repository counters embedded
    // in both PR refs, not PR content or branch identity. Check that side effect explicitly.
    for (const side of ['base', 'head']) { assert.equal(pull[side].repo.open_issues_count, 3); assert.equal(actualPull[side].repo.open_issues_count, 2); }
    assert.deepEqual(await f.send('/issues/' + unselected.number), unselected); assert.deepEqual(stablePull(actualPull), stablePull(pull)); assert.deepEqual(await f.send('/git/refs'), refs);
    checks.push('unselected ordinary Issue PR and refs remain unchanged after the selected ordered mutations');
    // Every f.call deliberately sends the wrong If-Match. A later write still succeeds.
    const repeated = await f.call('/issues/' + number, 'PATCH', { title: 'Explicit later replacement' }, member); assert.equal(repeated.status, 201); assert.equal((await f.send('/issues/' + number)).title, 'Explicit later replacement'); observations.wrongIfMatch = repeated.status;
    await service.setMember(owner, f.repo, member.user.login, null); const denied = await f.call('/issues/' + plan[1].number, 'PATCH', { body: 'MUST-NOT-APPLY' }, member); assert.equal(denied.status, 404); assert.equal((await f.send('/issues/' + plan[1].number)).body, plan[1].body); observations.actualRevocation = denied.status;
    checks.push('wrong If-Match is not native CAS and actual membership revocation denies the later step without undoing the applied prefix');
    completed = true; return `Issue batch plan native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'issue-batch-plan-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY', productAcceptance: false, exactOAuthScopesProven: false }, null, 2)); }
}
