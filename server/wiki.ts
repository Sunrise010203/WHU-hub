import { createHash } from 'node:crypto';
import type { WikiDeletion, WikiIndex, WikiPageContent, WikiPageSnapshot, WikiPageSummary, WikiPageHistory } from '../shared/wiki';
import { PortalError } from './domain';
import { MetadataContext, metadataFlag } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

export const wikiInvalid = () => new PortalError(400, 'INVALID_WIKI_REQUEST', 'Wiki参数无效，请核对名称、正文、版本及明确确认。');
const bad = () => new PortalError(502, 'INVALID_WIKI_RESPONSE', '代码服务未返回完整有效的Wiki数据。');
const limit = () => new PortalError(413, 'WIKI_LIMIT', 'Wiki超过门户读取预算，不返回部分清单或截断正文。');
const changed = () => new PortalError(409, 'WIKI_CHANGED', 'Wiki、身份或项目已变化，请重新读取核对。');
const uncertain = () => new PortalError(503, 'WIKI_WRITE_UNCERTAIN', 'Wiki可能已改变，请只读核对，不要自动重试或反向恢复。');
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function wikiFlags(env: NodeJS.ProcessEnv) {
  const read = metadataFlag(env, 'WEB_WIKI_ENABLED'), write = metadataFlag(env, 'WEB_WIKI_WRITE_ENABLED'), history = metadataFlag(env, 'WEB_WIKI_HISTORY_ENABLED'), unicodeRead = metadataFlag(env, 'WEB_WIKI_UNICODE_READ_ENABLED'), unicodeWrite = metadataFlag(env, 'WEB_WIKI_UNICODE_WRITE_ENABLED'); if (unicodeWrite && (!unicodeRead || !write)) throw Error('WEB_WIKI_UNICODE_WRITE_ENABLED requires Unicode read and Wiki write'); if (unicodeRead && !read) throw Error('WEB_WIKI_UNICODE_READ_ENABLED requires WEB_WIKI_ENABLED=true'); if (write && !read) throw Error('WEB_WIKI_WRITE_ENABLED requires WEB_WIKI_ENABLED=true'); if (history && !read) throw Error('WEB_WIKI_HISTORY_ENABLED requires WEB_WIKI_ENABLED=true'); return { read, write, history, unicodeRead, unicodeWrite };
}
export function wikiObject(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !keys.includes(k))) throw wikiInvalid(); return raw as Record<string, unknown>;
}
function supportedName(raw: unknown, unicodeRead: boolean): raw is string {
  return typeof raw === 'string' && (unicodeRead
    ? Buffer.byteLength(raw) <= 200 && Buffer.from(raw).toString('utf8') === raw && raw.normalize('NFC') === raw && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}._-]*$/u.test(raw)
    : /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(raw));
}
export function wikiName(raw: unknown, unicodeRead = false): string {
  if (!supportedName(raw, unicodeRead)) throw wikiInvalid(); return raw;
}
function readJson(raw: unknown): any {
  if (!(raw instanceof Uint8Array)) throw bad(); const bytes = Buffer.from(raw), value = bytes.toString('utf8'); if (!Buffer.from(value).equals(bytes)) throw bad();
  try { return JSON.parse(value); } catch { throw bad(); }
}
function text(raw: unknown, max: number, multiline = false): string {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > max || Buffer.from(raw).toString('utf8') !== raw || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(raw)) throw bad(); return raw;
}
function summary(raw: any, unicodeRead = false): WikiPageSummary {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad();
  const unsupported = () => new PortalError(422, 'UNSUPPORTED_WIKI_NAME', '清单含当前门户不支持的Wiki名称，未返回部分结果。');
  let name = raw.sub_url;
  if (unicodeRead) {
    if (typeof name !== 'string') throw unsupported();
    try { name = decodeURIComponent(name); } catch { throw unsupported(); }
    if (encodeURIComponent(name) !== raw.sub_url) throw unsupported();
  }
  if (!supportedName(name, unicodeRead)) throw unsupported();
  if (typeof raw.last_commit?.sha !== 'string' || !/^[a-f0-9]{40}$/.test(raw.last_commit.sha)) throw bad();
  return { name, title: text(raw.title, 1024), commitSha: raw.last_commit.sha };
}
function content(raw: any, name: string, unicodeRead = false): WikiPageContent {
  const s = summary(raw, unicodeRead); if (s.name !== name) throw bad();
  if (typeof raw.content_base64 !== 'string') throw bad(); if (raw.content_base64.length > 43692) throw limit();
  const bytes = Buffer.from(raw.content_base64, 'base64'); if (bytes.toString('base64') !== raw.content_base64) throw bad(); if (bytes.length > 32768) throw limit();
  const body = text(bytes.toString('utf8'), 32768, true); if (!Buffer.from(body).equals(bytes)) throw bad(); return { ...s, body };
}
type IndexState = { available: true; complete: true; pages: WikiPageSummary[] } | { available: false; complete: false; pages: null };
class WikiContext {
  private readonly actor: string;
  private project: string | undefined;
  constructor(readonly c: MetadataContext, private readonly unicodeRead = false) {
    this.actor = this.actorKey();
  }
  private actorKey() { requireManagementGrant(this.c.identity, 'write:user'); return digest([this.c.identity.user.id, this.c.identity.user.login, this.c.identity.accessToken, [...this.c.identity.oauthScopes!].sort()]); }
  async access(write = false) {
    const result = await this.c.refresh(write), r = result.repo;
    requireManagementGrant(result.identity, 'write:user');
    if (digest([result.identity.user.id, result.identity.user.login, result.identity.accessToken, [...result.identity.oauthScopes!].sort()]) !== this.actor || this.actorKey() !== this.actor) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化，请重新登录。');
    if (r.wikiEnabled === false) throw new PortalError(422, 'WIKI_UNIT_DISABLED', '项目未开启原生Wiki。'); if (r.wikiEnabled !== true) throw bad();
    if (r.externalWiki === true) throw new PortalError(422, 'UNSUPPORTED_EXTERNAL_WIKI', '门户不读取或写入外部Wiki。'); if (r.externalWiki !== false) throw bad();
    const key = JSON.stringify([r.id, r.ownerId, r.owner, r.name, r.visibility, r.archived, r.wikiEnabled, r.externalWiki]); if (this.project !== undefined && this.project !== key) throw changed(); this.project = key; return result;
  }
  async observe(write = false): Promise<IndexState> {
    const pages: WikiPageSummary[] = []; let total: number | undefined;
    for (let page = 1; page <= 6; page++) {
      const { repo } = await this.access(write), r = await this.c.adapter.readRepositoryWikiIndex(this.c.identity, repo, page, this.unicodeRead ? 'bytes' : 'json');
      if (r.status === 404 && page === 1) { await this.access(write); return { available: false, complete: false, pages: null }; }
      if (r.status !== 200) throw bad(); const data = this.unicodeRead ? readJson(r.data) : r.data; if (!Array.isArray(data)) throw bad();
      const count = r.headers.get('x-total-count'); if (count === null || !/^(0|[1-9]\d*)$/.test(count) || !Number.isSafeInteger(Number(count))) throw bad();
      if (Number(count) > 100 || data.length > 100) throw limit(); if (total !== undefined && total !== Number(count)) throw changed(); total = Number(count);
      const batch = data.map(raw => summary(raw, this.unicodeRead)); pages.push(...batch); if (pages.length > 100) throw limit(); if (new Set(pages.map(p => p.name.toLowerCase())).size !== pages.length) throw bad(); if (pages.length > total) throw bad();
      if (!batch.length) { if (pages.length !== total) throw bad(); await this.access(write); return { available: true, complete: true, pages: pages.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0) }; }
    }
    throw limit();
  }
  private async read(suffix: string) {
    const r = await this.c.adapter.request<any>(this.c.root + suffix, this.c.identity, {}, this.unicodeRead ? 'bytes' : 'json'); if (r.status !== 200) throw bad(); return this.unicodeRead ? readJson(r.data) : r.data;
  }
  revision(v: unknown) { return digest([this.actor, this.project, this.c.id, v]); }
  async index(write = false): Promise<WikiIndex> {
    const a = await this.observe(write), b = await this.observe(write); await this.access(write); if (JSON.stringify(a) !== JSON.stringify(b)) throw changed(); return { ...b, revision: this.revision(b), nonAtomic: true };
  }
  async page(name: string, write = false) {
    const before = await this.index(write), raw = await this.read('/wiki/page/' + encodeURIComponent(name));
    const page = content(raw, name, this.unicodeRead), after = await this.index(write); await this.access(write);
    if (before.revision !== after.revision) throw changed(); if (!after.available) throw bad(); const entry = after.pages.find(p => p.name === name); if (!entry || JSON.stringify(entry) !== JSON.stringify(summary(raw, this.unicodeRead))) throw changed();
    return { snapshot: { page, revision: this.revision([after, page]), nonAtomic: true, historyRetainedOnDelete: true } as WikiPageSnapshot, index: after };
  }
  async historyPage(name: string) {
    await this.access(); const raw = await this.read('/wiki/page/' + encodeURIComponent(name));
    const page = summary(raw, this.unicodeRead), count = raw.commit_count; if (page.name !== name || /^0+$/.test(page.commitSha) || !Number.isSafeInteger(count) || count < 1) throw bad(); if (count > 100) throw limit(); return { ...page, count };
  }
  async observeHistory(name: string) {
    const commits: WikiPageHistory['commits'] = []; let total: number | undefined;
    for (let page = 1; page <= 6; page++) {
      await this.access(); const data = await this.read(`/wiki/revisions/${encodeURIComponent(name)}?page=${page}`);
      if (!data || typeof data !== 'object' || Array.isArray(data) || !Number.isSafeInteger(data.count) || data.count < 1 || !Array.isArray(data.commits)) throw bad();
      if (data.count > 100 || data.commits.length > 100) throw limit(); if (total !== undefined && total !== data.count) throw changed(); total = data.count;
      for (const raw of data.commits) { if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.sha !== 'string' || !/^[a-f0-9]{40}$/.test(raw.sha) || /^0+$/.test(raw.sha)) throw bad(); commits.push({ sha: raw.sha, message: text(raw.message, 4096, true) }); }
      if (commits.length > 100) throw limit(); if (commits.length > data.count || new Set(commits.map(c => c.sha)).size !== commits.length) throw bad();
      if (!data.commits.length) { if (commits.length !== total) throw bad(); return commits; }
    }
    throw limit();
  }
  async history(name: string): Promise<WikiPageHistory> {
    const before = await this.historyPage(name), a = await this.observeHistory(name), b = await this.observeHistory(name), after = await this.historyPage(name); await this.access();
    if (JSON.stringify(before) !== JSON.stringify(after) || JSON.stringify(a) !== JSON.stringify(b) || b.length !== before.count || b[0]?.sha !== before.commitSha) throw changed();
    return { name, currentCommitSha: before.commitSha, complete: true, commits: b, nonAtomic: true };
  }
  input(raw: unknown, keys: string[]) {
    const v = wikiObject(raw, ['expectedRevision', 'confirm', 'nonAtomic', ...keys]); if (typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || v.confirm !== true || v.nonAtomic !== true) throw wikiInvalid(); return v;
  }
  body(v: unknown) { try { const s = text(v, 32768, true); if (!s) throw wikiInvalid(); return s; } catch { throw wikiInvalid(); } }
  others(before: WikiIndex, after: WikiIndex, name: string) { if (!after.available) throw bad(); if (before.available && JSON.stringify(before.pages.filter(p => p.name !== name)) !== JSON.stringify(after.pages.filter(p => p.name !== name))) throw bad(); }
  async absent(name: string) { const { repo } = await this.access(true), r = await this.c.adapter.readRepositoryWikiPage(this.c.identity, repo, name, this.unicodeRead); await this.access(true); return r.status === 404; }
  async create(raw: unknown): Promise<WikiPageSnapshot> {
    const v = this.input(raw, ['name', 'body', 'confirmUnavailable']); if (typeof v.name !== 'string' || (this.unicodeRead ? !supportedName(v.name, true) || !/^\p{L}[\p{L}\p{M}\p{N}]*$/u.test(v.name) : !/^[a-zA-Z][a-zA-Z0-9]{0,63}$/.test(v.name)) || (v.confirmUnavailable !== undefined && typeof v.confirmUnavailable !== 'boolean')) throw wikiInvalid(); const name = v.name, body = this.body(v.body), before = await this.index(true);
    if (before.revision !== v.expectedRevision) throw changed(); if (!before.available && (v.confirmUnavailable !== true || name !== 'Home')) throw wikiInvalid();
    if (before.available && before.pages.some(p => p.name.toLowerCase() === name.toLowerCase())) throw changed(); if (!await this.absent(name)) throw changed();
    const latest = await this.index(true); await this.access(true); if (latest.revision !== v.expectedRevision) throw changed();
    try {
      const r = await this.c.adapter.request<any>(this.c.root + '/wiki/new', this.c.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: name, content_base64: Buffer.from(body).toString('base64'), message: 'Portal Wiki create' }) }, this.unicodeRead ? 'bytes' : 'json'); if (r.status !== 201) throw bad(); const written = content(this.unicodeRead ? readJson(r.data) : r.data, name, this.unicodeRead);
      const after = await this.page(name, true); if (after.snapshot.page.body !== body || JSON.stringify(written) !== JSON.stringify(after.snapshot.page)) throw bad(); this.others(before, after.index, name); await this.access(true); this.c.recordWrite('wiki.created', `${digest(name)}:${written.commitSha}:non-atomic`); return after.snapshot;
    } catch { throw uncertain(); }
  }
  async edit(name: string, raw: unknown): Promise<WikiPageSnapshot> {
    const v = this.input(raw, ['body']), body = this.body(v.body), before = await this.page(name, true);
    if (before.snapshot.revision !== v.expectedRevision) throw changed(); if (before.snapshot.page.body === body) throw new PortalError(409, 'WIKI_NO_CHANGE', '正文未改变，没有派发操作。');
    const latest = await this.page(name, true); await this.access(true); if (latest.snapshot.revision !== v.expectedRevision) throw changed();
    const title = latest.snapshot.page.title; if (!(this.unicodeRead ? supportedName(name, true) && /^\p{L}[\p{L}\p{M}\p{N}]*(?: [\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*$/u.test(title) : /^[A-Za-z][A-Za-z0-9]*(?: [A-Za-z0-9]+)*$/.test(title)) || title.replaceAll(' ', '-') !== name) throw new PortalError(422, 'UNSUPPORTED_WIKI_EDIT_NAME', '当前Wiki名称无法安全保留，门户未派发编辑。');
    try {
      const r = await this.c.adapter.request<any>(this.c.root + '/wiki/page/' + encodeURIComponent(name), this.c.identity, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, content_base64: Buffer.from(body).toString('base64'), message: 'Portal Wiki edit' }) }, this.unicodeRead ? 'bytes' : 'json'); if (r.status !== 200) throw bad(); const written = content(this.unicodeRead ? readJson(r.data) : r.data, name, this.unicodeRead), after = await this.page(name, true);
      if (written.body !== body || written.title !== before.snapshot.page.title || written.commitSha === before.snapshot.page.commitSha || JSON.stringify(written) !== JSON.stringify(after.snapshot.page)) throw bad(); this.others(before.index, after.index, name); await this.access(true); this.c.recordWrite('wiki.edited', `${digest(name)}:${written.commitSha}:non-atomic`); return after.snapshot;
    } catch { throw uncertain(); }
  }
  async remove(name: string, raw: unknown): Promise<WikiDeletion> {
    const v = this.input(raw, ['confirmHistoryRetained']); if (v.confirmHistoryRetained !== true) throw wikiInvalid(); const before = await this.page(name, true); if (before.snapshot.revision !== v.expectedRevision) throw changed();
    const latest = await this.page(name, true); await this.access(true); if (latest.snapshot.revision !== v.expectedRevision) throw changed();
    try {
      const r = await this.c.adapter.request(this.c.root + '/wiki/page/' + encodeURIComponent(name), this.c.identity, { method: 'DELETE' }); if (r.status !== 204 || r.data !== null || !await this.absent(name)) throw bad();
      const after = await this.index(true); if (after.available && after.pages.some(p => p.name.toLowerCase() === name.toLowerCase())) throw bad();
      if (!after.available) throw bad(); this.others(before.index, after, name); await this.access(true); this.c.recordWrite('wiki.deleted', `${digest(name)}:${before.snapshot.page.commitSha}:non-atomic`); return { name, deleted: true, historyRetained: true, nonAtomic: true };
    } catch { throw uncertain(); }
  }
}
export const wikiIndex = (c: MetadataContext, unicodeRead = false) => new WikiContext(c, unicodeRead).index();
export const wikiPage = async (c: MetadataContext, name: string, unicodeRead = false) => (await new WikiContext(c, unicodeRead).page(name)).snapshot;
export const wikiHistory = (c: MetadataContext, name: string, unicodeRead = false) => new WikiContext(c, unicodeRead).history(name);
export const createWikiPage = (c: MetadataContext, raw: unknown, unicodeWrite = false) => new WikiContext(c, unicodeWrite).create(raw);
export const editWikiPage = (c: MetadataContext, name: string, raw: unknown, unicodeWrite = false) => new WikiContext(c, unicodeWrite).edit(name, raw);
export const deleteWikiPage = (c: MetadataContext, name: string, raw: unknown, unicodeWrite = false) => new WikiContext(c, unicodeWrite).remove(name, raw);
