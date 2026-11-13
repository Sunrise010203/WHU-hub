import { createHash } from 'node:crypto';
import type { RepositoryStar, SocialList, SocialUser, UserFollowing } from '../shared/social';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { MetadataContext, metadataFlag, metadataNumber, type MetadataAudit } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

export const socialInvalid = () => new PortalError(400, 'INVALID_SOCIAL_REQUEST', '仅接受指定目标、状态与明确确认。');
const bad = () => new PortalError(502, 'INVALID_SOCIAL_RESPONSE', '代码服务未返回完整有效的关系或资料。');
const changed = () => new PortalError(409, 'SOCIAL_CHANGED', '目标、身份或关系已变化，请重新读取核对。');
const uncertain = () => new PortalError(503, 'SOCIAL_WRITE_UNCERTAIN', '关系可能已改变，请只读核对，不要自动重试或反向恢复。');
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const actorKey = (i: Identity) => { requireManagementGrant(i, 'write:user'); return digest([i.user.id, i.user.login, i.accessToken]); };
export function socialFlags(env: NodeJS.ProcessEnv) {
  const read = metadataFlag(env, 'WEB_SOCIAL_ENABLED'), write = metadataFlag(env, 'WEB_SOCIAL_WRITE_ENABLED'), lists = metadataFlag(env, 'WEB_SOCIAL_LISTS_ENABLED');
  if (write && !read) throw Error('WEB_SOCIAL_WRITE_ENABLED requires WEB_SOCIAL_ENABLED=true');
  if (lists && !read) throw Error('WEB_SOCIAL_LISTS_ENABLED requires WEB_SOCIAL_ENABLED=true'); return { read, write, lists };
}
export function socialPage(raw: unknown): number {
  const v = socialObject(raw, ['page']).page;
  if (v === undefined) return 1;
  if (typeof v !== 'string' || !/^[1-9][0-9]{0,4}$/.test(v) || Number(v) > 10000) throw socialInvalid(); return Number(v);
}
export function socialObject(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !keys.includes(k))) throw socialInvalid(); return raw as Record<string, unknown>;
}
export function socialLogin(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(raw)) throw socialInvalid(); return raw;
}
function input(raw: unknown, field: string) {
  const v = socialObject(raw, ['expectedRevision', 'confirm', 'nonAtomic', field]);
  if (typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true || typeof v[field] !== 'boolean') throw socialInvalid();
  return { revision: v.expectedRevision, desired: v[field] as boolean };
}
function relation(r: { status: number; data: unknown }) {
  if (r.status === 204 && r.data === null) return true; if (r.status === 404) return false; throw bad();
}
function text(v: unknown, max: number, multiline = false): string {
  if (typeof v !== 'string' || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw bad(); return v;
}
function user(raw: any, login: string, actor: Identity, following: boolean) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad();
  const id = metadataNumber(raw.id);
  if (typeof raw.login !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(raw.login) || raw.login.toLowerCase() !== login.toLowerCase() || !['User', 'Organization', 'Bot'].includes(raw.type) || !['public', 'limited', 'private'].includes(raw.visibility)) throw bad();
  const self = id === actor.user.id;
  if (self && raw.login !== actor.user.login) throw bad();
  if (raw.type !== 'User' || (!self && raw.visibility !== 'public') || (following && self)) throw missing();
  const value: SocialUser = { id, login: raw.login, name: text(raw.full_name, 1024) || raw.login, description: text(raw.description, 16384, true) };
  return { value, key: digest([value, raw.visibility, raw.type]) };
}
function listIdentity(raw: any) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad();
  const id = metadataNumber(raw.id);
  if (typeof raw.login !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(raw.login) || !['User', 'Organization', 'Bot'].includes(raw.type) || !['public', 'limited', 'private'].includes(raw.visibility)) throw bad();
  return { id, login: raw.login as string, type: raw.type as string, visibility: raw.visibility as string };
}
// Internal full-enumeration proof; never included in the existing window HTTP response.
export interface SocialListObservation { members: Array<{ id: number; login: string }>; fingerprint: string }

