import { isIP } from 'node:net';
import type { RepositoryLifecycleKind, RepositoryLifecycleState, RepositoryOperation, RepositoryRecycleEntry } from '../shared/repository-lifecycle';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { RepositoryLifecycleStore, type BinRecord, type LifecycleRecord } from './repository-lifecycle-store';
import { requireManagementGrant } from './management-auth';

type Current = () => Promise<Identity>;
type Audit = (event: string, repo: number, actor: number, detail: string) => void;
interface NativeRepo {
  id: number; name: string; owner: { id: number; login: string }; private: boolean; archived: boolean; template: boolean; description?: string;
  permissions?: { pull?: boolean; admin?: boolean }; repo_transfer?: { recipient: { id: number; login: string } } | null;
}
export interface LifecycleConfig { enabled: boolean; importEnabled: boolean; importOrigins: string[]; organizationTransferEnabled?: boolean }
export const lifecycleInvalid = () => new PortalError(400, 'INVALID_REPOSITORY_LIFECYCLE', '请核对操作编号、项目身份、预期状态与明确确认字段。');
const changed = () => new PortalError(409, 'REPOSITORY_LIFECYCLE_CHANGED', '项目、所有者、接收方或预期状态已变化，请重新读取并核对。');
const bad = () => new PortalError(502, 'INVALID_REPOSITORY_LIFECYCLE_RESPONSE', '代码服务未返回有效的项目生命周期状态。');
const unknown = () => new PortalError(503, 'REPOSITORY_LIFECYCLE_OUTCOME_UNKNOWN', '操作结果待核对，可能已生效。请查询原操作并显式核对，禁止自动重试或补偿。');
const flag = (env: NodeJS.ProcessEnv, name: string) => {
  if (env[name] !== undefined && !['true', 'false'].includes(env[name]!)) throw new Error(`${name} must be true or false`);
  return env[name] === 'true';
};
export function lifecycleConfig(env: NodeJS.ProcessEnv): LifecycleConfig {
  const enabled = flag(env, 'WEB_REPOSITORY_LIFECYCLE_ENABLED'), importEnabled = flag(env, 'WEB_REPOSITORY_IMPORT_ENABLED');
  const organizationTransferEnabled = flag(env, 'WEB_ORGANIZATION_TRANSFER_ENABLED');
  if (organizationTransferEnabled && !enabled) throw Error('WEB_ORGANIZATION_TRANSFER_ENABLED requires WEB_REPOSITORY_LIFECYCLE_ENABLED=true');
  const importOrigins = (env.WEB_REPOSITORY_IMPORT_ORIGINS || '').split(',').filter(Boolean);
  for (const value of importOrigins) {
    const u = new URL(value), loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
    if (u.origin !== value || u.username || u.password || u.search || u.hash || !(u.protocol === 'https:' && !isIP(u.hostname) && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(u.hostname) || env.NODE_ENV !== 'production' && loopback && u.protocol === 'http:')) throw new Error('Invalid WEB_REPOSITORY_IMPORT_ORIGINS');
    if (!loopback && /(?:^|\.)(?:localhost|local|internal|invalid|test)$/.test(u.hostname)) throw new Error('Private migration origins are forbidden');
  }
  // This prerequisite is not a proof of egress safety; deployment must enforce the documented native policy.
  if (importEnabled && (!enabled || !importOrigins.length || env.WEB_REPOSITORY_IMPORT_EGRESS_POLICY !== 'native-restricted')) throw new Error('Import requires lifecycle, explicit source origins and independently enforced native-restricted egress policy');
  return { enabled, importEnabled, importOrigins, organizationTransferEnabled };
}
export function lifecycleName(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 100 || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw) || raw.endsWith('.') || raw.toLowerCase().endsWith('.git') || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(raw)) throw lifecycleInvalid();
  return raw;
}
export function operationId(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw)) throw lifecycleInvalid();
  return raw;
}
function input(raw: unknown, keys: string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || keys.some(key => !Object.hasOwn(raw, key))) throw lifecycleInvalid();
  const value = raw as Record<string, any>;
  operationId(value.operationId); if (value.confirm !== true) throw lifecycleInvalid();
  if (keys.includes('owner')) lifecycleName(value.owner);
  if (keys.includes('name')) lifecycleName(value.name);
  return value;
}
function canonical(value: Record<string, unknown>) { return JSON.stringify(value, Object.keys(value).sort()); }
function path(repo: NativeRepo) { return `/api/v1/repos/${encodeURIComponent(repo.owner.login)}/${encodeURIComponent(repo.name)}`; }
function state(repo: NativeRepo): RepositoryLifecycleState {
  return { repositoryId: repo.id, owner: repo.owner.login, name: repo.name, archived: repo.archived, template: repo.template, transfer: repo.repo_transfer ? { recipientId: repo.repo_transfer.recipient.id, recipient: repo.repo_transfer.recipient.login } : null };
}
function projection(record: LifecycleRecord): RepositoryOperation {
  return { operationId: record.operationId, kind: record.kind, state: record.state, ...(record.repositoryId ? { repositoryId: record.repositoryId } : {}), createdAt: record.createdAt };
}
function publicBin(entry: BinRecord): RepositoryRecycleEntry {
  const { ownerId: _owner, active: _active, ...result } = entry; return result;
}

