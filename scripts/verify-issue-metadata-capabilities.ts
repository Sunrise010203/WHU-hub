import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import { PortalError, type Identity } from '../server/domain';

export async function verifyIssueMetadataCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, unknown> = {};
  const modules = { labels: 'NOT_RUN', assignees: 'NOT_RUN', milestones: 'NOT_RUN' };
  let completed = false;
  const repo = await service.create(owner, { name: 'isolated-metadata-gate', description: 'Disposable metadata contract', visibility: 'private' });
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const send = (suffix: string, method = 'GET', body?: unknown, actor = owner) => adapter.request<any>(root + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const ids = (rows: any[]) => rows.map(r => r.id).sort((a, b) => a - b);
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log(`PASS B metadata native contract: ${name}`); };
  try {
    observations.version = (await adapter.request<any>('/api/v1/version', owner)).data.version;
    await service.setMember(owner, repo, member.user.login, 'write');
    const issue = await service.open(member, repo, 'issues', { title: 'Disposable metadata issue', body: 'fixture' }), p = `/issues/${issue.number}`;
    const initial = (await send(p)).data;
    observations.emptyCollections = { labels: initial.labels === null ? 'null' : Array.isArray(initial.labels) ? 'array' : 'other', assignees: initial.assignees === null ? 'null' : Array.isArray(initial.assignees) ? 'array' : 'other', milestone: initial.milestone === null ? 'null' : typeof initial.milestone };
    await step('bounded complete label list and ordinary single-label updates', async () => {
      const label = await send('/labels', 'POST', { name: 'ordinary', color: '00aabb', exclusive: false, is_archived: false }, member); assert.equal(label.status, 201);
      const added = await send(p + '/labels', 'POST', { labels: [label.data.id] }); assert.equal(added.status, 200); assert.deepEqual(ids(added.data), [label.data.id]);
      assert.deepEqual(ids((await send(p + '/labels')).data), [label.data.id]); assert.equal((await send(p + '/labels/' + label.data.id, 'DELETE')).status, 204);
      modules.labels = 'GO_BOUNDED_SNAPSHOT_CONTRACT';
    });
    await step('assignable snapshot and incremental POST201/DELETE200 preserve another assignee', async () => {
      const eligible = (await send('/assignees')).data; assert.ok(Array.isArray(eligible)); assert.ok(eligible.some((r: any) => r.id === owner.user.id)); assert.ok(eligible.some((r: any) => r.id === member.user.id));
      const first = await send(p + '/assignees', 'POST', { assignees: [owner.user.login] }); assert.equal(first.status, 201);
      const second = await send(p + '/assignees', 'POST', { assignees: [member.user.login] }, member); assert.equal(second.status, 201); assert.deepEqual(ids(second.data.assignees), [owner.user.id, member.user.id].sort((a, b) => a - b));
      const removed = await send(p + '/assignees', 'DELETE', { assignees: [member.user.login] }); assert.equal(removed.status, 200); assert.deepEqual(ids(removed.data.assignees), [owner.user.id]);
      observations.assigneeStatuses = { add: first.status, remove: removed.status, remainingIds: ids(removed.data.assignees) }; modules.assignees = 'GO';
    });
    await step('milestone provenance, pagination, closed assignment and explicit zero clear', async () => {
      const first = await send('/milestones', 'POST', { title: 'metadata-one', description: '', state: 'open' }, member), second = await send('/milestones', 'POST', { title: 'metadata-two', description: '', state: 'open' }); assert.equal(first.status, 201); assert.equal(second.status, 201);
      const pages = []; for (let page = 1; page <= 3; page++) pages.push(ids((await send(`/milestones?state=all&page=${page}&limit=1`)).data));
      assert.equal(pages[0].length, 1); assert.equal(pages[1].length, 1); assert.notEqual(pages[0][0], pages[1][0]); assert.deepEqual(pages[2], []);
      const closed = await send('/milestones/' + first.data.id, 'PATCH', { state: 'closed' }, member); assert.equal(closed.status, 200); assert.equal(closed.data.state, 'closed');
      assert.equal((await send('/milestones/' + first.data.id)).data.id, first.data.id);
      const foreign = await service.create(owner, { name: 'isolated-metadata-other', description: '', visibility: 'private' });
      const f = await adapter.request<any>(`/api/v1/repos/${foreign.owner}/${foreign.name}/milestones`, owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'foreign' }) });
      await assert.rejects(send('/milestones/' + f.data.id));
      const set = await send(p, 'PATCH', { milestone: first.data.id }, member); assert.equal(set.status, 201); assert.equal(set.data.milestone.id, first.data.id);
      const clear = await send(p, 'PATCH', { milestone: 0 }); assert.equal(clear.status, 201); assert.equal(clear.data.milestone, null);
      for (const key of ['title', 'body', 'state']) assert.equal(clear.data[key], initial[key]); assert.deepEqual(ids(clear.data.assignees), [owner.user.id]); assert.deepEqual(clear.data.labels, []);
      observations.milestone = { pages, setStatus: set.status, clearStatus: clear.status, closedAssignment: true, crossRepoLookupRejected: true }; modules.milestones = 'GO';
    });
    await step('read-only author permissions observed; portal independently requires write', async () => {
      await service.setMember(owner, repo, member.user.login, 'read');
      for (const [suffix, method, body] of [[p + '/assignees', 'POST', { assignees: [member.user.login] }], ['/milestones', 'POST', { title: 'denied' }], [p, 'PATCH', { milestone: 0 }]] as const) {
        // The author may edit their own Issue's milestone natively; record rather than grant portal permissions.
        let status: number;
        try { status = (await send(suffix, method, body, member)).status; }
        catch (e) { if (!(e instanceof PortalError)) throw e; status = e.status; }
        observations[`author:${method}:${suffix.replace(/\d+/g, ':id')}`] = status;
        assert.equal(status, method === 'PATCH' ? 201 : 404); // Adapter intentionally hides native403/404.
      }
    });
    completed = true; return `B issue metadata native contracts: ${checks.length} groups; bounded labels/assignees/milestones GO`;
  } finally {
    writeFileSync(path.join(work, 'issue-metadata-capabilities.json'), JSON.stringify({ completed, modules, checks, observations, scope: 'ISSUE_METADATA_NATIVE_CONTRACTS', productEnabled: false }, null, 2));
  }
}