export class SocialContext {
  private readonly actor: string;
  private constructor(readonly adapter: GiteaAdapter, readonly identity: Identity, private current: () => Promise<Identity>, private audit: MetadataAudit) { this.actor = actorKey(identity); }
  static async open(adapter: GiteaAdapter, current: () => Promise<Identity>, audit: MetadataAudit) { return new SocialContext(adapter, await current(), current, audit); }
  async refresh() { const identity = await this.current(); if (actorKey(identity) !== this.actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。'); return identity; }
  async target(login: string, following = false, publicOnly = false) {
    const identity = await this.refresh(), r = await this.adapter.request<any>('/api/v1/users/' + encodeURIComponent(login), identity); if (r.status !== 200) throw bad();
    const result = user(r.data, login, identity, following); if (publicOnly && r.data.visibility !== 'public') throw missing(); await this.refresh(); return result;
  }
  async profile(login: string): Promise<SocialUser> {
    const a = await this.target(login), b = await this.target(login); await this.refresh(); if (a.key !== b.key) throw changed(); return b.value;
  }
  async list(kind: 'following' | 'followers', page: number, observe?: (value: SocialListObservation) => void, source?: { value: SocialUser; key: string }): Promise<SocialList> {
    const window = async () => {
      if (source && (await this.target(source.value.login, true)).key !== source.key) throw changed();
      const identity = await this.refresh(), root = source ? '/api/v1/users/' + encodeURIComponent(source.value.login) : '/api/v1/user', r = await this.adapter.request<unknown>(`${root}/${kind}?page=${page}&limit=20`, identity);
      if (r.status !== 200 || !Array.isArray(r.data) || r.data.length > 20) throw bad();
      const rows = r.data.map(listIdentity);
      if (new Set(rows.map(r => r.id)).size !== rows.length || new Set(rows.map(r => r.login.toLowerCase())).size !== rows.length) throw bad(); return rows;
    };
    const before = await window(), key = digest(before);
    const profiles = async () => {
      const values: Array<SocialUser | null> = [], states: unknown[] = [];
      for (const candidate of before) {
        const identity = await this.refresh(), r = await this.adapter.readSocialListProfile(identity, candidate.login);
        if (r.status === 404) { states.push(null); values.push(null); continue; }
        if (r.status !== 200) throw bad();
        const current = listIdentity(r.data);
        states.push(current);
        if (current.id !== candidate.id || current.login !== candidate.login) throw changed();
        if (candidate.id === identity.user.id && candidate.login !== identity.user.login) throw changed();
        if (candidate.type !== 'User' || candidate.visibility !== 'public' || current.type !== 'User' || current.visibility !== 'public' || current.id === (source?.value.id ?? identity.user.id)) { values.push(null); continue; }
        values.push(user(r.data, candidate.login, identity, !source).value);
      }
      return { values, states };
    };
    const a = await profiles(); if (digest(await window()) !== key) throw changed();
    const b = await profiles(); if (digest(await window()) !== key || digest(a) !== digest(b)) throw changed(); await this.refresh();
    observe?.({ members: before.map(({ id, login }) => ({ id, login })), fingerprint: digest([before, b]) });
    return { users: b.values.filter((u): u is SocialUser => u !== null), page, hasMore: before.length === 20, windowComplete: b.values.every(u => u !== null), nonAtomic: true };
  }
  async following(login: string): Promise<UserFollowing> {
    const before = await this.target(login, true), a = relation(await this.adapter.readUserFollowing(this.identity, before.value.login)), b = relation(await this.adapter.readUserFollowing(this.identity, before.value.login)), after = await this.target(login, true); await this.refresh();
    if (before.key !== after.key || a !== b) throw changed();
    return { user: after.value, following: b, revision: digest([this.actor, after.key, b]), nonAtomic: true };
  }
  async changeFollowing(login: string, raw: unknown): Promise<UserFollowing> {
    const v = input(raw, 'following'), before = await this.following(login);
    if (before.revision !== v.revision) throw changed(); if (before.following === v.desired) throw new PortalError(409, 'SOCIAL_NO_CHANGE', '关系已处于此状态，未派发操作。');
    const latest = await this.following(login); await this.refresh(); if (latest.revision !== v.revision) throw changed();
    try {
      const r = await this.adapter.request('/api/v1/user/following/' + encodeURIComponent(before.user.login), this.identity, { method: v.desired ? 'PUT' : 'DELETE' }); if (r.status !== 204 || r.data !== null) throw bad();
      const after = await this.following(login); if (after.following !== v.desired || JSON.stringify(after.user) !== JSON.stringify(before.user)) throw bad(); await this.refresh();
      this.audit('social.following', 0, this.identity.user.id, `${after.user.id}:${v.desired}:non-atomic`); return after;
    } catch { throw uncertain(); }
  }
}

async function starSnapshot(c: MetadataContext, actor: string): Promise<RepositoryStar> {
  const access = async () => { const r = await c.refresh(); if (actorKey(r.identity) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。'); return r; };
  const before = await access(), a = relation(await c.adapter.readRepositoryStar(c.identity, before.repo)), b = relation(await c.adapter.readRepositoryStar(c.identity, before.repo)), after = await access();
  if (a !== b) throw changed(); const r = after.repo;
  return { repoId: c.id, starred: b, revision: digest([actor, r.id, r.ownerId, r.owner, r.name, r.visibility, r.archived, b]), nonAtomic: true };
}
export async function repositoryStar(c: MetadataContext) { return starSnapshot(c, actorKey(c.identity)); }
export async function changeRepositoryStar(c: MetadataContext, raw: unknown): Promise<RepositoryStar> {
  const actor = actorKey(c.identity), v = input(raw, 'starred'), before = await starSnapshot(c, actor);
  if (before.revision !== v.revision) throw changed(); if (before.starred === v.desired) throw new PortalError(409, 'SOCIAL_NO_CHANGE', '关系已处于此状态，未派发操作。');
  const latest = await starSnapshot(c, actor), { identity, repo } = await c.refresh(); if (actorKey(identity) !== actor || latest.revision !== v.revision) throw changed();
  try {
    const r = await c.adapter.request(`/api/v1/user/starred/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`, identity, { method: v.desired ? 'PUT' : 'DELETE' }); if (r.status !== 204 || r.data !== null) throw bad();
    const after = await starSnapshot(c, actor); if (after.starred !== v.desired) throw bad(); const final = await c.refresh(); if (actorKey(final.identity) !== actor) throw bad();
    c.recordWrite('social.star', `${v.desired}:non-atomic`); return after;
  } catch { throw uncertain(); }
}
