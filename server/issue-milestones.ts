import type { IssueMilestone } from '../shared/contracts';
import { createHash } from 'node:crypto';
import { PortalError, type Identity } from './domain';
import { requireManagementGrant } from './management-auth';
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
  const input = metadataInput(raw, ['state']); if (!['open', 'closed'].includes(input.state as string)) throw metadataInvalid();
  const actor = (i: Identity) => { requireManagementGrant(i, 'write:user'); return createHash('sha256').update(JSON.stringify([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()])).digest('hex'); }, bound = actor(c.identity);
  const access = async () => {
    const current = await c.refresh(true);
    if (actor(c.identity) !== bound || actor(current.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。');
    if (current.repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元。'); if (current.repo.issuesEnabled !== true) throw metadataBad();
  };
  const decode = (bytes: unknown) => {
    if (!Buffer.isBuffer(bytes)) throw metadataBad(); let data: any;
    try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw metadataBad(); }
    const value = parse(data); if (value.id !== id) throw metadataBad();
    const dueOn = data.due_on;
    if (dueOn !== null && (typeof dueOn !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(dueOn) || !Number.isFinite(Date.parse(dueOn)))) throw metadataBad();
    return { value, dueOn: dueOn as string | null };
  };
  const observe = async () => {
    await access(); const r = await c.adapter.request<Buffer>(c.root + `/milestones/${id}`, c.identity, {}, 'bytes'); if (r.status !== 200) throw metadataBad(); const snapshot = decode(r.data);
    if (r.headers.get('x-gitea-milestone-state-only') !== 'preserve-v1') throw new PortalError(422, 'MILESTONE_STATE_UNSUPPORTED', '代码服务未证明只更新里程碑状态且保留原期限；未执行写入。');
    await access(); return snapshot;
  };
  const before = await observe(), latest = await observe(); if (JSON.stringify(before) !== JSON.stringify(latest)) throw new PortalError(409, 'METADATA_CONTEXT_CHANGED', '里程碑已变化，请刷新后重试。'); await access();
  // Exact state-only native JSON selects a column-specific update, not deadline resubmission.
  try {
    const r = await c.adapter.request<Buffer>(c.root + `/milestones/${id}`, c.identity, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: input.state }) }, 'bytes');
    if (r.status !== 200 || r.headers.get('x-gitea-milestone-state-only') !== 'preserve-v1') throw metadataBad(); const returned = decode(r.data), stored = await observe();
    if (returned.value.state !== input.state || returned.value.title !== before.value.title || returned.value.description !== before.value.description || returned.dueOn !== before.dueOn || JSON.stringify(returned) !== JSON.stringify(stored)) throw metadataBad();
    await access(); c.recordWrite('issue_milestone.state', `milestone:${id}`); return stored.value;
  } catch { throw new PortalError(503, 'MILESTONE_STATE_UNCERTAIN', '里程碑状态可能已经改变；请只读核对原编号和期限，不要自动重试或恢复期限。'); }
}
export async function issueMilestone(c: MetadataContext, n: number) { const issue = await c.issue(n); return c.finish({ milestone: issue.milestone === null ? null : parse(issue.milestone) }); }
export async function setMilestone(c: MetadataContext, n: number, raw: unknown) {
  const input = metadataInput(raw, ['milestoneId']), id = input.milestoneId === null ? null : metadataBodyId(input.milestoneId); await c.issue(n); if (id !== null) await source(c, id);
  return c.write(`/issues/${n}`, 'PATCH', { milestone: id ?? 0 }, 201, data => {
    const issue = metadataIssue(data, n), value = issue.milestone === null ? null : parse(issue.milestone); if ((value?.id ?? null) !== id) throw metadataBad(); return { ok: true };
  }, 'issue_milestone.assigned', `issue:${n}:milestone:${id ?? 0}`);
}
