import { PortalError } from './domain';
import { MetadataContext, metadataBad, metadataLimit, metadataRows } from './issue-metadata';
import { parseLabel } from './issue-labels';

// This catalog is authorized by the repository, not organization membership.
// Never fall back to an organization API or treat an inaccessible catalog as empty.
export async function repositoryLabelCatalog(c: MetadataContext, maximum: number, write = true) {
  const { repo } = await c.refresh(write), labels: ReturnType<typeof parseLabel>[] = [], sources: { id: number; repositoryId: number; organizationId: number }[] = [];
  let total: number | undefined, ownerType: string | undefined;
  for (let page = 1; page <= Math.floor(maximum / 20) + 1; page++) {
    const response = await c.adapter.request<Buffer>(`${c.root}/labels/catalog?page=${page}&limit=20`, c.identity, {}, 'bytes');
    if (response.headers.get('x-gitea-label-catalog') !== 'repo-owner-v1') throw new PortalError(422, 'LABEL_CATALOG_UNSUPPORTED', '代码服务未提供仓库及所属组织的完整标签来源证明，未派发修改。');
    if (response.status !== 200 || !Buffer.isBuffer(response.data)) throw metadataBad();
    let value: any;
    try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(response.data)); } catch { throw metadataBad(); }
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.repository_id !== c.id || value.owner_id !== repo.ownerId || !['User', 'Organization', 'Bot'].includes(value.owner_type)) throw metadataBad();
    if (ownerType !== undefined && ownerType !== value.owner_type) throw metadataBad(); ownerType = value.owner_type;
    const count = response.headers.get('x-total-count');
    if (count === null || !/^(0|[1-9]\d*)$/.test(count) || !Number.isSafeInteger(Number(count))) throw metadataBad();
    if (Number(count) > maximum) throw metadataLimit();
    if (total !== undefined && total !== Number(count)) throw new PortalError(409, 'LABEL_CATALOG_CHANGED', '标签目录已变化，请重新读取并确认。'); total = Number(count);
    const batch = metadataRows(value.labels, 20, entry => {
      const local = entry.repository_id === c.id && entry.organization_id === 0, shared = ownerType === 'Organization' && entry.repository_id === 0 && entry.organization_id === repo.ownerId;
      if (!local && !shared || !entry.label || typeof entry.label !== 'object' || Array.isArray(entry.label)) throw metadataBad();
      const label = parseLabel(entry.label);
      if (Buffer.from(label.name).toString('utf8') !== label.name || /[\x00-\x1f\x7f-\x9f]/.test(label.name) || Buffer.from(label.description).toString('utf8') !== label.description || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(label.description)) throw metadataBad();
      sources.push({ id: label.id, repositoryId: entry.repository_id, organizationId: entry.organization_id }); return label;
    });
    for (const label of batch) { if (labels.length && label.id <= labels.at(-1)!.id) throw metadataBad(); labels.push(label); }
    if (labels.length > maximum) throw metadataLimit(); if (labels.length > total) throw metadataBad();
    await c.refresh(write);
    if (!batch.length) { if (labels.length !== total) throw metadataBad(); return { labels, sources, ownerType }; }
  }
  throw metadataLimit();
}
