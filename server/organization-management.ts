import { createHash } from 'node:crypto';
import type { ManagedOrganization, ManagedTeam, OrganizationInvitation } from '../shared/management';
import type { PageResult } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';
import { requireManagementGrant } from './management-auth';
import { OrganizationInvitations } from './organization-invitations';

const invalid = () => new PortalError(400, 'INVALID_ORGANIZATION_REQUEST', '组织管理参数或确认无效。');
const changed = () => new PortalError(409, 'ORGANIZATION_CONTEXT_CHANGED', '组织身份、角色或团队设置已变化，请刷新后确认。');
const bad = () => new PortalError(502, 'INVALID_ORGANIZATION_RESPONSE', '组织服务返回了无法验证的数据。');
const uncertain = () => new PortalError(409, 'ORGANIZATION_WRITE_UNCERTAIN', '操作可能已经生效，请只读核对原目标，不要自动重发。');
export const orgLogin = (value: unknown) => { if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value)) throw invalid(); return value; };
export const orgId = (value: unknown) => { if (!Number.isSafeInteger(value) || Number(value) <= 0) throw invalid(); return Number(value); };
export function orgBody(raw: unknown, keys: string[]) { if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !keys.includes(k))) throw invalid(); return raw as Record<string, unknown>; }
function confirm(raw: unknown, keys: string[]) { const input = orgBody(raw, [...keys, 'confirm']); if (input.confirm !== true) throw invalid(); return input; }
const label = (v: unknown, max: number) => { if (typeof v !== 'string' || !v.trim() || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || /[\x00-\x1f\x7f-\x9f]/.test(v)) throw invalid(); return v.trim(); };
function organization(raw: any): ManagedOrganization { if (!raw || !Number.isSafeInteger(raw.id) || raw.id <= 0 || typeof raw.full_name !== 'string') throw bad(); return { id: raw.id, login: orgLogin(raw.name), name: raw.full_name }; }
const units = ['repo.code', 'repo.issues', 'repo.pulls', 'repo.releases'];
function team(raw: any, org: ManagedOrganization, contextual = false): ManagedTeam {
  if (!raw || !Number.isSafeInteger(raw.id) || raw.id <= 0 || (raw.organization?.id !== org.id && !(contextual && raw.organization === null)) || typeof raw.name !== 'string' || !['none', 'read', 'write', 'admin', 'owner'].includes(raw.permission)) throw bad();
  const mapping = raw.units_map, values = mapping && typeof mapping === 'object' && !Array.isArray(mapping) ? [...new Set(Object.values(mapping))] : [];
  const permission: ManagedTeam['permission'] = raw.permission === 'none' ? values.length === 1 && ['read', 'write', 'admin'].includes(String(values[0])) ? values[0] as 'read' | 'write' | 'admin' : 'custom' : raw.permission;
  const simple = mapping && Object.keys(mapping).length > 0 && Object.entries(mapping).every(([k, v]) => units.includes(k) && v === permission);
  const revision = createHash('sha256').update(JSON.stringify([raw.id, org.id, raw.name, raw.permission, raw.description, Array.isArray(raw.units) ? [...raw.units].sort() : raw.units, mapping ? Object.entries(mapping).sort(([a], [b]) => a.localeCompare(b)) : mapping, raw.includes_all_repositories, raw.can_create_org_repo, raw.visibility])).digest('hex');
  return { id: raw.id, orgId: org.id, name: raw.name, permission, revision, editable: raw.name.toLowerCase() !== 'owners' && !['owner', 'custom'].includes(permission) && raw.includes_all_repositories === false && raw.can_create_org_repo === false && raw.visibility === 'private' && !!simple };
}
type Current = () => Promise<Identity>;
export class OrganizationManagement {
  private constructor(private adapter: GiteaAdapter, private current: Current, readonly org: ManagedOrganization, private actor: { id: number; login: string }) {}
  private async identity() { const actor = await this.current(); requireManagementGrant(actor, 'write:organization'); if (actor.user.id !== this.actor.id || actor.user.login !== this.actor.login) throw missing(); return actor; }
  private async send(path: string, method = 'GET', body?: unknown) { return this.adapter.request<any>(path, await this.identity(), { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }); }
  private get root() { return '/api/v1/orgs/' + encodeURIComponent(this.org.login); }
  async owner() {
    const raw = organization((await this.send(this.root)).data);
    if (raw.id !== this.org.id || raw.login !== this.org.login) throw changed();
    const permission = (await this.send(`/api/v1/users/${encodeURIComponent(this.actor.login)}/orgs/${encodeURIComponent(this.org.login)}/permissions`)).data;
    if (permission?.is_owner !== true) throw new PortalError(403, 'ORGANIZATION_OWNER_REQUIRED', '此操作仅限当前组织所有者。'); return this.identity();
  }
  static async open(adapter: GiteaAdapter, current: Current, login: string) {
    const identity = await current(); requireManagementGrant(identity, 'write:organization');
    const org = organization((await adapter.request<any>('/api/v1/orgs/' + encodeURIComponent(orgLogin(login)), identity)).data);
    if (org.login !== login) throw changed();
    const result = new OrganizationManagement(adapter, current, org, { id: identity.user.id, login: identity.user.login }); await result.owner(); return result;
  }
  static async create(adapter: GiteaAdapter, current: Current, raw: unknown) {
    const input = confirm(raw, ['login', 'name']), login = orgLogin(input.login), name = label(input.name, 255), actor = await current(); requireManagementGrant(actor, 'write:organization');
    const fresh = await current(); if (fresh.user.id !== actor.user.id || fresh.user.login !== actor.user.login) throw missing();
    try {
      const response = await adapter.request<any>('/api/v1/orgs', fresh, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: login, full_name: name, visibility: 'private' }) });
      if (response.status !== 201) throw bad(); const created = organization(response.data), stored = await this.open(adapter, current, login);
      if (stored.org.id !== created.id || stored.org.name !== name) throw bad(); return stored.org;
    } catch { throw uncertain(); }
  }
  private async user(login: unknown, expected?: unknown) {
    const name = orgLogin(login), value = (await this.send('/api/v1/users/' + encodeURIComponent(name))).data;
    if (!value || value.login !== name || !Number.isSafeInteger(value.id) || value.id <= 0 || expected !== undefined && value.id !== orgId(expected)) throw changed(); return { id: value.id as number, login: name };
  }
  private async rawTeam(id: number) {
    const value = (await this.send('/api/v1/teams/' + orgId(id))).data;
    if (value?.organization === null) {
      // Some native endpoints omit organization. Prove membership in the scoped
      // organization list instead of guessing it from the supplied team ID.
      let found = false;
      for (let page = 1; page <= 20; page++) {
        const rows = (await this.send(`${this.root}/teams?page=${page}&limit=50`)).data;
        if (!Array.isArray(rows) || rows.length > 50) throw bad();
        if (rows.some(r => r.id === id)) { found = true; break; } if (rows.length < 50) break;
      }
      if (!found) throw missing();
    }
    return { raw: value, value: team(value, this.org, value?.organization === null) };
  }
  async page(kind: 'teams' | 'members' | 'repos', page: number): Promise<PageResult<any>> {
    await this.owner(); const rows = (await this.send(`${this.root}/${kind}?page=${page}&limit=20`)).data;
    if (!Array.isArray(rows) || rows.length > 20) throw bad();
    const items = rows.map(row => kind === 'teams' ? team(row, this.org, true) : kind === 'members' ? { id: orgId(row.id), login: orgLogin(row.login) } : this.repo(row));
    if (new Set(items.map(row => row.id)).size !== items.length) throw bad(); await this.owner(); return { items, page, hasMore: rows.length === 20 };
  }
  private repo(raw: any) { if (!raw || raw.owner?.id !== this.org.id || raw.owner.login !== this.org.login || !Number.isSafeInteger(raw.id) || raw.id <= 0) throw bad(); return { id: raw.id as number, name: orgLogin(raw.name), archived: raw.archived === true }; }
  async teamPage(id: number, kind: 'members' | 'repos', page: number) {
    await this.owner(); const before = await this.rawTeam(id), rows = (await this.send(`/api/v1/teams/${id}/${kind}?page=${page}&limit=20`)).data;
    if (!Array.isArray(rows) || rows.length > 20) throw bad();
    const items = rows.map(r => kind === 'members' ? { id: orgId(r.id), login: orgLogin(r.login) } : this.repo(r));
    const after = await this.rawTeam(id); if (before.value.revision !== after.value.revision) throw changed(); await this.owner(); return { team: after.value, items, page, hasMore: rows.length === 20 };
  }
  async createTeam(raw: unknown) {
    const input = confirm(raw, ['name', 'permission']), name = label(input.name, 100);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.toLowerCase() === 'owners' || !['read', 'write', 'admin'].includes(String(input.permission))) throw invalid();
    await this.owner();
    return this.write(async () => { const response = await this.send(this.root + '/teams', 'POST', { name, permission: input.permission, units_map: Object.fromEntries(units.map(u => [u, input.permission])), visibility: 'private', includes_all_repositories: false, can_create_org_repo: false });
      if (response.status !== 201) throw bad(); const created = team(response.data, this.org, true), stored = (await this.rawTeam(created.id)).value;
      if (stored.name !== name || stored.permission !== input.permission || !stored.editable) throw bad(); return stored; });
  }
  private async write<T>(run: () => Promise<T>) { try { const result = await run(); await this.owner(); return result; } catch { throw uncertain(); } }
  async teamRole(id: number, raw: unknown) {
    const input = confirm(raw, ['revision', 'permission']); if (!['read', 'write', 'admin'].includes(String(input.permission))) throw invalid();
    await this.owner(); const before = await this.rawTeam(id);
    if (!before.value.editable || before.value.revision !== input.revision) throw changed(); await this.owner();
    return this.write(async () => { const response = await this.send(`/api/v1/teams/${id}`, 'PATCH', { name: before.raw.name, description: before.raw.description, permission: input.permission, units_map: Object.fromEntries(Object.keys(before.raw.units_map).map(u => [u, input.permission])) });
      if (response.status !== 200) throw bad(); const after = (await this.rawTeam(id)).value; if (after.name !== before.value.name || after.permission !== input.permission || !after.editable) throw bad(); return after; });
  }
  private async membership(path: string) { try { const r = await this.send(path); return r.status === 200 || r.status === 204; } catch (e) { if (e instanceof PortalError && e.status === 404) return false; throw e; } }
  private async owners() {
    for (let page = 1; page <= 20; page++) {
      const rows = (await this.send(`${this.root}/teams?page=${page}&limit=50`)).data;
      if (!Array.isArray(rows) || rows.length > 50) throw bad();
      const found = rows.find(r => r.name === 'Owners' && r.permission === 'owner'); if (found) return team(found, this.org, true);
      if (rows.length < 50) break;
    }
    throw new PortalError(422, 'ORGANIZATION_OWNER_TEAM_UNAVAILABLE', '无法完整核验 Owners 团队，未修改角色。');
  }
  async memberRole(raw: unknown) {
    const input = confirm(raw, ['login', 'userId', 'expectedRole', 'role']);
    if (!['owner', 'member'].includes(String(input.role)) || !['owner', 'member'].includes(String(input.expectedRole))) throw invalid();
    await this.owner(); const user = await this.user(input.login, input.userId);
    if (user.id === this.actor.id || !await this.membership(this.root + '/members/' + encodeURIComponent(user.login))) throw changed();
    const permission = (await this.send(`/api/v1/users/${encodeURIComponent(user.login)}/orgs/${encodeURIComponent(this.org.login)}/permissions`)).data;
    if (typeof permission?.is_owner !== 'boolean' || (permission.is_owner ? 'owner' : 'member') !== input.expectedRole || input.role === input.expectedRole) throw changed();
    const owners = await this.owners(); await this.owner();
    return this.write(async () => { const path = `/api/v1/teams/${owners.id}/members/${encodeURIComponent(user.login)}`;
      const r = await this.send(path, input.role === 'owner' ? 'PUT' : 'DELETE'); if (r.status !== 204) throw bad();
      if (await this.membership(path) !== (input.role === 'owner')) throw bad(); return { ...user, role: input.role }; });
  }
  async removeMember(raw: unknown, teamId?: number) {
    const input = confirm(raw, ['login', 'userId', ...(teamId ? ['revision'] : [])]); await this.owner(); const user = await this.user(input.login, input.userId);
    if (user.id === this.actor.id) throw changed();
    const permission = (await this.send(`/api/v1/users/${encodeURIComponent(user.login)}/orgs/${encodeURIComponent(this.org.login)}/permissions`)).data;
    if (permission?.is_owner !== false) throw changed();
    if (teamId) { const value = (await this.rawTeam(teamId)).value; if (!value.editable || value.revision !== input.revision) throw changed(); }
    const path = teamId ? `/api/v1/teams/${teamId}/members/${encodeURIComponent(user.login)}` : this.root + '/members/' + encodeURIComponent(user.login);
    if (!await this.membership(path)) throw changed(); await this.owner();
    return this.write(async () => { if ((await this.send(path, 'DELETE')).status !== 204 || await this.membership(path)) throw bad(); return { removed: true, ...user }; });
  }
  async binding(id: number, raw: unknown) {
    const input = confirm(raw, ['repoId', 'revision', 'bound']), repoId = orgId(input.repoId); if (typeof input.bound !== 'boolean') throw invalid();
    await this.owner(); const before = (await this.rawTeam(id)).value;
    if (!before.editable || before.revision !== input.revision) throw changed();
    const identity = await this.owner(), native = (await this.adapter.request<any>('/api/v1/repositories/' + repoId, identity)).data, repo = this.repo(native);
    if (repo.archived) throw changed();
    const path = `/api/v1/teams/${id}/repos/${encodeURIComponent(this.org.login)}/${encodeURIComponent(repo.name)}`;
    if (await this.membership(path) === input.bound) throw changed(); await this.owner();
    return this.write(async () => { const r = await this.send(path, input.bound ? 'PUT' : 'DELETE'); if (r.status !== 204 || await this.membership(path) !== input.bound) throw bad(); return { teamId: id, repoId, bound: input.bound }; });
  }
  async invite(raw: unknown, store: OrganizationInvitations) {
    const input = confirm(raw, ['teamId', 'revision', 'login']), id = orgId(input.teamId); await this.owner();
    const selected = (await this.rawTeam(id)).value; if (!selected.editable || selected.revision !== input.revision) throw changed();
    const recipient = await this.user(input.login); if (recipient.id === this.actor.id) throw changed(); await this.owner();
    return store.create({ org: this.org, team: selected, issuer: this.actor, recipient });
  }
  async applyInvitation(item: OrganizationInvitation, store: OrganizationInvitations, reconcile = false) {
    await this.owner();
    if (item.issuer.id !== this.actor.id || item.issuer.login !== this.actor.login || item.org.id !== this.org.id || item.org.login !== this.org.login) throw missing();
    const before = (await this.rawTeam(item.team.id)).value;
    if (!before.editable || before.revision !== item.team.revision) throw changed(); await this.user(item.recipient.login, item.recipient.id);
    const path = `/api/v1/teams/${item.team.id}/members/${encodeURIComponent(item.recipient.login)}`;
    if (reconcile) {
      if (!['uncertain', 'applying'].includes(item.state)) throw changed();
      const present = await this.membership(path); await this.owner();
      return present ? store.transition(item.id, item.state, 'applied') : item;
    }
    if (item.state !== 'accepted') throw changed(); await this.owner();
    store.transition(item.id, 'accepted', 'applying');
    try {
      const response = await this.send(path, 'PUT'); if (response.status !== 204 || !await this.membership(path)) throw bad(); await this.owner();
      if ((await this.rawTeam(item.team.id)).value.revision !== before.revision) throw changed();
      return store.transition(item.id, 'applying', 'applied');
    } catch { store.transition(item.id, 'applying', 'uncertain'); throw uncertain(); }
  }
}
