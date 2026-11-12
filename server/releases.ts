import { createHash } from 'node:crypto';
import type { PageResult, ReleaseDraftInput, ReleaseManagementSnapshot, Repository, RepositoryRelease } from '../shared/contracts';
import { missing, PortalError, validCommit, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { newName, resolveRef } from './refs';
import { releaseObservation } from '../shared/management';

export const releaseInvalid = () => new PortalError(400, 'INVALID_RELEASE_REQUEST', '版本发布请求格式、字段或容量无效。');
const bad = () => new PortalError(502, 'INVALID_RELEASE_RESPONSE', '代码服务未返回完整有效的版本发布数据。');
const uncertain = () => new PortalError(409, 'RELEASE_WRITE_UNCERTAIN', '草稿可能已创建，结果无法确认；请按同一仓库、标签或已知编号重新读取核对，不要自动重试、更名重发或清理。');
const changed = () => new PortalError(409, 'RELEASE_CONTEXT_CHANGED', '项目身份或状态已变化，请刷新核对。');
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const login = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(v);
export function releaseFlag(env: NodeJS.ProcessEnv) {
  const value = env.WEB_RELEASES_ENABLED; if (value !== undefined && !['true', 'false'].includes(value)) throw Error('WEB_RELEASES_ENABLED must be true or false'); return value === 'true';
}
export function releaseId(value: unknown) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !positive(Number(value))) throw releaseInvalid(); return Number(value);
}
export function releaseInput(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !keys.includes(k))) throw releaseInvalid(); return value as Record<string, unknown>;
}
function text(value: unknown, max: number, multiline: boolean, error: () => PortalError) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > max || Buffer.from(value).toString('utf8') !== value || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(value)) throw error(); return value;
}
export function validateReleaseDraft(raw: unknown): ReleaseDraftInput {
  const data = releaseInput(raw, ['tagName', 'tagObjectSha', 'commitSha', 'name', 'body', 'prerelease']);
  let tagName: string, tagObjectSha: string, commitSha: string;
  try { tagName = newName(data.tagName); tagObjectSha = validCommit(data.tagObjectSha); commitSha = validCommit(data.commitSha); } catch { throw releaseInvalid(); }
  return { tagName, tagObjectSha, commitSha, ...releaseText(data) };
}
function releaseText(data: Record<string, unknown>) {
  // Check text safety before trimming: control characters must not disappear into an apparently valid name.
  if (typeof data.name !== 'string' || Buffer.from(data.name).toString('utf8') !== data.name || /[\x00-\x1f\x7f-\x9f]/.test(data.name)) throw releaseInvalid();
  const name = text(data.name.trim(), 256, false, releaseInvalid), body = text(data.body, 32768, true, releaseInvalid);
  if (!name || typeof data.prerelease !== 'boolean') throw releaseInvalid(); return { name, body, prerelease: data.prerelease };
}
export type ReleaseAccess = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type ReleaseAudit = (event: string, repo: number, actor: number, detail: string) => void;
type ReleaseRecord = Omit<RepositoryRelease, 'tag'> & { tagName: string };
function record(raw: any): ReleaseRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !positive(raw.id) || typeof raw.draft !== 'boolean' || typeof raw.prerelease !== 'boolean' || !raw.author || !positive(raw.author.id) || !login(raw.author.login)) throw bad();
  let tagName: string; try { tagName = newName(raw.tag_name); } catch { throw new PortalError(422, 'UNSUPPORTED_RELEASE_TAG', '版本发布的标签名称超出当前支持范围。'); }
  return { id: raw.id, name: text(raw.name, 1024, false, bad), body: text(raw.body, 65536, true, bad), draft: raw.draft, prerelease: raw.prerelease,
    author: { id: raw.author.id, login: raw.author.login, name: raw.author.full_name === undefined ? raw.author.login : text(raw.author.full_name, 1000, false, bad) || raw.author.login }, tagName };
}

