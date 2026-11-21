import { missing } from './domain';
import { MetadataContext, metadataBad, metadataBodyId, metadataBounded, metadataInput, metadataIssue, metadataLimit, metadataPreserved, metadataUsers } from './issue-metadata';

const assigned = (issue: any) => metadataUsers(issue.assignees === null ? [] : issue.assignees, 50);
export async function assignableUsers(c: MetadataContext) { return c.finish(metadataBounded(metadataUsers(await c.read('/assignees'), 500))); }
export async function issueAssignees(c: MetadataContext, n: number) { return c.finish(metadataBounded(assigned(await c.issue(n)))); }
export async function changeAssignee(c: MetadataContext, n: number, raw: unknown, add: boolean) {
  const id = add ? metadataBodyId(metadataInput(raw, ['userId']).userId) : metadataBodyId(raw), before = assigned(await c.issue(n));
  const candidate = add ? metadataUsers(await c.read('/assignees'), 500).find(r => r.id === id) : before.find(r => r.id === id);
  if (!candidate) { if (add) throw missing(); await c.refresh(true); return { ok: true }; }
  if (add && before.length === 50 && !before.some(r => r.id === id)) throw metadataLimit();
  return c.write(`/issues/${n}/assignees`, add ? 'POST' : 'DELETE', { assignees: [candidate.login] }, add ? 201 : 200, data => {
    const after = assigned(metadataIssue(data, n)); metadataPreserved(before, after, id, add);
    if (add && after.find(r => r.id === id)?.login !== candidate.login) throw metadataBad(); return { ok: true };
  }, add ? 'issue_assignee.added' : 'issue_assignee.removed', `issue:${n}:user:${id}`);
}
