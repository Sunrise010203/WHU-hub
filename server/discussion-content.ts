import { createHash } from 'node:crypto';
import type { Discussion, DiscussionContentSnapshot, PullRequest } from '../shared/contracts';
import { missing, PortalError } from './domain';
import { mapPull, requireSameRepoPull, type Kind } from './collaboration';
import { MetadataContext, metadataBad, metadataInput, metadataInvalid, metadataNumber, metadataRows } from './issue-metadata';

const changed = () => new PortalError(409, 'DISCUSSION_CONTENT_CHANGED', '讨论或PR版本已变化，请重新核对。');
const uncertain = () => new PortalError(503, 'DISCUSSION_CONTENT_UNCERTAIN', '标题或正文可能已修改，结果无法确认；请只读核对原讨论及版本，不要自动重试或回滚。');
function text(value: unknown, max: number, multiline: boolean, error = metadataInvalid) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > max || Buffer.from(value).toString('utf8') !== value || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(value)) throw error(); return value;
}
export interface DiscussionContentPolicy {
  read(suffix: string): Promise<any>;
  decode(raw: unknown): any;
  observe(pull: PullRequest, raw: any): Promise<string>;
}
function parse(raw: any, c: MetadataContext, kind: Kind, number: number, policy?: DiscussionContentPolicy): Discussion | PullRequest {
  if (!raw || typeof raw !== 'object' || raw.number !== number || !['open', 'closed'].includes(raw.state) || !raw.user || typeof raw.user.login !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(raw.user.login)) throw metadataBad();
  metadataNumber(raw.user.id); text(raw.title, 1024, false, metadataBad); text(raw.body, 65536, true, metadataBad);
  for (const key of ['created_at', 'updated_at']) if (typeof raw[key] !== 'string' || !Number.isFinite(Date.parse(raw[key])) || /[\x00-\x1f\x7f-\x9f]/.test(raw[key])) throw metadataBad();
  const name = raw.user.full_name === undefined || raw.user.full_name === '' ? raw.user.login : text(raw.user.full_name, 1000, false, metadataBad);
  if (kind === 'pulls') {
    const pr = mapPull(raw); if (pr.baseRepoId !== c.id) throw metadataBad(); if (!policy) requireSameRepoPull(pr, c.id);
    if (pr.merged) throw new PortalError(422, 'UNSUPPORTED_MERGED_PULL_CONTENT', '本接口暂不编辑已合并PR的标题或正文。'); return { ...pr, author: { ...pr.author, name } };
  }
  if (raw.pull_request !== undefined && raw.pull_request !== null) throw missing();
  return { number, title: raw.title, body: raw.body, state: raw.state, author: { id: raw.user.id, login: raw.user.login, name }, createdAt: raw.created_at, updatedAt: raw.updated_at };
}
function observation(d: Discussion | PullRequest) {
  return JSON.stringify([d.number, d.title, d.body, d.state, d.author.id, d.author.login, d.createdAt, d.updatedAt, ...('headSha' in d ? [d.baseRepoId, d.headRepoId, d.base, d.head, d.baseSha, d.headSha, d.merged] : [])]);
}
async function editor(c: MetadataContext, author: number | undefined, kind: Kind) {
  const { repo } = await c.refresh();
  if (repo.archived === true) throw new PortalError(409, 'REPO_ARCHIVED', '归档项目不允许编辑讨论。'); if (repo.archived !== false) throw metadataBad();
  const enabled = kind === 'issues' ? repo.issuesEnabled : repo.pullsEnabled; if (enabled === false) throw new PortalError(422, 'DISCUSSION_UNIT_DISABLED', '项目未开启此讨论单元。'); if (enabled !== true) throw metadataBad();
  if (author !== undefined && !repo.permissions.write && c.identity.user.id !== author) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '只有作者或项目写入成员可以编辑标题和正文。');
}
async function state(c: MetadataContext, kind: Kind, number: number, policy?: DiscussionContentPolicy) {
  await editor(c, undefined, kind); const raw = await (policy ? policy.read(`/${kind}/${number}`) : c.read(`/${kind}/${number}`)), discussion = parse(raw, c, kind, number, policy); await editor(c, discussion.author.id, kind);
  const ids = (values: unknown) => metadataRows(values === null ? [] : values, 200, r => ({ id: metadataNumber(r.id) })).map(r => r.id).sort((a, b) => a - b);
  if (raw.is_locked !== undefined && typeof raw.is_locked !== 'boolean') throw metadataBad();
  const metadata = [ids(raw.labels), ids(raw.assignees), raw.milestone === null ? null : metadataNumber(raw.milestone?.id), raw.is_locked ?? null];
  const context = policy ? await policy.observe(discussion as PullRequest, raw) : undefined;
  const nativeVersion = policy ? metadataNumber(raw.content_version, true) : undefined;
  const revision = createHash('sha256').update(JSON.stringify([c.id, kind, observation(discussion), metadata, ...(policy ? [context, nativeVersion] : [])])).digest('hex'); await editor(c, discussion.author.id, kind);
  return { discussion, metadata, revision, context, nativeVersion };
}
export async function discussionContentSnapshot(c: MetadataContext, kind: Kind, number: number, policy?: DiscussionContentPolicy): Promise<DiscussionContentSnapshot> {
  const s = await state(c, kind, number, policy); return { discussion: s.discussion, revision: s.revision, nonAtomic: true };
}
export async function editDiscussionContent(c: MetadataContext, kind: Kind, number: number, raw: unknown, policy?: DiscussionContentPolicy): Promise<DiscussionContentSnapshot> {
  const input = metadataInput(raw, ['expectedRevision', 'confirm', 'nonAtomic', 'title', 'body']);
  if (typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision) || input.confirm !== true || input.nonAtomic !== true) throw metadataInvalid();
  const title = text(input.title, 200, false).trim(), body = text(input.body, 32768, true); if (!title) throw metadataInvalid();
  const before = await state(c, kind, number, policy); if (before.revision !== input.expectedRevision) throw changed();
  const latest = await state(c, kind, number, policy); await editor(c, latest.discussion.author.id, kind); if (latest.revision !== input.expectedRevision) throw changed();
  // Prechecks are not CAS. Native edits may also emit mention/update notifications.
  try {
    const r = await c.adapter.request<any>(c.root + `/${kind}/${number}`, c.identity, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, body, ...(policy ? { content_version: before.nativeVersion } : {}) }) }, policy ? 'bytes' : 'json'); if (r.status !== 201) throw metadataBad();
    const data = policy ? policy.decode(r.data) : r.data, returned = parse(data, c, kind, number, policy), stored = await state(c, kind, number, policy);
    if (policy && (stored.context !== before.context || data.content_version !== before.nativeVersion! + 1 || stored.nativeVersion !== data.content_version)) throw metadataBad();
    const expected = (d: Discussion | PullRequest) => d.title === title && d.body === body && observation({ ...d, title: before.discussion.title, body: before.discussion.body, updatedAt: before.discussion.updatedAt }) === observation(before.discussion);
    if (!expected(returned) || !expected(stored.discussion) || observation(returned) !== observation(stored.discussion) || JSON.stringify(stored.metadata) !== JSON.stringify(before.metadata)) throw metadataBad();
    await editor(c, stored.discussion.author.id, kind); c.recordWrite('discussion.content.edited', `${kind}:${number}:non-atomic`);
    return { discussion: stored.discussion, revision: stored.revision, nonAtomic: true };
  } catch { throw uncertain(); }
}
