import { createHash } from 'node:crypto';
import type { IssueLabel, RepositoryLabelSnapshot } from '../shared/contracts';
import type { IssueLabelChangePreview, IssueLabelChangeResult, RepositoryLabelCatalogSnapshot } from '../shared/issue-advanced-labels';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { parseLabel } from './issue-labels';
import { MetadataContext, metadataBad, metadataBodyId, metadataInput, metadataInvalid, metadataIssue, metadataLimit, metadataNumber, metadataRows, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { repositoryLabelCatalog } from './repository-label-catalog';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const changed = () => new PortalError(409, 'ADVANCED_LABEL_CONTEXT_CHANGED', '标签或绑定已变化，请重新预览并确认。');
const uncertain = () => new PortalError(503, 'ADVANCED_LABEL_WRITE_UNCERTAIN', '标签或绑定可能已经改变；请只读核对原仓库和编号，不要自动重试、重建或恢复绑定。');
function decode(raw: unknown): any {
  if (!Buffer.isBuffer(raw)) throw metadataBad();
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw metadataBad(); }
}
function rows(raw: unknown) {
  return metadataRows(raw, 200, value => {
    const label = parseLabel(value);
    if (Buffer.from(label.name).toString('utf8') !== label.name || /[\x00-\x1f\x7f-\x9f]/.test(label.name) || Buffer.from(label.description).toString('utf8') !== label.description || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(label.description)) throw metadataBad();
    return label;
  }).sort((a, b) => a.id - b.id);
}
function text(raw: unknown, max: number, multiline = false) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > max || Buffer.from(raw).toString('utf8') !== raw || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(raw) || !multiline && !raw.trim()) throw metadataInvalid(); return multiline ? raw : raw.trim();
}
function confirmation(input: Record<string, unknown>, revision = false) {
  if (input.confirm !== true || input.nonAtomic !== true || revision && (typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision))) throw metadataInvalid();
}
function edit(input: Record<string, unknown>) {
  if (typeof input.exclusive !== 'boolean' || typeof input.archived !== 'boolean' || typeof input.color !== 'string' || !/^[a-f0-9]{6}$/i.test(input.color)) throw metadataInvalid();
  return { name: text(input.name, 50), color: input.color.toLowerCase(), description: text(input.description, 200, true), exclusive: input.exclusive, is_archived: input.archived };
}
// Native scope is the prefix before the last slash, only for exclusive labels.
export function exclusiveLabelScope(label: IssueLabel) {
  const cut = label.name.lastIndexOf('/'); return label.exclusive && cut > 0 && cut < label.name.length - 1 ? label.name.slice(0, cut) : '';
}
export async function openAdvancedLabelContext(adapter: GiteaAdapter, id: number, access: MetadataAccess, audit: MetadataAudit, write = true) {
  const first = await access(id), identity = first.identity;
  const actor = (i: Identity) => { requireManagementGrant(i, 'write:user'); return hash([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }, bound = actor(identity);
  const c = await MetadataContext.open(adapter, id, async rid => {
    const current = await access(rid);
    if (actor(identity) !== bound || actor(current.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。');
    if (current.repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元，不能管理Issue标签。');
    if (current.repo.issuesEnabled !== true) throw metadataBad(); return current;
  }, audit, write);
  const repoBinding = hash([first.repo.id, first.repo.ownerId, first.repo.owner, first.repo.name, first.repo.visibility, first.repo.archived, first.repo.issuesEnabled]);
  return { c, bound, repoBinding, identity, async read(suffix: string) {
    const r = await adapter.request<Buffer>(c.root + suffix, identity, {}, 'bytes'); if (r.status !== 200) throw metadataBad(); return decode(r.data);
  } };
}
type Context = Awaited<ReturnType<typeof openAdvancedLabelContext>>;
export async function advancedLabelCatalog(context: Context): Promise<RepositoryLabelCatalogSnapshot> {
  const first = await repositoryLabelCatalog(context.c, 200, false), latest = await repositoryLabelCatalog(context.c, 200, false);
  await context.c.refresh(); if (hash(first) !== hash(latest)) throw changed();
  const { repo } = await context.c.refresh();
  return { repositoryId: context.c.id, ownerId: repo.ownerId!, ownerType: latest.ownerType as RepositoryLabelCatalogSnapshot['ownerType'], items: latest.labels.map((label, n) => ({ label, source: latest.sources[n].repositoryId ? { kind: 'repository' as const, id: latest.sources[n].repositoryId } : { kind: 'organization' as const, id: latest.sources[n].organizationId } })), complete: true, revision: hash(['repository-label-catalog-v1', context.c.id, context.repoBinding, context.bound, latest]), nonAtomic: true };
}
async function definition(context: Context, id: number) {
  const label = rows([await context.read(`/labels/${id}`)])[0]; if (label.id !== id) throw metadataBad(); return label;
}
function snapshot(context: Context, label: IssueLabel): RepositoryLabelSnapshot {
  return { label, revision: hash([context.c.id, context.repoBinding, context.bound, label]), nonAtomic: true, deletionDetachesAll: true };
}
export async function advancedLabelSnapshot(context: Context, id: number) {
  const label = await definition(context, id); await context.c.refresh(true); return snapshot(context, label);
}
const fields = ['name', 'color', 'description', 'exclusive', 'archived'];
export async function createAdvancedLabel(context: Context, raw: unknown) {
  const input = metadataInput(raw, [...fields, 'confirm', 'nonAtomic']); confirmation(input); const body = edit(input), { c } = context;
  await c.refresh(true);
  try {
    const r = await c.adapter.request<Buffer>(c.root + '/labels', context.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 'bytes');
    if (r.status !== 201) throw metadataBad(); const returned = rows([decode(r.data)])[0], stored = await definition(context, returned.id);
    const expected = { id: returned.id, name: body.name, color: body.color, description: body.description, exclusive: body.exclusive, archived: body.is_archived };
    if (hash(returned) !== hash(expected) || hash(stored) !== hash(expected)) throw metadataBad();
    await c.refresh(true); c.recordWrite('issue_label.advanced_created', `label:${stored.id}`); return snapshot(context, stored);
  } catch { throw uncertain(); }
}
export async function mutateAdvancedLabel(context: Context, id: number, raw: unknown, remove: boolean) {
  const input = metadataInput(raw, ['expectedRevision', 'confirm', 'nonAtomic', ...(remove ? ['confirmDetach'] : fields)]); confirmation(input, true);
  if (remove && input.confirmDetach !== true) throw metadataInvalid(); const body = remove ? undefined : edit(input), { c } = context;
  const before = await advancedLabelSnapshot(context, id); if (before.revision !== input.expectedRevision) throw changed();
  const latest = await advancedLabelSnapshot(context, id); await c.refresh(true); if (latest.revision !== input.expectedRevision) throw changed();
  try {
    const r = await c.adapter.request<Buffer>(c.root + `/labels/${id}`, context.identity, { method: remove ? 'DELETE' : 'PATCH', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }, 'bytes');
    if (r.status !== (remove ? 204 : 200)) throw metadataBad();
    if (remove) {
      if (!Buffer.isBuffer(r.data) || r.data.length !== 0) throw metadataBad();
      const { repo } = await c.refresh(true), absent = await c.adapter.readLabelAfterDelete(context.identity, repo, id); if (absent.status !== 404) throw metadataBad();
      await c.refresh(true); c.recordWrite('issue_label.advanced_deleted', `label:${id}:all-bindings-detached`); return { id, deleted: true, nonAtomic: true };
    }
    const returned = rows([decode(r.data)])[0], stored = await definition(context, id), expected = { id, name: body!.name, color: body!.color, description: body!.description, exclusive: body!.exclusive, archived: body!.is_archived };
    if (hash(returned) !== hash(expected) || hash(stored) !== hash(expected)) throw metadataBad();
    await c.refresh(true); c.recordWrite('issue_label.advanced_updated', `label:${id}`); return snapshot(context, stored);
  } catch { throw uncertain(); }
}
async function binding(context: Context, number: number, labelId: number, operation: 'add' | 'remove') {
  const { c } = context; await c.refresh(true);
  const issue = metadataIssue(await context.read(`/issues/${number}`), number), issueId = metadataNumber(issue.id);
  let label: IssueLabel, source: unknown = null;
  try { label = await definition(context, labelId); }
  catch (error) {
    if (!(error instanceof PortalError) || error.status !== 404) throw error;
    const catalog = await repositoryLabelCatalog(c, 200), found = catalog.labels.find(l => l.id === labelId);
    if (!found) throw error; label = rows([{ ...found, is_archived: found.archived }])[0]; source = catalog.sources.find(s => s.id === labelId);
  }
  const labels = rows(await context.read(`/issues/${number}/labels`));
  if (operation === 'add' && label.archived) throw new PortalError(422, 'ISSUE_LABEL_ARCHIVED', '归档标签不能新增绑定，请先明确解除归档。');
  const present = labels.some(l => l.id === labelId), exclusiveScope = exclusiveLabelScope(label);
  // Native repeated add returns before exclusive-scope cleanup; never invent that side effect.
  const removedLabelIds = operation === 'remove' ? labels.filter(l => l.id === labelId).map(l => l.id) : present || !exclusiveScope ? [] : labels.filter(l => exclusiveLabelScope(l) === exclusiveScope).map(l => l.id);
  const result = labels.filter(l => !removedLabelIds.includes(l.id)); if (operation === 'add' && !present) result.push(label); result.sort((a, b) => a.id - b.id);
  if (result.length > 200) throw metadataLimit(); await c.refresh(true);
  const preview: IssueLabelChangePreview = { label, labels, operation, removedLabelIds, resultingLabelIds: result.map(l => l.id), revision: hash([c.id, context.repoBinding, context.bound, number, issueId, label, labels, operation, source]), nonAtomic: true };
  return { preview, result, issueId };
}
function change(raw: unknown, apply: boolean) {
  const input = metadataInput(raw, ['labelId', 'operation', ...(apply ? ['expectedRevision', 'confirm', 'nonAtomic'] : [])]);
  const labelId = metadataBodyId(input.labelId); if (input.operation !== 'add' && input.operation !== 'remove') throw metadataInvalid(); if (apply) confirmation(input, true);
  return { labelId, operation: input.operation as 'add' | 'remove', input };
}
export async function previewAdvancedLabelChange(context: Context, number: number, raw: unknown) {
  const { labelId, operation } = change(raw, false); return (await binding(context, number, labelId, operation)).preview;
}
export async function applyAdvancedLabelChange(context: Context, number: number, raw: unknown): Promise<IssueLabelChangeResult> {
  const { labelId, operation, input } = change(raw, true), { c } = context;
  const first = await binding(context, number, labelId, operation); if (first.preview.revision !== input.expectedRevision) throw changed();
  const latest = await binding(context, number, labelId, operation); await c.refresh(true); if (latest.preview.revision !== input.expectedRevision) throw changed();
  if (hash(latest.result) === hash(latest.preview.labels)) return { labels: latest.result, nonAtomic: true };
  try {
    const add = operation === 'add', r = await c.adapter.request<Buffer>(c.root + `/issues/${number}/labels` + (add ? '' : '/' + labelId), context.identity, { method: add ? 'POST' : 'DELETE', ...(add ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ labels: [labelId] }) } : {}) }, 'bytes');
    if (r.status !== (add ? 200 : 204)) throw metadataBad();
    if (add ? hash(rows(decode(r.data))) !== hash(latest.result) : !Buffer.isBuffer(r.data) || r.data.length !== 0) throw metadataBad();
    if (hash(rows(await context.read(`/issues/${number}/labels`))) !== hash(latest.result)) throw metadataBad();
    if (metadataNumber(metadataIssue(await context.read(`/issues/${number}`), number).id) !== latest.issueId) throw metadataBad();
    await c.refresh(true); c.recordWrite(add ? 'issue_label.advanced_added' : 'issue_label.advanced_removed', `issue:${number}:label:${labelId}:detached:${latest.preview.removedLabelIds.join(',')}`);
    return { labels: latest.result, nonAtomic: true };
  } catch { throw uncertain(); }
}
