import type { PageResult, PersonalOrganization, PersonalTeam } from '../shared/contracts';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';

export function organizationReadFlag(env: NodeJS.ProcessEnv) {
  if (env.WEB_ORGANIZATION_READ_ENABLED === undefined) return false;
  if (!['true', 'false'].includes(env.WEB_ORGANIZATION_READ_ENABLED)) throw new Error('WEB_ORGANIZATION_READ_ENABLED must be true or false');
  return env.WEB_ORGANIZATION_READ_ENABLED === 'true';
}
const bad = () => new PortalError(502, 'INVALID_ORGANIZATION_RESPONSE', '组织服务返回了无法验证的数据。');
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const text = (s: unknown, max: number, empty = false): s is string => typeof s === 'string' && (empty || !!s) && Buffer.byteLength(s) <= max && Buffer.from(s).toString('utf8') === s && !/[\x00-\x1f\x7f-\x9f]/.test(s);
function organization(row: any): PersonalOrganization {
  if (!row || !positive(row.id) || !text(row.name, 100) || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(row.name) || !text(row.full_name, 4096, true)) throw bad();
  return { id: row.id, login: row.name, name: row.full_name };
}
function pageNumber(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => k !== 'page')) throw new PortalError(400, 'INVALID_ORGANIZATION_REQUEST', '组织清单请求参数无效。');
  const { page = '1' } = raw as Record<string, unknown>;
  if (typeof page !== 'string' || !/^[1-9]\d*$/.test(page) || Number(page) > 10000) throw new PortalError(400, 'INVALID_ORGANIZATION_REQUEST', '组织清单请求参数无效。');
  return Number(page);
}
function actorKey(identity: Identity) {
  if (!positive(identity.user.id) || !text(identity.user.login, 100)) throw bad();
  return JSON.stringify([identity.user.id, identity.user.login]);
}
export class OrganizationContext {
  static async list(adapter: GiteaAdapter, current: () => Promise<Identity>, kind: 'orgs' | 'teams', raw: unknown): Promise<PageResult<PersonalOrganization | PersonalTeam>> {
    const page = pageNumber(raw), first = await current(), actor = actorKey(first);
    const check = async () => { const identity = await current(); if (actorKey(identity) !== actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份已变化，请重新登录。'); return identity; };
    const read = async (identity: Identity) => {
      // Only native current-user membership lists; never organization-wide search or response URLs.
      const r = await adapter.request<Uint8Array>(`/api/v1/user/${kind}?page=${page}&limit=20`, identity, {}, 'bytes'); if (r.status !== 200) throw bad();
      const bytes = Buffer.from(r.data), decoded = bytes.toString('utf8'); if (!Buffer.from(decoded).equals(bytes)) throw bad();
      let rows: any; try { rows = JSON.parse(decoded); } catch { throw bad(); }
      if (!Array.isArray(rows)) throw bad();
      if (rows.length > 20) throw new PortalError(413, 'ORGANIZATION_TOO_LARGE', '组织清单超出限制，未返回部分数据。');
      const projected = rows.map((row: any) => {
        if (kind === 'orgs') { const item = organization(row); return { item, key: JSON.stringify(item) }; }
        if (!row || !positive(row.id) || !text(row.name, 255)) throw bad();
        const org = organization(row.organization), item: PersonalTeam = { id: row.id, orgId: org.id, name: row.name };
        return { item, key: JSON.stringify([item, org]) };
      });
      if (new Set(projected.map(r => r.item.id)).size !== projected.length) throw bad();
      return projected;
    };
    const before = await read(first), after = await read(await check());
    if (JSON.stringify(before.map(r => r.key).sort()) !== JSON.stringify(after.map(r => r.key).sort())) throw new PortalError(409, 'ORGANIZATION_CONTEXT_CHANGED', '组织或团队资格已变化，请刷新后核对。');
    await check(); return { items: before.map(r => r.item), page, hasMore: before.length === 20 };
  }
}
