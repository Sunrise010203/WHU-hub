import { createHash } from 'node:crypto';
import type { IssueSearchHit, IssueSearchPage } from '../shared/issue-search';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { MetadataContext, metadataNumber, type MetadataAccess } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

export const searchInvalid = () => new PortalError(400, 'INVALID_ISSUE_SEARCH', '请仅提供有效的关键词、状态和页码。');
const bad = () => new PortalError(502, 'INVALID_ISSUE_SEARCH_RESPONSE', '代码服务未返回完整有效的搜索结果。');
const changed = () => new PortalError(409, 'ISSUE_SEARCH_CHANGED', '搜索结果、项目或身份已变化，请重新读取。');
const key = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
function actor(i: Identity) { requireManagementGrant(i, 'write:user'); return key([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
function text(v: unknown, max: number) {
  if (typeof v !== 'string' || !v || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || /[\x00-\x1f\x7f-\x9f]/.test(v)) throw bad(); return v;
}
export function issueSearchQuery(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw searchInvalid();
  const q = raw as Record<string, unknown>;
  if (Object.keys(q).some(k => !['q', 'state', 'page'].includes(k)) || typeof q.q !== 'string' || !q.q.trim() || Buffer.byteLength(q.q) > 200 || Buffer.from(q.q).toString('utf8') !== q.q || /[\x00-\x1f\x7f-\x9f]/.test(q.q) || q.state !== undefined && (typeof q.state !== 'string' || !['open','closed','all'].includes(q.state)) || q.page !== undefined && (typeof q.page !== 'string' || !/^[1-9][0-9]{0,4}$/.test(q.page) || Number(q.page) > 10000)) throw searchInvalid();
  return { q: q.q.trim(), state: (q.state || 'open') as 'open' | 'closed' | 'all', page: q.page === undefined ? 1 : Number(q.page) };
}
function summary(raw: any): IssueSearchHit {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.pull_request !== undefined && raw.pull_request !== null || !raw.repository || typeof raw.repository !== 'object' || Array.isArray(raw.repository)) throw bad();
  const owner = text(raw.repository.owner, 100), name = text(raw.repository.name, 255), updatedAt = text(raw.updated_at, 100);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(owner) || /[\\/#?]/.test(name) || ['.', '..'].includes(name) || !['open','closed'].includes(raw.state) || !Number.isFinite(Date.parse(updatedAt))) throw bad();
  return { repository: { id: metadataNumber(raw.repository.id), owner, name }, id: metadataNumber(raw.id), number: metadataNumber(raw.number), title: text(raw.title, 1024), state: raw.state, updatedAt };
}
export async function searchIssues(adapter: GiteaAdapter, query: ReturnType<typeof issueSearchQuery>, current: () => Promise<Identity>, access: MetadataAccess): Promise<IssueSearchPage> {
  const initial = await current(), identityKey = actor(initial), contexts = new Map<number, MetadataContext>();
  const refresh = async () => { const i = await current(); if (actor(i) !== identityKey) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。'); return i; };
  const window = async () => {
    const identity = await refresh(), params = new URLSearchParams({ q: query.q, type: 'issues', state: query.state, page: String(query.page), limit: '20' });
    const r = await adapter.request<unknown>('/api/v1/repos/issues/search?' + params, identity);
    if (r.status !== 200 || !Array.isArray(r.data) || r.data.length > 20) throw bad();
    const rows = r.data.map(summary);
    if (new Set(rows.map(r => r.id)).size !== rows.length || new Set(rows.map(r => r.repository.id + ':' + r.number)).size !== rows.length || rows.some(r => query.state !== 'all' && r.state !== query.state)) throw bad();
    return rows;
  };
  const context = async (hit: IssueSearchHit) => {
    await refresh(); let c = contexts.get(hit.repository.id);
    if (!c) { c = await MetadataContext.open(adapter, hit.repository.id, access, () => {}, false); contexts.set(hit.repository.id, c); }
    const { identity, repo } = await c.refresh();
    if (actor(identity) !== identityKey) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
    if (repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '搜索结果包含未开启Issue单元的项目，请重新搜索或检查原生设置。');
    if (repo.issuesEnabled !== true || typeof repo.archived !== 'boolean') throw bad();
    if (repo.owner !== hit.repository.owner || repo.name !== hit.repository.name) throw changed(); return c;
  };
  const before = await window(), fingerprint = key(before);
  const details = async () => {
    for (const hit of before) {
      const c = await context(hit), actual = summary(await c.read('/issues/' + hit.number));
      if (key(actual) !== key(hit)) throw changed();
    }
  };
  await details(); if (key(await window()) !== fingerprint) throw changed();
  await details(); if (key(await window()) !== fingerprint) throw changed();
  // Revalidate earlier repositories after the final upstream search, not just during each hit read.
  for (const hit of before) await context(hit); await refresh();
  return { issues: before, page: query.page, hasMore: before.length === 20, nonAtomic: true };
}
