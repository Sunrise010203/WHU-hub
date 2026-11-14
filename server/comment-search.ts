import { createHash } from 'node:crypto';
import type { CommentSearchHit, CommentSearchResult } from '../shared/comment-search';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { MetadataContext, type MetadataAccess } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

const invalid = () => new PortalError(400, 'INVALID_COMMENT_SEARCH', '请提供有效的评论关键词、项目编号、类型和状态。');
const bad = () => new PortalError(502, 'INVALID_COMMENT_SEARCH_RESPONSE', '代码服务未返回完整有效的评论及归属讨论。');
const limit = () => new PortalError(413, 'COMMENT_SEARCH_LIMIT', '完整评论检索超过容量限制，不会返回截断结果。');
const changed = () => new PortalError(409, 'COMMENT_SEARCH_CHANGED', '评论、讨论或项目已变化，请重新读取。');
const session = () => new PortalError(401, 'SESSION_EXPIRED', '登录身份或授权已变化，请重新登录。');
const key = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
function actor(i: Identity) { requireManagementGrant(i, 'write:user'); return key([i.user.id, i.user.login, i.accessToken, [...i.oauthScopes!].sort()]); }
function id(v: unknown): number { if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) throw bad(); return v; }
function text(v: unknown, max: number, multiline = false): string {
  if (typeof v !== 'string') throw bad(); if (Buffer.byteLength(v) > max) throw limit();
  if (Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw bad(); return v;
}
function stamp(v: unknown) {
  const raw = text(v, 100), m = raw.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/);
  if (!m || !Number.isFinite(Date.parse(raw)) || !Number.isFinite(Date.parse(m[1]+'Z')) || new Date(m[1]+'Z').toISOString() !== m[1]+'.000Z' || m[2] !== 'Z' && (Number(m[2].slice(1,3)) > 23 || Number(m[2].slice(4)) > 59)) throw bad();
  return { raw, utc: new Date(raw).toISOString() };
}
export function commentSearchQuery(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid(); const q = raw as Record<string, unknown>;
  if (Object.keys(q).some(k => !['q','repos','kind','state'].includes(k)) || typeof q.q !== 'string' || !q.q.trim() || Buffer.byteLength(q.q) > 200 || Buffer.from(q.q).toString('utf8') !== q.q || /[\x00-\x1f\x7f-\x9f]/.test(q.q) || typeof q.repos !== 'string') throw invalid();
  const ids = q.repos.split(','); if (!ids.length || ids.length > 5 || ids.some(v => !/^[1-9]\d*$/.test(v) || !Number.isSafeInteger(Number(v))) || new Set(ids).size !== ids.length || q.kind !== undefined && !['issues','pulls','all'].includes(q.kind as string) || q.state !== undefined && !['open','closed','all'].includes(q.state as string)) throw invalid();
  return { q: q.q.trim(), repositories: ids.map(Number), kind: (q.kind || 'all') as 'issues'|'pulls'|'all', state: (q.state || 'all') as 'open'|'closed'|'all' };
}
function comment(c: MetadataContext, raw: any) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !raw.user || typeof raw.user !== 'object' || Array.isArray(raw.user)) throw bad();
  const numberId = id(raw.id), authorId = id(raw.user.id), login = text(raw.user.login, 100);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(login)) throw bad();
  if (typeof raw.issue_url !== 'string' || typeof raw.pull_request_url !== 'string' || Boolean(raw.issue_url) === Boolean(raw.pull_request_url)) throw bad();
  const kind = raw.issue_url ? 'issues' : 'pulls', prefix = c.adapter.config.giteaUrl + c.root.slice('/api/v1/repos'.length) + '/' + kind + '/', url = raw.issue_url || raw.pull_request_url;
  if (!url.startsWith(prefix)) throw bad(); const number = url.slice(prefix.length); if (!/^[1-9]\d*$/.test(number) || !Number.isSafeInteger(Number(number))) throw bad();
  const created = stamp(raw.created_at), updated = stamp(raw.updated_at);
  return { id: numberId, number: Number(number), kind: kind as 'issues'|'pulls', author: { id: authorId, login }, body: text(raw.body, 32768, true), createdAt: created.utc, updatedAt: updated.utc, nativeTimes: [created.raw, updated.raw] };
}
type NativeComment = ReturnType<typeof comment>;
function discussion(c: MetadataContext, repo: { owner: string; name: string }, row: NativeComment, raw: any): CommentSearchHit['discussion'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.number !== row.number || !raw.repository || raw.repository.id !== c.id || raw.repository.owner !== repo.owner || raw.repository.name !== repo.name || !['open','closed'].includes(raw.state)) throw bad();
  const pull = raw.pull_request !== null && raw.pull_request !== undefined;
  if (pull !== (row.kind === 'pulls') || pull && (typeof raw.pull_request !== 'object' || Array.isArray(raw.pull_request) || typeof raw.pull_request.merged !== 'boolean' || raw.pull_request.merged && raw.state !== 'closed')) throw bad();
  const title = text(raw.title, 1024); if (!title) throw bad();
  return { id: id(raw.id), number: row.number, kind: row.kind, title, state: raw.state, ...(pull ? { merged: raw.pull_request.merged } : {}) };
}

