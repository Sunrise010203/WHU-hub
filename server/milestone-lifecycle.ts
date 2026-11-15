import { createHash } from 'node:crypto';
import type { MilestoneManagementSnapshot } from '../shared/contracts';
import { PortalError } from './domain';
import { parseMilestone } from './issue-milestones';
import { requireManagementGrant } from './management-auth';
import type { GiteaAdapter } from './gitea';
import type { Identity } from './domain';
import type { MetadataAccess, MetadataAudit } from './issue-metadata';
import { MetadataContext, metadataBad, metadataInput, metadataInvalid } from './issue-metadata';

type MilestoneContext = Pick<MetadataContext, 'adapter' | 'id' | 'identity' | 'root' | 'refresh' | 'read' | 'recordWrite'>;
function decode(raw: unknown): any {
  if (!Buffer.isBuffer(raw)) throw metadataBad();
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw metadataBad(); }
}
// Only the lifecycle entry points opt in; old metadata contracts stay unchanged.
export async function openMilestoneContext(adapter: GiteaAdapter, id: number, access: MetadataAccess, audit: MetadataAudit): Promise<MilestoneContext> {
  const first = await access(id), identity = first.identity;
  const actor = (i: Identity) => { requireManagementGrant(i, 'write:user'); return JSON.stringify([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }, bound = actor(identity);
  const c = await MetadataContext.open(adapter, id, async rid => {
    const current = await access(rid);
    if (actor(identity) !== bound || actor(current.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。');
    if (current.repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元，不能管理里程碑。');
    if (current.repo.issuesEnabled !== true) throw metadataBad();
    return current;
  }, audit, true);
  return { adapter, id, identity, root: c.root, refresh: write => c.refresh(write), recordWrite: (event, detail) => c.recordWrite(event, detail),
    async read(suffix) { const r = await adapter.request<Buffer>(c.root + suffix, identity, {}, 'bytes'); if (r.status !== 200) throw metadataBad(); return decode(r.data); } };
}

const changed = () => new PortalError(409, 'MILESTONE_CONTEXT_CHANGED', '里程碑已变化，请重新读取核对。');
const uncertain = () => new PortalError(503, 'MILESTONE_WRITE_UNCERTAIN', '里程碑可能已修改或删除，绑定可能已解除；请只读核对原编号，不要自动重试、重建或恢复绑定。');
function date(value: unknown, invalid = metadataInvalid): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1970-01-01' || !Number.isFinite(Date.parse(value + 'T00:00:00Z')) || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value) throw invalid(); return value;
}
function text(value: unknown, max: number, multiline: boolean) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > max || Buffer.from(value).toString('utf8') !== value || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(value)) throw metadataInvalid(); return value;
}
export async function milestoneSnapshot(c: MilestoneContext, id: number): Promise<MilestoneManagementSnapshot> {
  await c.refresh(true); const raw = await c.read(`/milestones/${id}`), base = parseMilestone(raw); if (base.id !== id) throw metadataBad();
  let dueDate: string | null = null;
  if (raw.due_on !== null) {
    if (typeof raw.due_on !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(raw.due_on) || !Number.isFinite(Date.parse(raw.due_on))) throw metadataBad();
    dueDate = date(raw.due_on.slice(0, 10), metadataBad);
  }
  for (const value of [base.title, base.description]) if (Buffer.from(value).toString('utf8') !== value || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)) throw metadataBad();
  if (/[\x00-\x1f\x7f-\x9f]/.test(base.title)) throw metadataBad();
  const milestone = { ...base, dueDate, dueOn: raw.due_on as string | null }; await c.refresh(true);
  return { milestone, revision: createHash('sha256').update(JSON.stringify([c.id, milestone])).digest('hex'), nonAtomic: true, deletionDetachesAll: true };
}
export async function mutateMilestone(c: MilestoneContext, id: number, raw: unknown, remove: boolean) {
  const input = metadataInput(raw, ['expectedRevision', 'confirm', 'nonAtomic', ...(remove ? ['confirmDetach'] : ['title', 'description', 'dueDate'])]);
  if (typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision) || input.confirm !== true || input.nonAtomic !== true || remove && input.confirmDetach !== true) throw metadataInvalid();
  let edit: { title: string; description: string; dueDate: string | null } | undefined;
  if (!remove) { const title = text(input.title, 100, false).trim(); if (!title) throw metadataInvalid(); edit = { title, description: text(input.description, 2000, true), dueDate: input.dueDate === null ? null : date(input.dueDate) }; }
  const before = await milestoneSnapshot(c, id); if (before.revision !== input.expectedRevision) throw changed();
  const latest = await milestoneSnapshot(c, id); await c.refresh(true); if (latest.revision !== input.expectedRevision) throw changed();
  // No CAS. Deletion also detaches any bindings added after this observation.
  try {
    const r = await c.adapter.request<Buffer>(c.root + `/milestones/${id}`, c.identity, { method: remove ? 'DELETE' : 'PATCH', ...(edit ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: edit.title, description: edit.description, due_on: edit.dueDate === null ? null : edit.dueDate + 'T00:00:00Z' }) } : {}) }, 'bytes');
    if (r.status !== (remove ? 204 : 200)) throw metadataBad();
    if (remove) {
      if (!Buffer.isBuffer(r.data) || r.data.length !== 0) throw metadataBad();
      const { repo } = await c.refresh(true); if ((await c.adapter.readMilestoneAfterDelete(c.identity, repo, id)).status !== 404) throw metadataBad(); await c.refresh(true);
      c.recordWrite('issue_milestone.deleted', `milestone:${id}:all-bindings-detached:non-atomic`); return { id, deleted: true, nonAtomic: true };
    }
    const data = decode(r.data), stored = await milestoneSnapshot(c, id), returned = parseMilestone(data), expected = { ...before.milestone, ...edit };
    const { dueOn: _dueOn, ...observed } = stored.milestone, { dueOn: _oldDueOn, ...wanted } = expected;
    const { dueDate: _date, ...wantedBase } = wanted;
    if (JSON.stringify(observed) !== JSON.stringify(wanted) || JSON.stringify(returned) !== JSON.stringify(wantedBase) || data.due_on !== stored.milestone.dueOn) throw metadataBad();
    await c.refresh(true); c.recordWrite('issue_milestone.edited', `milestone:${id}:non-atomic`); return stored;
  } catch { throw uncertain(); }
}
