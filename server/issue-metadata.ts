import type { BoundedList, Repository, User } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';

export const metadataInvalid = () => new PortalError(400, 'INVALID_ISSUE_METADATA', '元数据请求格式无效，请检查字段、编号和容量限制。');
export const metadataBad = () => new PortalError(502, 'INVALID_METADATA_RESPONSE', '代码服务未返回完整有效的元数据。');
export const metadataLimit = () => new PortalError(413, 'METADATA_LIMIT', '元数据超过门户容量上限，不会返回截断集合。');
const uncertain = () => new PortalError(409, 'METADATA_WRITE_UNCERTAIN', '写入结果无法确认，可能已经执行；请重新读取核对，不要盲目重试。');
export function metadataFlag(env: NodeJS.ProcessEnv, key: string) {
  if (env[key] !== undefined && !['true', 'false'].includes(env[key]!)) throw new Error(`${key} must be true or false`);
  return env[key] === 'true';
}
export function metadataId(raw: unknown): number {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw metadataInvalid(); return Number(raw);
}
export function metadataBodyId(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw <= 0) throw metadataInvalid(); return raw;
}
export function metadataInput(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !keys.includes(k))) throw metadataInvalid(); return raw as Record<string, unknown>;
}
export function metadataPage(raw: unknown, extra: string[] = []): number {
  const q = metadataInput(raw, ['page', ...extra]), page = q.page === undefined ? 1 : metadataId(q.page); if (page > 10000) throw metadataInvalid(); return page;
}
export function metadataText(raw: unknown, bytes: number, empty = false) {
  if (typeof raw !== 'string') throw metadataInvalid(); const value = raw.trim();
  if ((!empty && !value) || Buffer.byteLength(value) > bytes || /[\x00-\x1f\x7f]/.test(value) || Buffer.from(value).toString('utf8') !== value) throw metadataInvalid(); return value;
}
export function metadataString(raw: unknown, bytes = 16384): string {
  if (typeof raw !== 'string' || raw.includes('\0')) throw metadataBad(); if (Buffer.byteLength(raw) > bytes) throw metadataLimit(); return raw;
}
export function metadataNumber(raw: unknown, zero = false): number {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < (zero ? 0 : 1)) throw metadataBad(); return raw;
}
export function metadataRows<T extends { id: number }>(raw: unknown, max: number, parse: (v: any) => T): T[] {
  if (!Array.isArray(raw)) throw metadataBad(); if (raw.length > max) throw metadataLimit();
  const rows = raw.map(v => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw metadataBad(); return parse(v); });
  if (new Set(rows.map(r => r.id)).size !== rows.length) throw metadataBad(); return rows;
}
export const metadataBounded = <T>(items: T[]): BoundedList<T> => ({ items, complete: true });
export function metadataUsers(raw: unknown, max: number): User[] {
  const rows = metadataRows(raw, max, v => {
    const id = metadataNumber(v.id), login = metadataString(v.login, 100);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(login)) throw metadataBad();
    const name = v.full_name === undefined ? login : metadataString(v.full_name, 1000) || login; return { id, login, name };
  });
  if (new Set(rows.map(r => r.login.toLowerCase())).size !== rows.length) throw metadataBad(); return rows;
}
export function metadataIssue(raw: any, number: number) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.number !== number) throw metadataBad();
  if (raw.pull_request !== undefined && raw.pull_request !== null) throw missing(); return raw;
}
export function metadataPreserved(before: Array<{ id: number }>, after: Array<{ id: number }>, id: number, add: boolean) {
  const expected = new Set(before.map(r => r.id)); if (add) expected.add(id); else expected.delete(id);
  if (after.length !== expected.size || after.some(r => !expected.has(r.id))) throw metadataBad();
}
export type MetadataAccess = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type MetadataAudit = (event: string, repo: number, actor: number, detail: string) => void;
export class MetadataContext {
  readonly root: string;
  private readonly actor: { id: number; login: string };
  private readonly snapshot: string;
  private constructor(readonly adapter: GiteaAdapter, readonly id: number, readonly identity: Identity, repo: Repository, private access: MetadataAccess, private audit: MetadataAudit, readonly templateProjection = false) {
    this.root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
    this.actor = { id: identity.user.id, login: identity.user.login }; this.snapshot = this.repoKey(repo);
  }
  private repoKey(repo: Repository) { return JSON.stringify([repo.id, repo.ownerId, repo.owner, repo.name, repo.visibility, repo.archived]); }
  private static check(repo: Repository, id: number, write: boolean) {
    if (repo.id !== id || !repo.permissions.read) throw metadataBad();
    metadataNumber(repo.ownerId);
    if (typeof repo.owner !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(repo.owner) || typeof repo.name !== 'string' || !repo.name || Buffer.byteLength(repo.name) > 255 || Buffer.from(repo.name).toString('utf8') !== repo.name || /[\\/\x00-\x1f\x7f?#]/.test(repo.name) || ['.', '..'].includes(repo.name) || !['private', 'campus'].includes(repo.visibility)) throw metadataBad();
    if (write) {
      if (!repo.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要项目写入权限。');
      if (repo.archived === true) throw new PortalError(409, 'REPO_ARCHIVED', '归档项目不允许修改元数据。');
      if (repo.archived !== false) throw metadataBad();
    }
  }
  static async open(adapter: GiteaAdapter, id: number, access: MetadataAccess, audit: MetadataAudit, write: boolean, options: { templateProjection?: boolean } = {}) {
    const { identity, repo } = await access(id); this.check(repo, id, write); return new MetadataContext(adapter, id, identity, repo, access, audit, options.templateProjection === true);
  }
  async refresh(write = false) {
    const { identity, repo } = await this.access(this.id); MetadataContext.check(repo, this.id, write);
    if (identity.user.id !== this.actor.id || identity.user.login !== this.actor.login) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份已变化，请重新登录。');
    if (this.repoKey(repo) !== this.snapshot) throw new PortalError(409, 'METADATA_CONTEXT_CHANGED', '项目身份或状态已变化，请刷新。');
    return { identity, repo };
  }
  async read(suffix: string): Promise<any> { const r = await this.adapter.request<any>(this.root + suffix, this.identity); if (r.status !== 200) throw metadataBad(); return r.data; }
  async issue(number: number) { return metadataIssue(await this.read(`/issues/${number}`), number); }
  async finish<T>(value: T): Promise<T> { await this.refresh(); return value; }
  recordWrite(event: string, detail: string) { this.audit(event, this.id, this.actor.id, detail); }
  async write<T>(suffix: string, method: string, body: unknown, expectedStatus: number, verify: (raw: any) => T | Promise<T>, event: string, detail: string | ((value: T) => string)): Promise<T> {
    await this.refresh(true);
    let raw: any;
    try {
      const r = await this.adapter.request<any>(this.root + suffix, this.identity, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
      if (r.status !== expectedStatus) throw metadataBad(); raw = r.data;
    } catch (e) {
      if (e instanceof PortalError && [401, 404, 422, 503].includes(e.status)) throw e;
      throw uncertain();
    }
    try { const value = await verify(raw); await this.refresh(true); this.audit(event, this.id, this.actor.id, typeof detail === 'string' ? detail : detail(value)); return value; }
    catch { throw uncertain(); }
  }
}
