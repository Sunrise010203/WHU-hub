import { createHash } from 'node:crypto';
import type { IssueLabel, RepositoryLabelSnapshot } from '../shared/contracts';
import { PortalError } from './domain';
import { ordinary, parseLabel } from './issue-labels';
import { MetadataContext, metadataBad, metadataInput, metadataInvalid, metadataRows, metadataText } from './issue-metadata';

const changed = () => new PortalError(409, 'LABEL_CONTEXT_CHANGED', '标签已变化，请重新读取并确认。');
const uncertain = () => new PortalError(503, 'LABEL_WRITE_UNCERTAIN', '标签可能已修改或删除；请只读核对原仓库和编号，不要自动重试、重建或恢复绑定。');
const snapshot = (c: MetadataContext, label: IssueLabel): RepositoryLabelSnapshot => ({ label, revision: createHash('sha256').update(JSON.stringify([c.id, label.id, label.name, label.color, label.description, label.exclusive, label.archived])).digest('hex'), nonAtomic: true, deletionDetachesAll: true });
export async function labelSnapshot(c: MetadataContext, id: number) { return c.finish(snapshot(c, await ordinary(c, id))); }

export async function mutateLabel(c: MetadataContext, id: number, raw: unknown, remove: boolean) {
  const input = metadataInput(raw, remove ? ['expectedRevision', 'nonAtomic', 'confirm', 'confirmDetach'] : ['expectedRevision', 'nonAtomic', 'confirm', 'name', 'color', 'description']);
  if (typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision) || input.confirm !== true || input.nonAtomic !== true || remove && input.confirmDetach !== true) throw metadataInvalid();
  let edit: { name: string; color: string; description: string } | undefined;
  if (!remove) {
    for (const key of ['name', 'description']) if (typeof input[key] !== 'string' || /[\x00-\x1f\x7f]/.test(input[key])) throw metadataInvalid();
    const name = metadataText(input.name, 50), description = metadataText(input.description, 200, true);
    if (name.includes('/') || name.includes('::') || typeof input.color !== 'string' || !/^[a-f0-9]{6}$/i.test(input.color)) throw metadataInvalid();
    edit = { name, color: input.color.toLowerCase(), description };
  }
  await c.refresh(true);
  const before = await ordinary(c, id); if (snapshot(c, before).revision !== input.expectedRevision) throw changed();
  const latest = await ordinary(c, id); await c.refresh(true); if (snapshot(c, latest).revision !== input.expectedRevision) throw changed();
  // No native CAS: all errors after this single dispatch are unknown, including denied/timeout replies.
  try {
    const response = await c.adapter.request<any>(c.root + `/labels/${id}`, c.identity, { method: remove ? 'DELETE' : 'PATCH', ...(edit ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(edit) } : {}) });
    if (response.status !== (remove ? 204 : 200)) throw metadataBad();
    if (remove) {
      let absent = false;
      try { await c.read(`/labels/${id}`); } catch (e) { if (e instanceof PortalError && e.status === 404) absent = true; else throw e; }
      if (!absent) throw metadataBad();
      await c.refresh(true); c.recordWrite('issue_label.deleted', `label:${id}:all-bindings-detached`);
      return { id, deleted: true, nonAtomic: true };
    }
    const returned = metadataRows([response.data], 1, parseLabel)[0], stored = await ordinary(c, id);
    const expected = { ...before, ...edit };
    if (JSON.stringify(returned) !== JSON.stringify(expected) || JSON.stringify(stored) !== JSON.stringify(expected)) throw metadataBad();
    await c.refresh(true); c.recordWrite('issue_label.updated', `label:${id}`); return snapshot(c, stored);
  } catch { throw uncertain(); }
}
