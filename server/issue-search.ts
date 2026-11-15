import { createHash } from 'node:crypto';
import type { IssueSearchHit, IssueSearchPage, PullSearchHit, PullSearchPage } from '../shared/issue-search';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { MetadataContext, metadataNumber, type MetadataAccess } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { filterKeys, searchFilters, searchFilterActor, verifySearchFilters } from './discussion-search-filters';

export const searchInvalid = () => new PortalError(400, 'INVALID_ISSUE_SEARCH', '请仅提供有效的关键词、状态和页码。');
const bad = () => new PortalError(502, 'INVALID_ISSUE_SEARCH_RESPONSE', '代码服务未返回完整有效的搜索结果。');
const changed = () => new PortalError(409, 'ISSUE_SEARCH_CHANGED', '搜索结果、项目或身份已变化，请重新读取。');
const key = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
function actor(i: Identity) { requireManagementGrant(i, 'write:user'); return key([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
function text(v: unknown, max: number) {
  if (typeof v !== 'string' || !v || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || /[\x00-\x1f\x7f-\x9f]/.test(v)) throw bad(); return v;
}
export function issueSearchQuery(raw: unknown, filtersEnabled = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw searchInvalid();
  const q = raw as Record<string, unknown>;
  if (Object.keys(q).some(k => !['q', 'state', 'page', ...(filtersEnabled ? filterKeys : [])].includes(k)) || typeof q.q !== 'string' || !q.q.trim() || Buffer.byteLength(q.q) > 200 || Buffer.from(q.q).toString('utf8') !== q.q || /[\x00-\x1f\x7f-\x9f]/.test(q.q) || q.state !== undefined && (typeof q.state !== 'string' || !['open','closed','all'].includes(q.state)) || q.page !== undefined && (typeof q.page !== 'string' || !/^[1-9][0-9]{0,4}$/.test(q.page) || Number(q.page) > 10000)) throw searchInvalid();
  const filters = filtersEnabled ? searchFilters(q) : undefined;
  return { q: q.q.trim(), state: (q.state || 'open') as 'open' | 'closed' | 'all', page: q.page === undefined ? 1 : Number(q.page), ...(filters ? { filters } : {}) };
}
function summary(raw: any, pulls = false): IssueSearchHit | PullSearchHit {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !raw.repository || typeof raw.repository !== 'object' || Array.isArray(raw.repository)) throw bad();
  if (pulls ? !raw.pull_request || typeof raw.pull_request !== 'object' || Array.isArray(raw.pull_request) || typeof raw.pull_request.merged !== 'boolean' || raw.pull_request.merged && raw.state !== 'closed' : raw.pull_request !== undefined && raw.pull_request !== null) throw bad();
  const owner = text(raw.repository.owner, 100), name = text(raw.repository.name, 255), updatedAt = text(raw.updated_at, 100);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(owner) || /[\\/#?]/.test(name) || ['.', '..'].includes(name) || !['open','closed'].includes(raw.state) || !Number.isFinite(Date.parse(updatedAt))) throw bad();
  const hit: IssueSearchHit = { repository: { id: metadataNumber(raw.repository.id), owner, name }, id: metadataNumber(raw.id), number: metadataNumber(raw.number), title: text(raw.title, 1024), state: raw.state, updatedAt };
  return pulls ? { ...hit, merged: raw.pull_request.merged } : hit;
}
async function searchHits(adapter: GiteaAdapter, query: ReturnType<typeof issueSearchQuery>, current: () => Promise<Identity>, access: MetadataAccess, pulls: boolean) {
  const initial = await current(), identityKey = actor(initial), contexts = new Map<number, MetadataContext>();
  if (query.filters) searchFilterActor(initial);
  // Native created=true overrides created_by rather than intersecting it.
  if (query.filters?.created === 'true' && query.filters.created_by && query.filters.created_by.toLowerCase() !== initial.user.login.toLowerCase()) throw searchInvalid();
  const refresh = async () => { const i = await current(); if (actor(i) !== identityKey) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。'); return i; };
  const read = async (path: string, identity: Identity) => {
    if (!pulls && !query.filters) return adapter.request<unknown>(path, identity);
    const r = await adapter.request<Uint8Array>(path, identity, {}, 'bytes'), bytes = Buffer.from(r.data), body = bytes.toString('utf8');
    if (r.status !== 200 || !Buffer.from(body).equals(bytes)) throw bad();
    try { return { ...r, data: JSON.parse(body) as unknown }; } catch { throw bad(); }
  };
  const window = async () => {
    const identity = await refresh(), params = new URLSearchParams({ q: query.q, type: pulls ? 'pulls' : 'issues', state: query.state, page: String(query.page), limit: '20', ...query.filters });
    const r = await read('/api/v1/repos/issues/search?' + params, identity);
    if (r.status !== 200 || !Array.isArray(r.data) || r.data.length > 20) throw bad();
    const rows = r.data.map(raw => { const hit = summary(raw, pulls); if (query.filters) verifySearchFilters(raw, query.filters, identity); return hit; });
    if (new Set(rows.map(r => r.id)).size !== rows.length || new Set(rows.map(r => r.repository.id + ':' + r.number)).size !== rows.length || rows.some(r => query.state !== 'all' && r.state !== query.state)) throw bad();
    return rows;
  };
  const context = async (hit: IssueSearchHit) => {
    await refresh(); let c = contexts.get(hit.repository.id);
    if (!c) { c = await MetadataContext.open(adapter, hit.repository.id, access, () => {}, false); contexts.set(hit.repository.id, c); }
    const { identity, repo } = await c.refresh();
    if (query.filters && actor(c.identity) !== identityKey) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
    if (actor(identity) !== identityKey) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
    const unit = pulls ? repo.pullsEnabled : repo.issuesEnabled;
    if (unit === false) throw new PortalError(422, pulls ? 'PULL_UNIT_DISABLED' : 'ISSUE_UNIT_DISABLED', '搜索结果包含未开启对应讨论单元的项目，请重新搜索或检查原生设置。');
    if (unit !== true || typeof repo.archived !== 'boolean') throw bad();
    if (repo.owner !== hit.repository.owner || repo.name !== hit.repository.name) throw changed(); return c;
  };
  const before = await window(), fingerprint = key(before);
  const details = async () => {
    for (const hit of before) {
      const c = await context(hit), raw = pulls || query.filters ? (await read(c.root + '/issues/' + hit.number, c.identity)).data : await c.read('/issues/' + hit.number), actual = summary(raw, pulls);
      if (query.filters) verifySearchFilters(raw, query.filters, c.identity);
      if (key(actual) !== key(hit)) throw changed();
    }
  };
  await details(); if (key(await window()) !== fingerprint) throw changed();
  await details(); if (key(await window()) !== fingerprint) throw changed();
  // Revalidate earlier repositories after the final upstream search, not just during each hit read.
  for (const hit of before) await context(hit); await refresh();
  return before;
}
export async function searchIssues(adapter: GiteaAdapter, query: ReturnType<typeof issueSearchQuery>, current: () => Promise<Identity>, access: MetadataAccess): Promise<IssueSearchPage> {
  const issues = await searchHits(adapter, query, current, access, false); return { issues, page: query.page, hasMore: issues.length === 20, nonAtomic: true };
}
export async function searchPulls(adapter: GiteaAdapter, query: ReturnType<typeof issueSearchQuery>, current: () => Promise<Identity>, access: MetadataAccess): Promise<PullSearchPage> {
  const pulls = await searchHits(adapter, query, current, access, true) as PullSearchHit[]; return { pulls, page: query.page, hasMore: pulls.length === 20, nonAtomic: true };
}
