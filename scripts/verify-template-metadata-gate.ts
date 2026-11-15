import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareMarkdownIssueFixture } from './verify-markdown-issue-apply-gate';

export async function prepareTemplateMetadataFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const f = await prepareMarkdownIssueFixture(adapter, service, owner, member), formFileName = '.gitea/ISSUE_TEMPLATE/report.yaml';
  const formSource = JSON.stringify({ name: 'Metadata form', description: 'Synthetic form', labels: ['bug', 'triage'], assignees: [owner.user.login], ref: 'main', body: [{ type: 'input', id: 'summary', attributes: { label: 'Summary' }, validations: { required: true } }] });
  await f.send('/contents/' + formFileName, 'POST', { branch: 'main', message: 'Synthetic metadata form', content: Buffer.from(formSource).toString('base64') });
  return { ...f, formFileName, formSource };
}

export async function verifyTemplateMetadataGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const f = await prepareTemplateMetadataFixture(adapter, service, owner, member);
    const call = async (suffix: string, method = 'GET', body?: unknown, actor = member) => {
      const r = await fetch(adapter.config.giteaUrl + f.root + suffix, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken, 'If-Match': '"wrong"', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null, total: r.headers.get('x-total-count') };
    };
    observations.labels = await call('/labels?page=1&limit=20'); observations.assignees = await call('/assignees?page=1&limit=1'); observations.assigneesPage2 = await call('/assignees?page=2&limit=1'); observations.branch = await call('/branches/main');
    assert.equal(observations.labels.status, 200); assert.equal(observations.assignees.status, 200); assert.equal(observations.branch.status, 200);
    observations.template = f.template;
    const labels = observations.labels.data.map((r: any) => r.id), payload = { title: 'Synthetic metadata Issue', body: 'Explicit 测试\r\n', labels, assignees: [owner.user.login], ref: 'refs/heads/main' }, refs = await f.send('/git/refs');
    observations.readMember = await call('/issues', 'POST', payload); assert.equal(observations.readMember.status, 201);
    checks.push('native read-member metadata creation behavior and paged label/assignee plus fixed branch shapes recorded without inferring write authority');
    await service.setMember(owner, f.repo, member.user.login, 'write'); assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, true);
    observations.writerAssignees = await call('/assignees'); observations.writerAssigneesQuery = await call('/assignees?page=2&limit=1');
    assert.equal(observations.writerAssignees.data.length, 2); assert.deepEqual(observations.writerAssigneesQuery.data, observations.writerAssignees.data);
    observations.writer = await call('/issues', 'POST', payload); assert.equal(observations.writer.status, 201); const created = observations.writer.data;
    assert.deepEqual(created.labels.map((r: any) => r.id).sort(), labels.sort()); assert.deepEqual(created.assignees.map((u: any) => u.login), [owner.user.login]); assert.equal(created.ref, payload.ref); assert.equal(created.title, payload.title); assert.equal(created.body, payload.body); assert.equal(created.user.id, member.user.id);
    observations.readback = await call('/issues/' + created.number); assert.equal(observations.readback.status, 200); assert.deepEqual(observations.readback.data.labels, created.labels); assert.deepEqual(observations.readback.data.assignees, created.assignees); assert.equal(observations.readback.data.ref, payload.ref);
    checks.push('ordinary writer creates labels assignees and full branch ref in one native POST and fixed-ID readback preserves all metadata');
    observations.repeated = await call('/issues', 'POST', payload); assert.equal(observations.repeated.status, 201); assert.notEqual(observations.repeated.data.id, created.id);
    checks.push('same metadata payload and wrong If-Match still duplicate Issue creation; no native durable idempotency or CAS');
    await f.send('', 'PATCH', { archived: true }); observations.archived = await call('/issues', 'POST', payload); await f.send('', 'PATCH', { archived: false });
    await f.send('', 'PATCH', { has_issues: false }); observations.disabled = await call('/issues', 'POST', payload); await f.send('', 'PATCH', { has_issues: true });
    await service.setMember(owner, f.repo, member.user.login, null); observations.revoked = await call('/issues', 'POST', payload); assert.equal(observations.revoked.status, 404);
    assert.deepEqual(await f.send('/issues/' + f.preserved.number), f.preserved); assert.deepEqual(await f.send('/git/refs'), refs);
    checks.push('archive disabled-unit statuses and actual membership revocation recorded; original Issue and refs preserved');
    completed = true; return `Issue template metadata native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'template-metadata-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