export class RepositoryLifecycle {
  constructor(readonly adapter: GiteaAdapter, readonly store: RepositoryLifecycleStore, readonly config: LifecycleConfig, private audit: Audit) {}
  private async read(identity: Identity, id: number): Promise<NativeRepo> {
    const { data } = await this.adapter.request<NativeRepo>(`/api/v1/repositories/${id}`, identity);
    if (data?.permissions?.pull === false) throw missing();
    if (!data || data.id !== id || !Number.isSafeInteger(data.owner?.id) || data.owner.id < 1 || !data.owner.login || !data.name || typeof data.private !== 'boolean' || typeof data.archived !== 'boolean' || typeof data.template !== 'boolean') throw bad();
    if (data.repo_transfer && (!Number.isSafeInteger(data.repo_transfer.recipient?.id) || !data.repo_transfer.recipient.login)) throw bad();
    return data;
  }
  private async context(current: Current, id: number, expected?: { owner: string; name: string }, role: 'owner' | 'read' | 'recipient' = 'owner') {
    const first = await current(), actor = { ...first.user };
    const check = async () => {
      const identity = await current();
      if (identity.user.id !== actor.id || identity.user.login !== actor.login) throw changed();
      const repo = await this.read(identity, id);
      if (expected && (repo.owner.login !== expected.owner || repo.name !== expected.name)) throw changed();
      if (role === 'owner' && (repo.owner.id !== actor.id || repo.permissions?.admin !== true)) throw new PortalError(403, 'REPOSITORY_OWNER_REQUIRED', '此操作仅允许当前个人项目所有者执行。');
      if (role === 'recipient' && repo.repo_transfer?.recipient.id !== actor.id) throw new PortalError(403, 'REPOSITORY_RECIPIENT_REQUIRED', '此操作仅允许当前待转移接收方执行。');
      const final = await current();
      if (final.user.id !== actor.id || final.user.login !== actor.login) throw changed();
      return { identity: { ...identity, user: { ...identity.user } }, repo };
    };
    return { ...await check(), actor, check };
  }
  async getState(id: number, current: Current) {
    if (this.store.blocked(id)) throw missing();
    const ctx = await this.context(current, id, undefined, 'read');
    const result = state((await ctx.check()).repo);
    if (this.store.blocked(id)) throw missing();
    return result;
  }
  async operation(id: string, current: Current): Promise<RepositoryOperation> {
    const record = this.store.get(operationId(id)), identity = await current();
    if (!record || record.actor !== identity.user.id) throw missing();
    return projection(record);
  }
  private async run(kind: RepositoryLifecycleKind, value: Record<string, any>, actor: number, resource: string, repo: number | undefined, before: () => Promise<void>, write: () => Promise<number | undefined>, verify: (id?: number) => Promise<number | undefined>, prepare?: () => void): Promise<RepositoryOperation> {
    const started = this.store.start(value.operationId, actor, resource, kind, canonical(value), repo), record = started.record;
    if (!started.fresh) return projection(record); // Idempotency is read-only, including pending/unknown/failed operations.
    let begun = false;
    try {
      this.audit(`repository.${kind}.started`, repo ?? 0, actor, JSON.stringify({ operationId: value.operationId }));
      await before();
      prepare?.();
      begun = true;
      const actual = await write();
      if (actual !== undefined) this.store.state(value.operationId, 'pending', actual);
      const verified = await verify(actual ?? repo);
      this.audit(`repository.${kind}.completed`, verified ?? repo ?? 0, actor, JSON.stringify({ operationId: value.operationId }));
      this.store.state(value.operationId, 'completed', verified);
      return projection(this.store.get(value.operationId)!);
    } catch (error) {
      this.store.state(value.operationId, begun ? 'uncertain' : 'failed');
      try { this.audit(`repository.${kind}.${begun ? 'uncertain' : 'failed'}`, repo ?? 0, actor, JSON.stringify({ operationId: value.operationId })); } catch { /* Journal retains uncertainty even if audit is unavailable. */ }
      if (begun) throw unknown();
      throw error;
    }
  }
  private ordinary(id: number, repo: NativeRepo) {
    if (this.store.blocked(id)) throw missing();
    if (repo.archived || repo.repo_transfer) throw changed();
  }
  async setTemplate(id: number, raw: unknown, current: Current) {
    const v = input(raw, ['operationId', 'owner', 'name', 'expectedTemplate', 'template', 'confirm']);
    if (typeof v.expectedTemplate !== 'boolean' || typeof v.template !== 'boolean' || v.expectedTemplate === v.template) throw lifecycleInvalid();
    const ctx = await this.context(current, id, v as any); this.ordinary(id, ctx.repo);
    const before = async () => { const c = await ctx.check(); this.ordinary(id, c.repo); if (c.repo.template !== v.expectedTemplate) throw changed(); };
    const verify = async () => { const c = await ctx.check(); if (c.repo.template !== v.template) throw changed(); return id; };
    return this.run('template', v, ctx.actor.id, `repo:${id}`, id, before, async () => { await this.send(ctx.identity, path(ctx.repo), 'PATCH', { template: v.template }); return id; }, verify);
  }
  private async send(identity: Identity, url: string, method: string, body?: unknown) {
    return (await this.adapter.request<NativeRepo>(url, identity, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  }
  private marker(id: string) { return `Created by portal operation ${id}`; }
  private async destination(identity: Identity, name: string) {
    try { await this.adapter.request(`/api/v1/repos/${encodeURIComponent(identity.user.login)}/${encodeURIComponent(name)}`, identity); }
    catch (error) { if (error instanceof PortalError && error.status === 404) return; throw error; }
    throw changed();
  }
  private async created(current: Current, actor: { id: number; login: string }, v: Record<string, any>, id?: number) {
    const identity = await current(); if (identity.user.id !== actor.id || identity.user.login !== actor.login) throw changed();
    if (!id) { const data = await this.send(identity, `/api/v1/repos/${encodeURIComponent(actor.login)}/${encodeURIComponent(v.newName ?? v.name)}`, 'GET'); id = data?.id; }
    if (!Number.isSafeInteger(id) || id! < 1) throw bad();
    const repo = await this.read(identity, id!);
    if (repo.owner.id !== actor.id || repo.owner.login !== actor.login || repo.name !== (v.newName ?? v.name) || !repo.private || repo.description !== this.marker(v.operationId) || repo.permissions?.admin !== true) throw changed();
    return id;
  }
  async generate(id: number, raw: unknown, current: Current) {
    const v = input(raw, ['operationId', 'owner', 'name', 'newName', 'confirm']); lifecycleName(v.newName);
    const ctx = await this.context(current, id, v as any, 'read'); this.ordinary(id, ctx.repo);
    const before = async () => { const c = await ctx.check(); this.ordinary(id, c.repo); if (!c.repo.template) throw changed(); await this.destination(c.identity, v.newName); };
    return this.run('generate', v, ctx.actor.id, `create:${ctx.actor.id}:${v.newName.toLowerCase()}`, undefined, before, async () => {
      const data = await this.send(ctx.identity, path(ctx.repo) + '/generate', 'POST', { owner: ctx.actor.login, name: v.newName, private: true, description: this.marker(v.operationId), git_content: true, git_hooks: false, webhooks: false, avatar: false, labels: false, topics: false, protected_branch: false });
      if (!Number.isSafeInteger(data?.id)) throw bad(); return data.id;
    }, result => this.created(current, ctx.actor, v, result));
  }
  async import(raw: unknown, current: Current) {
    if (!this.config.importEnabled) throw new PortalError(503, 'REPOSITORY_IMPORT_DISABLED', '当前环境未开放外部项目导入。');
    const v = input(raw, ['operationId', 'name', 'cloneUrl', 'confirm']);
    if (typeof v.cloneUrl !== 'string' || v.cloneUrl.length > 1024) throw lifecycleInvalid();
    let u: URL; try { u = new URL(v.cloneUrl); } catch { throw lifecycleInvalid(); }
    // No userinfo, query, fragments, alternate ports/origins, encoded paths or arbitrary native protocols.
    if (!this.config.importOrigins.includes(u.origin) || u.username || u.password || u.search || u.hash || !/^\/[A-Za-z0-9_-][A-Za-z0-9._-]*\/[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\.git)?$/.test(u.pathname) || u.href !== v.cloneUrl || u.pathname.split('/').some(p => p === '.' || p === '..')) throw lifecycleInvalid();
    const first = await current(), actor = { ...first.user };
    const before = async () => { const identity = await current(); if (identity.user.id !== actor.id || identity.user.login !== actor.login) throw changed(); await this.destination(identity, v.name); };
    return this.run('import', v, actor.id, `create:${actor.id}:${v.name.toLowerCase()}`, undefined, before, async () => {
      const data = await this.send(first, '/api/v1/repos/migrate', 'POST', { clone_addr: u.href, repo_owner: actor.login, repo_name: v.name, private: true, description: this.marker(v.operationId), service: 'git', mirror: false, lfs: false, wiki: false, issues: false, labels: false, milestones: false, pull_requests: false, releases: false });
      if (!Number.isSafeInteger(data?.id)) throw bad(); return data.id;
    }, result => this.created(current, actor, v, result));
  }
  async transfer(id: number, raw: unknown, current: Current) {
    const v = input(raw, ['operationId', 'owner', 'name', 'newOwner', 'newOwnerId', 'confirm']); lifecycleName(v.newOwner);
    if (!Number.isSafeInteger(v.newOwnerId) || v.newOwnerId < 1) throw lifecycleInvalid();
    const ctx = await this.context(current, id, v as any); this.ordinary(id, ctx.repo);
    if (v.newOwnerId === ctx.actor.id) throw lifecycleInvalid();
    const before = async () => {
      const c = await ctx.check(); this.ordinary(id, c.repo);
      const { data: recipient } = await this.adapter.request<{ id: number; login: string; type?: string }>('/api/v1/users/' + encodeURIComponent(v.newOwner), c.identity);
      if (recipient.id !== v.newOwnerId || recipient.login !== v.newOwner) throw changed();
      if (recipient.type !== 'User') throw new PortalError(422, 'UNSUPPORTED_REPOSITORY_TRANSFER', '当前仅支持转移给已确认的个人用户，不支持组织或机器人。');
    };
    const verify = async () => { const c = await ctx.check(); if (c.repo.repo_transfer?.recipient.id !== v.newOwnerId || c.repo.repo_transfer?.recipient.login !== v.newOwner) throw changed(); return id; };
    return this.run('transfer', v, ctx.actor.id, `repo:${id}`, id, before, async () => { await this.send(ctx.identity, path(ctx.repo) + '/transfer', 'POST', { new_owner: v.newOwner }); return id; }, verify);
  }
  private async organizationOwner(current: Current, actor: { id: number; login: string }, org: string, id: number) {
    const identity = await current(); requireManagementGrant(identity, 'write:user');
    if (identity.user.id !== actor.id || identity.user.login !== actor.login) throw changed();
    const { data } = await this.adapter.request<{ id: number; name: string }>('/api/v1/orgs/' + encodeURIComponent(org), identity);
    if (data.id !== id || data.name !== org) throw changed();
    const permission = (await this.adapter.request<{ is_owner: boolean }>(`/api/v1/users/${encodeURIComponent(actor.login)}/orgs/${encodeURIComponent(org)}/permissions`, identity)).data;
    if (permission?.is_owner !== true) throw new PortalError(403, 'ORGANIZATION_OWNER_REQUIRED', '转入组织需要当前账号为该组织所有者。');
    const final = await current(); requireManagementGrant(final, 'write:user');
    if (final.user.id !== actor.id || final.user.login !== actor.login) throw changed(); return final;
  }
  private async verifyOrganizationTransfer(id: number, v: Record<string, any>, current: Current, actor: { id: number; login: string }) {
    const identity = await this.organizationOwner(current, actor, v.organization, v.organizationId), repo = await this.read(identity, id);
    if (repo.owner.id !== v.organizationId || repo.owner.login !== v.organization || repo.name !== v.name || repo.private !== v.expectedPrivate || repo.archived || repo.repo_transfer || repo.permissions?.admin !== true || this.store.blocked(id)) throw changed();
    await this.organizationOwner(current, actor, v.organization, v.organizationId); return id;
  }
  async transferOrganization(id: number, raw: unknown, current: Current) {
    if (!this.config.organizationTransferEnabled) throw new PortalError(503, 'ORGANIZATION_TRANSFER_DISABLED', '当前环境未开放个人仓库转入组织。');
    const v = input(raw, ['operationId', 'owner', 'name', 'organization', 'organizationId', 'expectedPrivate', 'confirm']); lifecycleName(v.organization);
    if (!Number.isSafeInteger(v.organizationId) || v.organizationId < 1 || typeof v.expectedPrivate !== 'boolean') throw lifecycleInvalid();
    const ctx = await this.context(current, id, v as any); this.ordinary(id, ctx.repo);
    const before = async () => {
      const c = await ctx.check(); this.ordinary(id, c.repo); if (c.repo.private !== v.expectedPrivate) throw changed();
      await this.organizationOwner(current, ctx.actor, v.organization, v.organizationId);
      try { await this.adapter.request(`/api/v1/repos/${encodeURIComponent(v.organization)}/${encodeURIComponent(v.name)}`, c.identity); }
      catch (error) { if (error instanceof PortalError && error.status === 404) { await this.organizationOwner(current, ctx.actor, v.organization, v.organizationId); const latest = await ctx.check(); this.ordinary(id, latest.repo); if (latest.repo.private !== v.expectedPrivate) throw changed(); return; } throw error; }
      throw changed();
    };
    return this.run('transfer-organization', v, ctx.actor.id, `repo:${id}`, id, before,
      async () => { await this.send(ctx.identity, path(ctx.repo) + '/transfer', 'POST', { new_owner: v.organization }); return id; },
      () => this.verifyOrganizationTransfer(id, v, current, ctx.actor));
  }
  async decide(id: number, decision: 'accept' | 'reject', raw: unknown, current: Current) {
    const v = input(raw, ['operationId', 'owner', 'name', 'recipientId', 'confirm']);
    if (!Number.isSafeInteger(v.recipientId) || v.recipientId < 1) throw lifecycleInvalid();
    if (this.store.blocked(id)) throw missing();
    const ctx = await this.context(current, id, v as any, 'recipient');
    const before = async () => { const c = await ctx.check(); if (c.repo.repo_transfer?.recipient.id !== v.recipientId) throw changed(); };
    const verify = async () => {
      const identity = await current(); if (identity.user.id !== ctx.actor.id || identity.user.login !== ctx.actor.login) throw changed();
      // Rejection can remove the recipient's private-repository access. Native response is validated by write instead.
      if (decision === 'accept') { const repo = await this.read(identity, id); if (repo.owner.id !== ctx.actor.id || repo.name !== v.name || repo.repo_transfer) throw changed(); }
      return id;
    };
    return this.run(decision, v, ctx.actor.id, `repo:${id}`, id, before, async () => {
      const result = await this.send(ctx.identity, path(ctx.repo) + `/transfer/${decision}`, 'POST');
      if (result?.id !== id || result.name !== v.name || result.repo_transfer || (decision === 'accept' ? result.owner?.id !== ctx.actor.id : result.owner?.id !== ctx.repo.owner.id)) throw bad();
      return id;
    }, verify);
  }
  async recycle(id: number, raw: unknown, current: Current) {
    const v = input(raw, ['operationId', 'owner', 'name', 'expectedArchived', 'confirm']);
    if (typeof v.expectedArchived !== 'boolean') throw lifecycleInvalid();
    if (this.store.blocked(id)) throw changed();
    const ctx = await this.context(current, id, v as any);
    const entry: BinRecord = { repositoryId: id, ownerId: ctx.actor.id, owner: v.owner, originalName: v.name, storedName: `portal-deleted-${id}-${v.operationId.slice(0, 8)}`, version: v.operationId, originalArchived: v.expectedArchived, deletedAt: new Date().toISOString(), recovery: 'retained-native-repository', active: true };
    const before = async () => { const c = await ctx.check(); if (c.repo.archived !== v.expectedArchived || c.repo.repo_transfer || this.store.blocked(id)) throw changed(); await this.destination(c.identity, entry.storedName); };
    const verify = async () => { const identity = await current(); if (identity.user.id !== ctx.actor.id) throw changed(); await this.retained(entry, identity); return id; };
    return this.run('recycle', v, ctx.actor.id, `repo:${id}`, id, before, async () => { await this.send(ctx.identity, path(ctx.repo), 'PATCH', { name: entry.storedName, private: true, archived: true }); return id; }, verify, () => this.store.putBin(entry));
  }
  private async retained(entry: BinRecord, identity: Identity) {
    const repo = await this.read(identity, entry.repositoryId);
    if (!entry.active || entry.ownerId !== identity.user.id || repo.owner.id !== entry.ownerId || repo.owner.login !== entry.owner || repo.name !== entry.storedName || !repo.private || !repo.archived || repo.permissions?.admin !== true || repo.repo_transfer) throw changed();
    return repo;
  }
  async bin(current: Current, page: number) {
    const identity = await current(), entries = this.store.bins(identity.user.id, page), items: RepositoryRecycleEntry[] = [];
    for (const entry of entries.slice(0, 20)) {
      try { await this.retained(entry, identity); items.push(publicBin(entry)); }
      catch (error) { if (!(error instanceof PortalError) || ![403, 404, 409].includes(error.status)) throw error; }
    }
    const final = await current(); if (identity.user.id !== final.user.id || identity.user.login !== final.user.login) throw changed();
    return { items, hasMore: entries.length > 20, page };
  }
  async recover(id: number, kind: 'restore' | 'purge', raw: unknown, current: Current) {
    const v = input(raw, ['operationId', 'owner', 'name', 'version', kind === 'restore' ? 'restoreName' : 'permanentlyDelete', 'confirm']);
    operationId(v.version);
    if (kind === 'restore') lifecycleName(v.restoreName); else if (v.permanentlyDelete !== true) throw lifecycleInvalid();
    const identity = await current(), entry = this.store.bin(id);
    if (!entry || !entry.active || entry.ownerId !== identity.user.id) throw missing();
    if (v.owner !== entry.owner || v.name !== entry.originalName || v.version !== entry.version) throw changed();
    const repo = await this.retained(entry, identity), actor = { ...identity.user };
    const before = async () => { const c = await current(); if (c.user.id !== actor.id || c.user.login !== actor.login || this.store.bin(id)?.version !== v.version) throw changed(); await this.retained(entry, c); if (kind === 'restore') await this.destination(c, v.restoreName); };
    const verify = async () => {
      const c = await current(); if (c.user.id !== actor.id || c.user.login !== actor.login) throw changed();
      if (kind === 'restore') {
        const restored = await this.read(c, id);
        if (restored.owner.id !== actor.id || restored.name !== v.restoreName || !restored.private || restored.archived !== entry.originalArchived || restored.permissions?.admin !== true) throw changed();
      }
      // A 404/403 alone is NOT proof of physical deletion. Purge additionally requires the successful native204.
      else { try { await this.read(c, id); } catch (error) { if (error instanceof PortalError && error.status === 404) { this.store.putBin({ ...entry, active: false }); return id; } throw error; } throw changed(); }
      this.store.putBin({ ...entry, active: false }); return id;
    };
    return this.run(kind, v, actor.id, `repo:${id}`, id, before, async () => {
      if (kind === 'restore') await this.send(identity, path(repo), 'PATCH', { name: v.restoreName, private: true, archived: entry.originalArchived });
      else {
        const result = await this.adapter.request(path(repo), identity, { method: 'DELETE' });
        if (result.status !== 204) throw bad();
      }
      return id;
    }, verify);
  }
  async reconcile(id: string, current: Current) {
    const record = this.store.get(operationId(id)), identity = await current();
    if (!record || record.actor !== identity.user.id) throw missing();
    if (!['pending', 'uncertain'].includes(record.state)) return projection(record);
    const v = JSON.parse(record.input);
    let repoId = record.repositoryId;
    // Reconciliation never sends a native write, retries a command or interprets absence as a successful purge.
    if (record.kind === 'purge' || record.kind === 'reject') throw unknown();
    if (record.kind === 'import' || record.kind === 'generate') repoId = await this.created(current, identity.user, v, repoId);
    else {
      if (!repoId) throw bad();
      const repo = await this.read(identity, repoId), entry = this.store.bin(repoId);
      if (record.kind === 'recycle') { if (!entry || entry.version !== v.operationId) throw changed(); await this.retained(entry, identity); }
      else if (record.kind === 'restore') {
        if (!entry || entry.version !== v.version || entry.ownerId !== identity.user.id || repo.owner.id !== identity.user.id || repo.name !== v.restoreName || !repo.private || repo.archived !== entry.originalArchived) throw changed();
        this.store.putBin({ ...entry, active: false });
      } else if (record.kind === 'template') { if (repo.owner.id !== identity.user.id || repo.owner.login !== v.owner || repo.name !== v.name || repo.template !== v.template || repo.permissions?.admin !== true) throw changed(); }
      else if (record.kind === 'transfer') { if (repo.owner.id !== identity.user.id || repo.name !== v.name || repo.repo_transfer?.recipient.id !== v.newOwnerId || repo.repo_transfer?.recipient.login !== v.newOwner) throw changed(); }
      else if (record.kind === 'accept') { if (repo.owner.id !== identity.user.id || repo.name !== v.name || repo.repo_transfer) throw changed(); }
      else if (record.kind === 'transfer-organization') await this.verifyOrganizationTransfer(repoId, v, current, identity.user);
    }
    const final = await current(); if (final.user.id !== identity.user.id || final.user.login !== identity.user.login) throw changed();
    this.audit(`repository.${record.kind}.reconciled`, repoId ?? 0, identity.user.id, JSON.stringify({ operationId: id }));
    this.store.state(id, 'completed', repoId); return projection(this.store.get(id)!);
  }
}
