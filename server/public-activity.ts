import { PUBLIC_ACTIVITY_TYPES, type PublicActivityType, type PublicActivityWindow } from '../shared/public-activity';
import { missing, PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import type { MetadataAccess } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { socialLogin, socialPage } from './social';

const bad = () => new PortalError(502, 'INVALID_PUBLIC_ACTIVITY', '代码服务未返回完整有效的公开动态。');
const changed = () => new PortalError(409, 'PUBLIC_ACTIVITY_CHANGED', '动态、资料或仓库状态已变化，请重新读取。');
const expired = () => new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
const key = (v: unknown) => JSON.stringify(v);
function actorKey(i: Identity) { requireManagementGrant(i, 'write:user'); return key([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
function object(v: any) { if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(); return v; }
function id(v: unknown): number { if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1) throw bad(); return v; }
function bool(v: unknown): boolean { if (typeof v !== 'boolean') throw bad(); return v; }
function text(v: unknown, max: number, multiline = false): string {
  if (typeof v !== 'string' || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw bad(); return v;
}
function login(v: unknown): string { if (typeof v !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(v)) throw bad(); return v; }
function repository(v: any) {
  object(v); object(v.owner); const name = text(v.name, 255);
  if (!name || ['.', '..'].includes(name) || /[\\/?#]/.test(name)) throw bad();
  return { id: id(v.id), ownerId: id(v.owner.id), owner: login(v.owner.login), name, private: bool(v.private) };
}
function timestamp(v: unknown): string {
  if (typeof v !== 'string') throw bad();
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
  if (!m || Number(m[1]) < 1 || Number(m[2]) < 1 || Number(m[2]) > 12 || Number(m[3]) < 1 || Number(m[3]) > new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate() || !Number.isFinite(Date.parse(v))) throw bad();
  return new Date(v).toISOString();
}
type Unit = 'has_issues' | 'has_pull_requests' | 'has_releases' | 'has_code';
function unit(type: PublicActivityType): Unit | undefined {
  if (['create_issue', 'comment_issue', 'close_issue', 'reopen_issue'].includes(type)) return 'has_issues';
  if (['create_pull_request', 'merge_pull_request', 'close_pull_request', 'reopen_pull_request', 'approve_pull_request', 'reject_pull_request', 'comment_pull', 'pull_review_dismissed', 'pull_request_ready_for_review', 'auto_merge_pull_request'].includes(type)) return 'has_pull_requests';
  if (type === 'publish_release') return 'has_releases';
  if (['commit_repo', 'push_tag', 'delete_tag', 'delete_branch', 'mirror_sync_push', 'mirror_sync_create', 'mirror_sync_delete'].includes(type)) return 'has_code';
}

export async function publicActivity(adapter: GiteaAdapter, current: () => Promise<Identity>, access: MetadataAccess, requestedLogin: string, page: number): Promise<PublicActivityWindow> {
  socialLogin(requestedLogin); socialPage({ page: String(page) });
  const actor = actorKey(await current());
  const checkIdentity = (i: Identity) => { if (actorKey(i) !== actor) throw expired(); return i; };
  const check = async () => checkIdentity(await current());
  const read = async (path: string): Promise<any> => {
    const r = await adapter.request<Buffer>(path, await check(), {}, 'bytes'); await check();
    if (r.status !== 200 || !Buffer.isBuffer(r.data)) throw bad();
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.data)); } catch { throw bad(); }
  };
  const profile = async () => {
    const r = object(await read('/api/v1/users/' + encodeURIComponent(requestedLogin))), userId = id(r.id), userLogin = login(r.login);
    if (userLogin.toLowerCase() !== requestedLogin.toLowerCase() || !['User', 'Organization', 'Bot'].includes(r.type) || !['public', 'limited', 'private'].includes(r.visibility)) throw bad();
    if (r.type !== 'User' || r.visibility !== 'public') throw missing();
    const i = await check(); if (userId === i.user.id && userLogin !== i.user.login) throw bad();
    return { id: userId, login: userLogin, name: text(r.full_name, 1024) || userLogin, description: text(r.description, 16384, true) };
  };
  const source = await profile(), sourceKey = key(source);
  const sourceCheck = async () => { if (key(await profile()) !== sourceKey) throw changed(); };
  const window = async () => {
    await sourceCheck();
    const raw = await read(`/api/v1/users/${encodeURIComponent(source.login)}/activities/feeds?only-performed-by=true&page=${page}&limit=20`);
    if (!Array.isArray(raw)) throw bad();
    if (raw.length > 20) throw new PortalError(413, 'PUBLIC_ACTIVITY_LIMIT', '动态窗口超过容量上限。');
    const rows = raw.map(v => {
      object(v); object(v.act_user);
      if (id(v.user_id) !== source.id || id(v.act_user_id) !== source.id || id(v.act_user.id) !== source.id || login(v.act_user.login) !== source.login || v.act_user.type !== 'User') throw bad();
      const eventId = id(v.id), repoId = id(v.repo_id), isPrivate = bool(v.is_private), createdAt = timestamp(v.created);
      if (typeof v.op_type !== 'string') throw bad();
      if (!(PUBLIC_ACTIVITY_TYPES as readonly string[]).includes(v.op_type)) throw new PortalError(422, 'UNSUPPORTED_PUBLIC_ACTIVITY', '当前动态类型尚未支持。');
      const repo = v.repo === null ? null : repository(v.repo);
      if (repo && repo.id !== repoId) throw bad();
      return { id: eventId, type: v.op_type as PublicActivityType, createdAt, repoId, isPrivate, repo };
    });
    if (rows.some((r, n) => n > 0 && r.id >= rows[n - 1].id)) throw bad(); return rows;
  };
  const rows = await window(), windowKey = key(rows);
  const observe = async (includedOnly?: Set<number>) => {
    const repos = new Map<number, { key: string; value: ReturnType<typeof repository>; units: Partial<Record<Unit, boolean>> } | null>();
    for (const row of rows) {
      if (!row.repo || row.isPrivate || row.repo.private || includedOnly && !includedOnly.has(row.id)) continue;
      if (!repos.has(row.repoId)) {
        let observation = null;
        try {
          await check(); const authorized = await access(row.repoId); checkIdentity(authorized.identity); await check();
          const r = object(await read('/api/v1/repositories/' + row.repoId)), value = repository(r), archived = bool(r.archived), a = authorized.repo;
          if (value.id !== row.repoId || key([a.id, a.ownerId, a.owner, a.name, a.visibility, a.archived]) !== key([value.id, value.ownerId, value.owner, value.name, value.private ? 'private' : 'campus', archived]) || a.permissions.read !== true) throw changed();
          const units: Partial<Record<Unit, boolean>> = {};
          for (const candidate of rows.filter(v => v.repoId === row.repoId && v.repo && !v.isPrivate && !v.repo.private)) { const u = unit(candidate.type); if (u) units[u] = bool(r[u]); }
          observation = { key: key([value, archived, units]), value, units };
        } catch (e) { if (!(e instanceof PortalError && e.status === 404)) throw e; }
        repos.set(row.repoId, observation);
      }
      const now = repos.get(row.repoId);
      if (now && key([now.value.id, now.value.ownerId, now.value.owner, now.value.name]) !== key([row.repo.id, row.repo.ownerId, row.repo.owner, row.repo.name])) throw changed();
    }
    return rows.map(row => {
      const now = repos.get(row.repoId), u = unit(row.type);
      return !row.repo || row.isPrivate || row.repo.private || !now || now.value.private || u && !now.units[u] ? null : { id: row.id, type: row.type, createdAt: row.createdAt, repository: { id: now.value.id, owner: now.value.owner, name: now.value.name }, state: now.key };
    });
  };
  const a = await observe(); if (key(await window()) !== windowKey) throw changed();
  const b = await observe(); if (key(a) !== key(b) || key(await window()) !== windowKey) throw changed();
  const included = new Set(b.filter(v => v !== null).map(v => v.id)), final = await observe(included);
  if (b.some((v, n) => v !== null && key(v) !== key(final[n]))) throw changed();
  await sourceCheck(); await check();
  return { user: source, activities: b.filter(v => v !== null).map(({ state: _state, ...v }) => v), page, hasMore: rows.length === 20, windowComplete: b.every(v => v !== null), nonAtomic: true };
}
