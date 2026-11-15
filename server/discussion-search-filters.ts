import { PortalError, type Identity } from './domain';

export const filterKeys = ['owner', 'created_by', 'created', 'assigned', 'labels', 'milestones', 'since', 'before'] as const;
export type DiscussionSearchFilters = Partial<Record<typeof filterKeys[number], string>>;
const invalid = () => new PortalError(400, 'INVALID_ISSUE_SEARCH', '搜索筛选格式无效，请核对作者、分派、名称或UTC时间边界。');
const bad = () => new PortalError(502, 'INVALID_ISSUE_SEARCH_RESPONSE', '代码服务未返回完整有效的搜索筛选证明。');
const changed = () => new PortalError(409, 'ISSUE_SEARCH_CHANGED', '原生搜索未满足全部筛选，或当前结果已变化；不会返回放宽条件的结果。');
const login = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(v);
function stamp(v: unknown): v is string { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v.replace('Z', '.000Z'); }
function nativeTime(v: unknown) {
  if (typeof v !== 'string') throw bad();
  const match = v.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(Z|[+-]\d{2}:\d{2})$/);
  if (!match || !stamp(match[1] + 'Z') || match[2] !== 'Z' && (Number(match[2].slice(1, 3)) > 23 || Number(match[2].slice(4)) > 59) || !Number.isFinite(Date.parse(v))) throw bad();
  return Date.parse(v);
}
function nativeText(v: unknown, max: number) { if (typeof v !== 'string' || !v || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || /[\x00-\x1f\x7f-\x9f]/.test(v)) throw bad(); return v; }
function id(v: unknown) { if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) throw bad(); return v; }
export function searchFilters(raw: Record<string, unknown>): DiscussionSearchFilters | undefined {
  const result: DiscussionSearchFilters = {};
  for (const k of filterKeys) {
    const v = raw[k]; if (v === undefined) continue;
    if (typeof v !== 'string') throw invalid();
    if (k === 'owner' || k === 'created_by') { if (!login(v)) throw invalid(); }
    else if (k === 'created' || k === 'assigned') { if (!['true', 'false'].includes(v)) throw invalid(); }
    else if (k === 'since' || k === 'before') { if (!stamp(v)) throw invalid(); }
    else { const names = v.split(','); if (names.length > 5 || new Set(names).size !== names.length || names.some(n => !n || n.trim() !== n || Buffer.byteLength(n) > 100 || Buffer.from(n).toString('utf8') !== n || /[\x00-\x1f\x7f-\x9f]/.test(n))) throw invalid(); }
    result[k] = v;
  }
  if (result.since && result.before && result.since >= result.before) throw invalid();
  return Object.keys(result).length ? result : undefined;
}
export function searchFilterActor(identity: Identity) { id(identity.user.id); if (!login(identity.user.login)) throw bad(); }
export function verifySearchFilters(raw: any, filters: DiscussionSearchFilters, identity: Identity) {
  searchFilterActor(identity);
  if (filters.owner && raw.repository.owner.toLowerCase() !== filters.owner.toLowerCase()) throw changed();
  if (filters.created === 'true' || filters.created_by) {
    const u = raw.user; if (!u || typeof u !== 'object' || Array.isArray(u) || !login(u.login)) throw bad(); id(u.id);
    const selfId = u.id === identity.user.id, selfLogin = u.login.toLowerCase() === identity.user.login.toLowerCase();
    if (selfId !== selfLogin) throw bad();
    if (filters.created === 'true' && !selfId || filters.created_by && u.login.toLowerCase() !== filters.created_by.toLowerCase()) throw changed();
  }
  if (filters.assigned === 'true') {
    const users = raw.assignees === null ? [] : raw.assignees;
    if (!Array.isArray(users) || users.length > 100) throw bad();
    const ids = new Set<number>(), logins = new Set<string>(); let found = false;
    for (const u of users) {
      if (!u || typeof u !== 'object' || Array.isArray(u) || !login(u.login)) throw bad(); id(u.id);
      const folded = u.login.toLowerCase(); if (ids.has(u.id) || logins.has(folded)) throw bad(); ids.add(u.id); logins.add(folded);
      if ((u.id === identity.user.id) !== (folded === identity.user.login.toLowerCase())) throw bad(); if (u.id === identity.user.id) found = true;
    }
    if (!found) throw changed();
  }
  if (filters.labels) {
    if (!Array.isArray(raw.labels) || raw.labels.length > 100) throw bad(); const ids = new Set<number>(), names = new Set<string>();
    for (const l of raw.labels) { if (!l || typeof l !== 'object' || Array.isArray(l)) throw bad(); const key = id(l.id), name = nativeText(l.name, 1024); if (ids.has(key)) throw bad(); ids.add(key); names.add(name); }
    if (!filters.labels.split(',').some(n => names.has(n))) throw changed();
  }
  if (filters.milestones) {
    const m = raw.milestone;
    if (m === null) throw changed(); if (!m || typeof m !== 'object' || Array.isArray(m)) throw bad(); id(m.id);
    if (!filters.milestones.split(',').includes(nativeText(m.title, 2048))) throw changed();
  }
  if (filters.since || filters.before) {
    const time = nativeTime(raw.updated_at);
    if (filters.since && time < Date.parse(filters.since) || filters.before && time > Date.parse(filters.before)) throw changed();
  }
}
