import type { IssueMilestone } from '../shared/contracts';
import { MetadataContext, metadataBad, metadataBodyId, metadataInput, metadataInvalid, metadataIssue, metadataNumber, metadataPage, metadataRows, metadataString, metadataText } from './issue-metadata';

function parse(v: any): IssueMilestone {
  if (!v || typeof v !== 'object' || !['open', 'closed'].includes(v.state)) throw metadataBad();
  return { id: metadataNumber(v.id), title: metadataString(v.title, 2048), description: metadataString(v.description), state: v.state, openIssues: metadataNumber(v.open_issues, true), closedIssues: metadataNumber(v.closed_issues, true) };
}
async function source(c: MetadataContext, id: number) { const value = parse(await c.read(`/milestones/${id}`)); if (value.id !== id) throw metadataBad(); return value; }
export { parse as parseMilestone };
export async function listMilestones(c: MetadataContext, raw: unknown) {
  const page = metadataPage(raw, ['state']), q = metadataInput(raw, ['state', 'page']), state = q.state ?? 'open'; if (!['open', 'closed', 'all'].includes(state as string)) throw metadataInvalid();
  const items = metadataRows(await c.read(`/milestones?state=${state}&page=${page}&limit=20`), 20, parse); return c.finish({ items, page, hasMore: items.length === 20 });
}
export async function createMilestone(c: MetadataContext, raw: unknown) {
  const input = metadataInput(raw, ['title', 'description']), title = metadataText(input.title, 100), description = metadataText(input.description === undefined ? '' : input.description, 2000, true);
  return c.write('/milestones', 'POST', { title, description, state: 'open' }, 201, data => { const value = parse(data); if (value.title !== title || value.description !== description || value.state !== 'open') throw metadataBad(); return value; }, 'issue_milestone.created', value => `milestone:${value.id}`);
}
export async function milestoneState(c: MetadataContext, id: number, raw: unknown) {
  const input = metadataInput(raw, ['state']); if (!['open', 'closed'].includes(input.state as string)) throw metadataInvalid(); const before = await source(c, id);
  return c.write(`/milestones/${id}`, 'PATCH', { state: input.state }, 200, data => { const value = parse(data); if (value.id !== id || value.state !== input.state || value.title !== before.title || value.description !== before.description) throw metadataBad(); return value; }, 'issue_milestone.state', `milestone:${id}`);
}
export async function issueMilestone(c: MetadataContext, n: number) { const issue = await c.issue(n); return c.finish({ milestone: issue.milestone === null ? null : parse(issue.milestone) }); }
export async function setMilestone(c: MetadataContext, n: number, raw: unknown) {
  const input = metadataInput(raw, ['milestoneId']), id = input.milestoneId === null ? null : metadataBodyId(input.milestoneId); await c.issue(n); if (id !== null) await source(c, id);
  return c.write(`/issues/${n}`, 'PATCH', { milestone: id ?? 0 }, 201, data => {
    const issue = metadataIssue(data, n), value = issue.milestone === null ? null : parse(issue.milestone); if ((value?.id ?? null) !== id) throw metadataBad(); return { ok: true };
  }, 'issue_milestone.assigned', `issue:${n}:milestone:${id ?? 0}`);
}