function assets(raw: any) {
  if (!Array.isArray(raw?.assets) || raw.assets.length > 1000) throw bad();
  const values = raw.assets.map((a: any) => {
    if (!a || !positive(a.id) || !Number.isSafeInteger(a.size) || a.size < 0 || typeof a.created_at !== 'string' || !Number.isFinite(Date.parse(a.created_at))) throw bad();
    return [a.id, text(a.name, 1024, false, bad), a.size, text(a.uuid, 128, false, bad), a.created_at];
  }).sort((a: any[], b: any[]) => a[0] - b[0]);
  if (new Set(values.map((a: any[]) => a[0])).size !== values.length) throw bad(); return values;
}
const managementRevision = (release: RepositoryRelease, attachments: unknown[]) => createHash('sha256').update(JSON.stringify([releaseObservation(release), attachments])).digest('hex');
const manageUncertain = () => new PortalError(503, 'RELEASE_MANAGE_UNCERTAIN', '版本或附件可能已修改/删除，结果无法确认；请只读核对同一版本与标签，不要自动重试、回滚或清理。');

export class ReleaseContext {
  private readonly actor: { id: number; login: string };
  private readonly snapshot: string;
  private readonly root: string;
  private constructor(private adapter: GiteaAdapter, private id: number, private identity: Identity, repo: Repository, private access: ReleaseAccess, private audit: ReleaseAudit) {
    this.actor = { id: identity.user.id, login: identity.user.login }; this.snapshot = this.key(repo);
    this.root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  }
  private key(repo: Repository) { return JSON.stringify([repo.id, repo.ownerId, repo.owner, repo.name, repo.visibility, repo.archived, repo.releasesEnabled]); }
  private static check(id: number, identity: Identity, repo: Repository) {
    if (repo.id !== id || !repo.permissions.read) throw missing();
    if (!positive(identity.user.id) || !login(identity.user.login) || !positive(repo.ownerId) || !login(repo.owner) || typeof repo.name !== 'string' || !repo.name || Buffer.byteLength(repo.name) > 255 || Buffer.from(repo.name).toString('utf8') !== repo.name || /[\\/\x00-\x1f\x7f?#]/.test(repo.name) || ['.', '..'].includes(repo.name) || !['campus', 'private'].includes(repo.visibility) || typeof repo.archived !== 'boolean' || typeof repo.releasesEnabled !== 'boolean') throw bad();
    if (!repo.releasesEnabled) throw new PortalError(422, 'RELEASE_UNIT_DISABLED', '项目未开启版本发布单元。');
  }
  static async open(adapter: GiteaAdapter, id: number, access: ReleaseAccess, audit: ReleaseAudit) {
    const { identity, repo } = await access(id); this.check(id, identity, repo); return new ReleaseContext(adapter, id, identity, repo, access, audit);
  }
  private async refresh(write = false, hide = false, modifying = false) {
    const current = await this.access(this.id), { identity, repo } = current; ReleaseContext.check(this.id, identity, repo);
    if (identity.user.id !== this.actor.id || identity.user.login !== this.actor.login) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份已变化，请重新登录。');
    if (this.key(repo) !== this.snapshot) throw changed();
    if (write && !repo.permissions.write) { if (hide) throw missing(); throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要项目写入权限。'); }
    if (modifying && repo.archived) throw new PortalError(409, 'REPO_ARCHIVED', '归档项目不允许修改版本发布。');
    return current;
  }
  private async read(suffix: string) { const r = await this.adapter.request<unknown>(this.root + suffix, this.identity); if (r.status !== 200) throw bad(); return r.data; }
  private async tag(name: string, write = false, hide = false, modifying = false) {
    try {
      const ref = await resolveRef(this.adapter, { kind: 'tag', name }, () => this.refresh(write, hide, modifying));
      return { name: ref.name, objectSha: ref.objectSha, commitSha: ref.commitSha };
    } catch (e) {
      if (e instanceof PortalError && e.status === 404) {
        await this.refresh(write, hide, modifying); throw new PortalError(409, 'RELEASE_TAG_UNAVAILABLE', '版本发布的标签已不存在或不可验证，请刷新核对。');
      }
      throw e;
    }
  }
  private async expand(row: ReleaseRecord, write: boolean, hide = false): Promise<RepositoryRelease> {
    const { tagName, ...value } = row; return { ...value, tag: await this.tag(tagName, write, hide) };
  }
  async list(raw: unknown): Promise<PageResult<RepositoryRelease>> {
    const data = releaseInput(raw, ['view', 'page']), view = data.view ?? 'published', pageRaw = data.page ?? '1';
    if (!['published', 'drafts'].includes(view as string)) throw releaseInvalid(); const page = releaseId(pageRaw); if (page > 10000) throw releaseInvalid();
    const drafts = view === 'drafts'; await this.refresh(drafts);
    const rawRows = await this.read(`/releases?draft=${drafts}&page=${page}&limit=20`);
    if (!Array.isArray(rawRows) || rawRows.length > 20) throw bad(); const rows = rawRows.map(record);
    if (new Set(rows.map(r => r.id)).size !== rows.length || rows.some(r => r.draft !== drafts)) throw bad();
    const items: RepositoryRelease[] = []; for (const row of rows) items.push(await this.expand(row, drafts));
    await this.refresh(drafts); return { items, page, hasMore: items.length === 20 };
  }
  async detail(id: number): Promise<RepositoryRelease> {
    const raw = await this.read(`/releases/${id}`), draft = !!raw && typeof raw === 'object' && 'draft' in raw && raw.draft === true;
    await this.refresh(draft, draft);
    const row = record(raw); if (row.id !== id) throw bad();
    const result = await this.expand(row, row.draft, row.draft); await this.refresh(row.draft, row.draft); return result;
  }
  async create(raw: unknown): Promise<RepositoryRelease> {
    const input = validateReleaseDraft(raw); await this.refresh(true, false, true);
    const matches = (tag: RepositoryRelease['tag']) => tag.name === input.tagName && tag.objectSha === input.tagObjectSha && tag.commitSha === input.commitSha;
    if (!matches(await this.tag(input.tagName, true, false, true))) throw new PortalError(409, 'STALE_RELEASE_TAG', '标签观察版本已变化，请重新选择并确认。');
    await this.refresh(true, false, true);
    let response: unknown;
    try {
      const r = await this.adapter.request<unknown>(this.root + '/releases', this.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag_name: input.tagName, name: input.name, body: input.body, prerelease: input.prerelease, draft: true }) });
      if (r.status !== 201) throw bad(); response = r.data;
    } catch (e) {
      if (e instanceof PortalError && e.upstreamStatus === 409) {
        try { await this.refresh(true, false, true); } catch { throw uncertain(); }
        throw new PortalError(409, 'RELEASE_CONFLICT', '该标签已有版本发布，请读取核对；不要更名重发或覆盖。');
      }
      // All other failures after dispatch are conservatively uncertain, including403/404/422/429.
      throw uncertain();
    }
    try {
      const returned = record(response), stored = record(await this.read(`/releases/${returned.id}`));
      const expected = (r: ReleaseRecord) => r.draft && r.tagName === input.tagName && r.name === input.name && r.body === input.body && r.prerelease === input.prerelease && r.author.id === this.actor.id && r.author.login === this.actor.login;
      if (!expected(returned) || !expected(stored) || stored.id !== returned.id) throw bad();
      const tag = await this.tag(input.tagName, true, false, true); if (!matches(tag)) throw changed();
      await this.refresh(true, false, true);
      this.audit('release.draft.created', this.id, this.actor.id, JSON.stringify({ releaseId: stored.id, tag: tag.name, objectSha: tag.objectSha, commitSha: tag.commitSha }));
      const { tagName: _tagName, ...value } = stored; return { ...value, tag };
    } catch { throw uncertain(); }
  }
  async publish(id: number, raw: unknown): Promise<RepositoryRelease> {
    const input = releaseInput(raw, ['expected', 'confirm']);
    if (input.confirm !== true || typeof input.expected !== 'string' || Buffer.byteLength(input.expected) > 100000) throw releaseInvalid();
    await this.refresh(true, false, true);
    const before = await this.detail(id);
    if (!before.draft || releaseObservation(before) !== input.expected) throw changed();
    // Re-read immediately before dispatch; the upstream has no release/tag CAS.
    const latest = await this.detail(id); await this.refresh(true, false, true);
    if (releaseObservation(latest) !== input.expected) throw changed();
    try {
      const response = await this.adapter.request<unknown>(`${this.root}/releases/${id}`, this.identity, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draft: false }) });
      if (response.status !== 200) throw bad();
      const returned = record(response.data), stored = await this.detail(id);
      if (returned.id !== id || returned.draft || releaseObservation(stored) !== releaseObservation({ ...before, draft: false })) throw bad();
      await this.refresh(true, false, true);
      this.audit('release.published', this.id, this.actor.id, JSON.stringify({ releaseId: id, tag: stored.tag })); return stored;
    } catch { throw new PortalError(409, 'RELEASE_PUBLISH_UNCERTAIN', '版本可能已经发布；请只读核对同一版本及标签，不要自动重发。'); }
  }
  private async managementState(id: number) {
    await this.refresh(true);
    const raw = await this.read(`/releases/${id}`), row = record(raw); if (row.id !== id) throw bad();
    const release = await this.expand(row, true), attachments = assets(raw); await this.refresh(true);
    return { release, attachments, revision: managementRevision(release, attachments) };
  }
  async managementSnapshot(id: number): Promise<ReleaseManagementSnapshot> {
    const value = await this.managementState(id);
    return { release: value.release, revision: value.revision, assetCount: value.attachments.length, nonAtomic: true, deletionRemovesAssets: true };
  }
  async manage(id: number, raw: unknown, deleting: boolean): Promise<ReleaseManagementSnapshot | { deleted: true; releaseId: number; nonAtomic: true; assetsDeleted: true }> {
    const input = releaseInput(raw, ['expectedRevision', 'confirm', 'nonAtomic', ...(deleting ? ['confirmDeleteAssets'] : ['name', 'body', 'prerelease'])]);
    if (input.confirm !== true || input.nonAtomic !== true || typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision) || deleting && input.confirmDeleteAssets !== true) throw releaseInvalid();
    let edited: Pick<RepositoryRelease, 'name' | 'body' | 'prerelease'> | undefined;
    if (!deleting) edited = releaseText(input);
    await this.refresh(true, false, true);
    const before = await this.managementState(id); if (before.revision !== input.expectedRevision) throw changed();
    const latest = await this.managementState(id); await this.refresh(true, false, true);
    if (latest.revision !== input.expectedRevision) throw changed();
    // Two observations are not CAS. The caller explicitly accepts the final dispatch race,
    // including deletion of any attachments added after the last observation.
    try {
      const r = await this.adapter.request<unknown>(`${this.root}/releases/${id}`, this.identity, { method: deleting ? 'DELETE' : 'PATCH', ...(deleting ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(edited) }) });
      if (r.status !== (deleting ? 204 : 200)) throw bad();
      if (deleting) {
        const { repo } = await this.refresh(true, false, true);
        if ((await this.adapter.readReleaseAfterDelete(this.identity, repo, id)).status !== 404) throw bad();
        await this.refresh(true, false, true);
        if (JSON.stringify(await this.tag(before.release.tag.name, true, false, true)) !== JSON.stringify(before.release.tag)) throw changed();
        await this.refresh(true, false, true);
        this.audit('release.deleted', this.id, this.actor.id, JSON.stringify({ releaseId: id, observedAssetCount: before.attachments.length, nonAtomic: true, tag: before.release.tag }));
        return { deleted: true, releaseId: id, nonAtomic: true, assetsDeleted: true };
      }
      const expected = managementRevision({ ...before.release, ...edited }, before.attachments), returned = record(r.data);
      const { tagName, ...value } = returned;
      if (tagName !== before.release.tag.name || managementRevision({ ...value, tag: before.release.tag }, assets(r.data)) !== expected) throw bad();
      const stored = await this.managementSnapshot(id); if (stored.revision !== expected) throw bad(); await this.refresh(true, false, true);
      this.audit('release.edited', this.id, this.actor.id, JSON.stringify({ releaseId: id, nonAtomic: true, tag: stored.release.tag })); return stored;
    } catch { throw manageUncertain(); }
  }
}