export async function searchComments(adapter: GiteaAdapter, query: ReturnType<typeof commentSearchQuery>, current: () => Promise<Identity>, access: MetadataAccess): Promise<CommentSearchResult> {
  const initial = await current(), identityKey = actor(initial), contexts: MetadataContext[] = [], repositories = new Map<number, { id: number; owner: string; name: string }>();
  const refresh = async () => { if (actor(initial) !== identityKey || actor(await current()) !== identityKey) throw session(); };
  const authority = async (c: MetadataContext) => {
    await refresh(); const { identity, repo } = await c.refresh();
    if (actor(c.identity) !== identityKey || actor(identity) !== identityKey) throw session();
    if (typeof repo.archived !== 'boolean') throw bad();
    for (const kind of query.kind === 'all' ? ['issues','pulls'] : [query.kind]) {
      const enabled = kind === 'issues' ? repo.issuesEnabled : repo.pullsEnabled;
      if (enabled === false) throw new PortalError(422, 'COMMENT_SEARCH_UNIT_DISABLED', '选定项目未开启检索类型的讨论单元。'); if (enabled !== true) throw bad();
    }
    return repo;
  };
  // Open every selected repository before reading any private comments, including zero-result searches.
  for (const repository of query.repositories) { const c = await MetadataContext.open(adapter, repository, access, () => {}, false), repo = await authority(c); contexts.push(c); repositories.set(repository, { id: repository, owner: repo.owner, name: repo.name }); }
  const read = async (c: MetadataContext, suffix: string) => {
    await authority(c); const r = await adapter.request<Uint8Array>(c.root + suffix, c.identity, {}, 'bytes'); await authority(c);
    if (r.status !== 200) throw bad(); const bytes = Buffer.from(r.data); if (bytes.length > 1048576) throw limit();
    const body = bytes.toString('utf8'); if (!Buffer.from(body).equals(bytes)) throw bad(); try { return JSON.parse(body); } catch { throw bad(); }
  };
  const catalog = async () => {
    const result: Array<{ c: MetadataContext; value: NativeComment }> = [], seen = new Set<number>();
    for (const c of contexts) {
      let ended = false;
      for (let page = 1; page <= 6; page++) {
        const rows = await read(c, '/issues/comments?' + new URLSearchParams({ page: String(page), limit: '20' }));
        if (!Array.isArray(rows) || rows.length > 20) throw bad();
        if (!rows.length) { ended = true; break; }
        for (const raw of rows) { const value = comment(c, raw); if (seen.has(value.id)) throw bad(); seen.add(value.id); result.push({ c, value }); if (result.length > 100) throw limit(); }
      }
      if (!ended) throw limit();
    }
    return result;
  };
  const selected = (v: NativeComment) => query.kind === 'all' || query.kind === v.kind;
  const catalogKey = (rows: Awaited<ReturnType<typeof catalog>>) => key(rows.map(r => [r.c.id, r.value]));
  const aliases = async (rows: Awaited<ReturnType<typeof catalog>>) => {
    const result = new Map<string, CommentSearchHit['discussion']>(), ids = new Set<number>();
    for (const { c, value } of rows) if (selected(value)) {
      const k = c.id+':'+value.number;
      if (result.has(k)) { if (result.get(k)!.kind !== value.kind) throw bad(); continue; }
      const item = discussion(c, repositories.get(c.id)!, value, await read(c, '/issues/' + value.number)); if (ids.has(item.id)) throw bad(); ids.add(item.id); result.set(k, item);
    }
    return result;
  };
  const observe = async () => {
    const rows = await catalog();
    for (const { c, value } of rows) if (selected(value) && key(comment(c, await read(c, '/issues/comments/' + value.id))) !== key(value)) throw changed();
    return { rows, discussions: await aliases(rows) };
  };
  const a = await observe(), b = await observe();
  if (catalogKey(a.rows) !== catalogKey(b.rows) || key([...a.discussions]) !== key([...b.discussions])) throw changed();
  const finalRows = await catalog(); if (catalogKey(finalRows) !== catalogKey(a.rows) || key([...await aliases(finalRows)]) !== key([...a.discussions])) throw changed();
  for (const c of contexts) await authority(c); await refresh();
  const comments: CommentSearchHit[] = [];
  for (const { c, value } of a.rows) if (selected(value)) {
    const discussion = a.discussions.get(c.id+':'+value.number)!;
    if ((query.state === 'all' || discussion.state === query.state) && value.body.includes(query.q)) comments.push({ repository: repositories.get(c.id)!, id: value.id, discussion, author: value.author, body: value.body, createdAt: value.createdAt, updatedAt: value.updatedAt });
  }
  comments.sort((a,b) => Date.parse(b.updatedAt)-Date.parse(a.updatedAt) || b.id-a.id);
  const result: CommentSearchResult = { comments, repositories: query.repositories, scannedComments: a.rows.length, complete: true, nonAtomic: true };
  if (Buffer.byteLength(JSON.stringify(result)) > 262144) throw limit(); return result;
}
