import { createHash } from 'node:crypto';
import type { IssueLabel } from '../shared/contracts';
import type { OrganizationLabelCatalog, OrganizationLabelSnapshot } from '../shared/organization-labels';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { parseLabel } from './issue-labels';
import { metadataBad, metadataInput, metadataInvalid, metadataLimit, metadataNumber, metadataRows } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { orgLogin } from './organization-management';

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const changed = () => new PortalError(409, 'ORGANIZATION_LABEL_CHANGED', '组织、标签定义或确认已变化，请重新读取并明确确认。');
const uncertain = () => new PortalError(503, 'ORGANIZATION_LABEL_WRITE_UNCERTAIN', '组织标签可能已经改变并影响多个项目；请只读核对原组织和编号，不要自动重试、补写或恢复绑定。');
const actor = (i: Identity) => { requireManagementGrant(i, 'write:organization'); if (!i.accessToken || !Number.isSafeInteger(i.user.id) || i.user.id <= 0 || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(i.user.login)) throw metadataBad(); return hash([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); };
function decode(raw: unknown): any {
  if (!Buffer.isBuffer(raw)) throw metadataBad(); try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw metadataBad(); }
}
const controls = (s: string, multiline = false) => Buffer.from(s).toString('utf8') !== s || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(s);
const rows = (raw: unknown, max = 200) => metadataRows(raw, max, value => { const l = parseLabel(value); if (controls(l.name) || controls(l.description, true)) throw metadataBad(); return l; });
function confirmation(v: Record<string, unknown>, revision = false) {
  if (v.confirm !== true || v.nonAtomic !== true || revision && (typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision))) throw metadataInvalid();
}
function definition(v: Record<string, unknown>) {
  if (typeof v.name !== 'string' || !v.name.trim() || Buffer.byteLength(v.name) > 50 || controls(v.name) || typeof v.description !== 'string' || Buffer.byteLength(v.description) > 200 || controls(v.description, true) || typeof v.color !== 'string' || !/^[a-f0-9]{6}$/i.test(v.color) || typeof v.exclusive !== 'boolean' || typeof v.archived !== 'boolean') throw metadataInvalid();
  return { name: v.name.trim(), color: v.color.toLowerCase(), description: v.description, exclusive: v.exclusive, is_archived: v.archived };
}
const fields = ['name', 'color', 'description', 'exclusive', 'archived'];
type Current = () => Promise<Identity>;
type Audit = (event: string, actor: number, detail: string) => void;
export class OrganizationLabels {
  private constructor(private adapter: GiteaAdapter, private current: Current, private identity: Identity, readonly org: { id: number; login: string }, private bound: string, private audit: Audit) {}
  private get root() { return '/api/v1/orgs/' + encodeURIComponent(this.org.login); }
  private async active() {
    const identity = await this.current();
    if (actor(this.identity) !== this.bound || actor(identity) !== this.bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份、凭据或授权已变化，请重新登录。'); return identity;
  }
  private async read(path: string) {
    const r = await this.adapter.request<Buffer>(path, await this.active(), {}, 'bytes'); if (r.status !== 200) throw metadataBad(); return { data: decode(r.data), headers: r.headers };
  }
  private async owner() {
    const raw = (await this.read(this.root)).data;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.id !== this.org.id || raw.name !== this.org.login) throw changed();
    const permission = (await this.read(`/api/v1/users/${encodeURIComponent(this.identity.user.login)}/orgs/${encodeURIComponent(this.org.login)}/permissions`)).data;
    if (!permission || typeof permission !== 'object' || Array.isArray(permission)) throw metadataBad();
    if (permission.is_owner !== true) throw new PortalError(403, 'ORGANIZATION_OWNER_REQUIRED', '组织共享标签定义仅限当前组织所有者管理。'); await this.active();
  }
  static async open(adapter: GiteaAdapter, current: Current, login: unknown, audit: Audit) {
    const name = orgLogin(login), identity = await current(), bound = actor(identity), r = await adapter.request<Buffer>('/api/v1/orgs/' + encodeURIComponent(name), identity, {}, 'bytes');
    if (r.status !== 200) throw metadataBad(); const raw = decode(r.data);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.name !== name) throw metadataBad();
    const c = new OrganizationLabels(adapter, current, identity, { id: metadataNumber(raw.id), login: name }, bound, audit); await c.owner(); return c;
  }
  private snapshotOf(label: IssueLabel): OrganizationLabelSnapshot {
    return { org: this.org, label, revision: hash(['organization-label-v1', this.org, this.bound, label]), nonAtomic: true, deletionDetachesAll: true };
  }
  private async label(id: number) {
    const l = rows([(await this.read(this.root + '/labels/' + id)).data], 1)[0]; if (l.id !== id) throw metadataBad(); return l;
  }
  async snapshot(id: number) { await this.owner(); const label = await this.label(id); await this.owner(); return this.snapshotOf(label); }
  private async catalogObservation() {
    await this.owner(); const labels: IssueLabel[] = []; let total: number | undefined;
    for (let page = 1; page <= 11; page++) {
      const r = await this.read(`${this.root}/labels?page=${page}&limit=20`);
      if (r.headers.get('x-gitea-organization-label-create') !== 'flags-v1') throw new PortalError(422, 'ORGANIZATION_LABEL_FLAGS_UNSUPPORTED', '代码服务未提供组织标签完整创建字段证明，没有派发修改。');
      const count = r.headers.get('x-total-count'); if (count === null || !/^(0|[1-9]\d*)$/.test(count) || !Number.isSafeInteger(Number(count))) throw metadataBad();
      if (Number(count) > 200) throw metadataLimit(); if (total !== undefined && total !== Number(count)) throw changed(); total = Number(count);
      const batch = rows(r.data, 20); labels.push(...batch); if (labels.length > 200) throw metadataLimit(); if (labels.length > total || new Set(labels.map(l => l.id)).size !== labels.length) throw metadataBad();
      if (!batch.length) { if (labels.length !== total) throw metadataBad(); await this.owner(); return labels.sort((a, b) => a.id - b.id); }
    }
    throw metadataLimit();
  }
  async catalog(): Promise<OrganizationLabelCatalog> {
    const first = await this.catalogObservation(), latest = await this.catalogObservation(); await this.owner(); if (hash(first) !== hash(latest)) throw changed();
    return { org: this.org, items: latest, complete: true, revision: hash(['organization-label-catalog-v1', this.org, this.bound, latest]), nonAtomic: true };
  }
  async create(raw: unknown) {
    const v = metadataInput(raw, [...fields, 'confirm', 'nonAtomic']); confirmation(v); const body = definition(v), before = await this.catalog();
    if (before.items.length >= 200) throw metadataLimit(); await this.owner(); const identity = await this.active();
    try {
      const r = await this.adapter.request<Buffer>(this.root + '/labels', identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 'bytes');
      if (r.status !== 201) throw metadataBad(); const returned = rows([decode(r.data)], 1)[0], stored = await this.label(returned.id), expected = { id: returned.id, name: body.name, color: body.color, description: body.description, exclusive: body.exclusive, archived: body.is_archived };
      if (hash(returned) !== hash(expected) || hash(stored) !== hash(expected)) throw metadataBad(); await this.owner();
      this.audit('organization_label.created', identity.user.id, `org:${this.org.id}:label:${stored.id}:non-atomic`); return this.snapshotOf(stored);
    } catch { throw uncertain(); }
  }
  async mutate(id: number, raw: unknown, remove: boolean) {
    const v = metadataInput(raw, ['expectedRevision', 'confirm', 'nonAtomic', ...(remove ? ['confirmDetach'] : fields)]); confirmation(v, true); if (remove && v.confirmDetach !== true) throw metadataInvalid();
    const body = remove ? undefined : definition(v), first = await this.snapshot(id); if (first.revision !== v.expectedRevision) throw changed();
    const latest = await this.snapshot(id); await this.owner(); if (latest.revision !== v.expectedRevision) throw changed(); const identity = await this.active();
    try {
      const r = await this.adapter.request<Buffer>(this.root + '/labels/' + id, identity, { method: remove ? 'DELETE' : 'PATCH', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }, 'bytes');
      if (r.status !== (remove ? 204 : 200)) throw metadataBad();
      if (remove) {
        if (!Buffer.isBuffer(r.data) || r.data.length) throw metadataBad(); await this.owner();
        const absent = await this.adapter.readOrganizationLabelAfterDelete(await this.active(), this.org.login, id); if (absent.status !== 404) throw metadataBad(); await this.owner();
        this.audit('organization_label.deleted', identity.user.id, `org:${this.org.id}:label:${id}:all-bindings-detached`); return { id, deleted: true, nonAtomic: true };
      }
      const returned = rows([decode(r.data)], 1)[0], stored = await this.label(id), expected = { id, name: body!.name, color: body!.color, description: body!.description, exclusive: body!.exclusive, archived: body!.is_archived };
      if (hash(returned) !== hash(expected) || hash(stored) !== hash(expected)) throw metadataBad(); await this.owner();
      this.audit('organization_label.updated', identity.user.id, `org:${this.org.id}:label:${id}:non-atomic`); return this.snapshotOf(stored);
    } catch { throw uncertain(); }
  }
}
