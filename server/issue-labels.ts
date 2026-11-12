import type { IssueLabel } from '../shared/contracts';
import { PortalError } from './domain';
import { MetadataContext, metadataBad, metadataBodyId, metadataBounded, metadataInput, metadataInvalid, metadataLimit, metadataNumber, metadataPage, metadataPreserved, metadataRows, metadataString, metadataText } from './issue-metadata';

export function parseLabel(v: any): IssueLabel {
  if (typeof v.exclusive !== 'boolean' || typeof v.is_archived !== 'boolean' || typeof v.color !== 'string' || !/^[a-f0-9]{6}$/i.test(v.color)) throw metadataBad();
  return { id: metadataNumber(v.id), name: metadataString(v.name, 1024), color: v.color.toLowerCase(), description: metadataString(v.description), exclusive: v.exclusive, archived: v.is_archived };
}
const rows = (raw: unknown, max = 200) => metadataRows(raw, max, parseLabel);
const snapshot = async (c: MetadataContext, n: number) => rows(await c.read(`/issues/${n}/labels`));
export async function ordinary(c: MetadataContext, id: number) {
  const raw = await c.read(`/labels/${id}`), value = rows([raw])[0]; if (value.id !== id) throw metadataBad();
  if (value.exclusive || value.archived || value.name.includes('/') || value.name.includes('::')) throw new PortalError(422, 'UNSUPPORTED_ISSUE_LABEL', '门户仅修改本仓库的普通非归档、非互斥标签。'); return value;
}
export async function listLabels(c: MetadataContext, query: unknown) { const page = metadataPage(query), items = rows(await c.read(`/labels?page=${page}&limit=20`), 20); return c.finish({ items, page, hasMore: items.length === 20 }); }
export async function createLabel(c: MetadataContext, raw: unknown) {
  const input = metadataInput(raw, ['name', 'color', 'description']), name = metadataText(input.name, 50), description = metadataText(input.description === undefined ? '' : input.description, 200, true);
  if (name.includes('/') || name.includes('::') || typeof input.color !== 'string' || !/^[a-f0-9]{6}$/i.test(input.color)) throw metadataInvalid();
  const color = input.color.toLowerCase();
  return c.write('/labels', 'POST', { name, color, description, exclusive: false, is_archived: false }, 201, data => {
    const value = rows([data])[0]; if (value.name !== name || value.color !== color || value.description !== description || value.exclusive || value.archived) throw metadataBad(); return value;
  }, 'issue_label.created', value => `label:${value.id}`);
}
export async function issueLabels(c: MetadataContext, n: number) { await c.issue(n); return c.finish(metadataBounded(await snapshot(c, n))); }
export async function changeLabel(c: MetadataContext, n: number, raw: unknown, add: boolean) {
  const id = add ? metadataBodyId(metadataInput(raw, ['labelId']).labelId) : metadataBodyId(raw);
  await c.issue(n); const before = await snapshot(c, n); await ordinary(c, id);
  if (add && before.length === 200 && !before.some(r => r.id === id)) throw metadataLimit();
  return c.write(`/issues/${n}/labels` + (add ? '' : '/' + id), add ? 'POST' : 'DELETE', add ? { labels: [id] } : undefined, add ? 200 : 204, async data => {
    const after = add ? rows(data) : await snapshot(c, n); metadataPreserved(before, after, id, add); return { ok: true };
  }, add ? 'issue_label.added' : 'issue_label.removed', `issue:${n}:label:${id}`);
}
