import { createHash } from 'node:crypto';
import type { Discussion, PullRequest, Repository } from '../shared/contracts';
import type { NativeIssueContentSnapshot } from '../shared/native-issue-content';
import { mapPull, type Kind } from './collaboration';
import { missing, PortalError, type Identity } from './domain';
import { forkReadAuthority } from './fork-read-authority';
import type { GiteaAdapter } from './gitea';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import { newName } from './refs';

const capability = 'issue-text-cas-v1', maxVersion = 2147483647;
export const invalidText = () => new PortalError(400, 'INVALID_NATIVE_ISSUE_TEXT', '请核对完整版本、标题正文及明确确认。');
const bad = () => new PortalError(502, 'INVALID_NATIVE_ISSUE_TEXT_RESPONSE', '代码服务未返回准确的文本版本或身份。');
const changed = () => new PortalError(409, 'NATIVE_ISSUE_TEXT_CHANGED', '标题正文、来源或授权已变化，请重新读取并核对。');
const unsupported = () => new PortalError(422, 'NATIVE_ISSUE_TEXT_UNSUPPORTED', '此入口需要明确的原生共享文本CAS能力，不会降级为旧内容接口。');
const unknown = () => new PortalError(503, 'NATIVE_ISSUE_TEXT_OUTCOME_UNKNOWN', '结果待核对，可能已经修改；请只读核对当前内容及版本，不要重发或补偿。');
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const same = (a: unknown, b: unknown) => hash(a) === hash(b);
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const version = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= maxVersion;
const rootOf = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type NativeTextAudit = (event: string, repo: number, actor: number, detail: string) => void;
function text(v: unknown, max: number, multiline: boolean, error = invalidText): string {
  if (typeof v !== 'string' || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw error(); return v;
}
export function nativeTextJSON(bytes: Buffer): unknown {
  try { return parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw invalidText(); }
}
function record(raw: any, kind: Kind, id: number, number: number) {
  if (!raw || Array.isArray(raw) || !positive(raw.id) || raw.number !== number || !version(raw.content_version) || !['open', 'closed'].includes(raw.state) || !positive(raw.user?.id) || typeof raw.user.login !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(raw.user.login)) throw bad();
  for (const key of ['created_at', 'updated_at']) if (!Number.isFinite(Date.parse(text(raw[key], 40, false, bad)))) throw bad();
  const title = text(raw.title, 1024, false, bad), body = text(raw.body, 65536, true, bad);
  let discussion: Discussion | PullRequest = { number, title, body, state: raw.state, author: { id: raw.user.id, login: raw.user.login, name: raw.user.full_name ? text(raw.user.full_name, 1000, false, bad) : raw.user.login }, createdAt: raw.created_at, updatedAt: raw.updated_at };
  let pullMetadata: unknown = null;
  if (kind === 'issues') { if (raw.pull_request != null) throw missing(); }
  else {
    const p = mapPull(raw);
    if (p.baseRepoId !== id || p.merged || typeof raw.allow_maintainer_edit !== 'boolean' || typeof raw.draft !== 'boolean') throw unsupported();
    for (const ref of [p.base, p.head]) { try { newName(ref); } catch { throw unsupported(); } }
    discussion = { ...p, author: discussion.author }; pullMetadata = [raw.allow_maintainer_edit, raw.draft];
  }
  const ids = (rows: any) => {
    if (!Array.isArray(rows === null ? [] : rows) || (rows?.length ?? 0) > 200) throw bad();
    const values: number[] = (rows ?? []).map((r: any) => { if (!positive(r?.id)) throw bad(); return r.id; }).sort((a: number, b: number) => a - b);
    if (new Set(values).size !== values.length) throw bad(); return values;
  };
  if (typeof raw.is_locked !== 'boolean' || raw.milestone !== null && !positive(raw.milestone?.id)) throw bad();
  return { nativeId: raw.id as number, contentVersion: raw.content_version as number, discussion, metadata: [ids(raw.labels), ids(raw.assignees), raw.milestone?.id ?? null, raw.is_locked, pullMetadata] };
}
async function open(adapter: GiteaAdapter, id: number, kind: Kind, number: number, access: Access, write = false) {
  if (!positive(id) || !positive(number)) throw invalidText();
  const checkedAccess: Access = async id => {
    const a = await access(id);
    if (a.repo.archived) throw new PortalError(409, 'REPO_ARCHIVED', '归档仓库不支持内容编辑。');
    if (a.repo.fork ? !positive(a.repo.parentId) : a.repo.parentId !== undefined && a.repo.parentId !== 0) throw bad();
    return a;
  };
  const authority = await forkReadAuthority(adapter, id, checkedAccess, { bad, stale: changed });
  const root = rootOf(authority.initial.repo), identity = authority.identity;
  const get = async (path: string) => {
    await authority.fresh();
    const r = await adapter.request<Buffer>(path, identity, {}, 'bytes'); await authority.fresh();
    if (r.status !== 200 || !Buffer.isBuffer(r.data)) throw bad();
    try { return nativeTextJSON(r.data) as any; } catch { throw bad(); }
  };
  const capabilities = async () => {
    let v: any;
    try { v = await get(root + '/issue-text-capabilities'); } catch (e) { if (e instanceof PortalError && e.status === 404) throw unsupported(); throw e; }
    if (!v || v.capability !== capability || v.shared_title_body_revision !== true || v.atomic_text_edit !== true || v.max_content_version !== maxVersion || v.legacy_omitted_version !== 'request-snapshot-only') throw unsupported();
  };
  const state = async () => {
    await capabilities();
    const r = record(await get(root + `/${kind}/${number}`), kind, id, number), repo = await authority.read(id);
    if ((kind === 'issues' ? repo.issuesEnabled : repo.pullsEnabled) !== true) throw unsupported();
    const allowed = repo.permissions.write || r.discussion.author.id === identity.user.id, canEdit = allowed && r.contentVersion < maxVersion;
    if (write && !allowed) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '只有作者或目标仓库写入成员可以编辑。');
    if ('headRepoId' in r.discussion) {
      const p = r.discussion, source = await authority.read(p.headRepoId);
      if (repo.empty || source.empty) throw unsupported();
      if (p.headRepoId !== id) await authority.lineage(repo, source);
      for (const [selected, name, sha] of [[repo, p.base, p.baseSha], [source, p.head, p.headSha]] as const) {
        const branch = await get(rootOf(selected) + '/branches/' + encodeURIComponent(name));
        if (branch?.name !== name || branch.commit?.id !== sha) throw changed();
      }
    }
    await capabilities(); await authority.fresh(); authority.check();
    return { ...r, canEdit, revision: hash([capability, id, kind, r, canEdit, authority.binding()]) };
  };
  return { authority, identity, root, state };
}
const snapshot = (s: Awaited<ReturnType<Awaited<ReturnType<typeof open>>['state']>>): NativeIssueContentSnapshot => ({ capability, nativeId: s.nativeId, contentVersion: s.contentVersion, discussion: s.discussion, revision: s.revision, canEdit: s.canEdit, nonAtomic: true });
export async function readNativeIssueContent(adapter: GiteaAdapter, id: number, kind: Kind, number: number, access: Access) {
  const c = await open(adapter, id, kind, number, access), s = await c.state();
  if (!same(s, await c.state())) throw changed(); return snapshot(s);
}
export async function editNativeIssueContent(adapter: GiteaAdapter, id: number, kind: Kind, number: number, raw: unknown, access: Access, audit: NativeTextAudit = () => {}) {
  const v = raw as Record<string, unknown>, keys = ['expectedRevision', 'contentVersion', 'title', 'body', 'confirm', 'nonAtomic'];
  if (!v || Array.isArray(v) || keys.some(k => !Object.hasOwn(v, k)) || Object.keys(v).some(k => !keys.includes(k)) || typeof v.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedRevision) || !version(v.contentVersion) || v.contentVersion >= maxVersion || v.confirm !== true || v.nonAtomic !== true) throw invalidText();
  const title = text(v.title, 200, false).trim(), body = text(v.body, 32768, true); if (!title) throw invalidText();
  const c = await open(adapter, id, kind, number, access, true), before = await c.state();
  if (before.revision !== v.expectedRevision || before.contentVersion !== v.contentVersion || !same(before, await c.state())) throw changed();
  const detail = JSON.stringify({ kind, number, nativeId: before.nativeId, contentVersion: before.contentVersion });
  audit('native-issue-text.started', id, c.identity.user.id, detail);
  if (!same(before, await c.state())) throw changed(); await c.authority.fresh(); c.authority.check();
  try {
    const r = await adapter.request<Buffer>(c.root + `/${kind}/${number}`, c.identity, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, body, content_version: before.contentVersion }) }, 'bytes');
    if (r.status !== 201) throw bad();
    const returned = record(nativeTextJSON(r.data), kind, id, number), stored = await c.state();
    const expected = { ...before, contentVersion: before.contentVersion + 1, discussion: { ...before.discussion, title, body, updatedAt: stored.discussion.updatedAt } };
    const { revision: _revision, canEdit: _canEdit, ...storedRecord } = stored, { revision: _beforeRevision, canEdit: _beforeCanEdit, ...expectedRecord } = expected;
    if (!same(returned, expectedRecord) || !same(storedRecord, expectedRecord)) throw bad();
    audit('native-issue-text.completed', id, c.identity.user.id, detail);
    if (!same(stored, await c.state())) throw changed(); await c.authority.fresh(); c.authority.check();
    return snapshot(stored);
  } catch {
    try { audit('native-issue-text.uncertain', id, c.identity.user.id, detail); } catch { /* No replay on audit loss. */ }
    throw unknown();
  }
}
