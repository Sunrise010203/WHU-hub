import { createHash } from 'node:crypto';
import type { IssueGovernance, IssueRelations, RelatedIssue } from '../shared/issue-governance';
import { missing, PortalError } from './domain';
import { MetadataContext, metadataBad, metadataInput, metadataInvalid, metadataLimit, metadataNumber, metadataRows } from './issue-metadata';

const changed = () => new PortalError(409, 'ISSUE_GOVERNANCE_CHANGED', '讨论或关联状态已变化，请重新读取核对。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_ISSUE_RELATION', '本接口仅支持当前仓库的普通Issue关系，不返回跨仓或PR关联的部分结果。');
function text(v: unknown, max: number, multiline = false): string {
  if (typeof v !== 'string' || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw metadataBad(); return v;
}
function timestamp(v: unknown) { const value = text(v, 100); if (!Number.isFinite(Date.parse(value))) throw metadataBad(); return value; }
async function access(c: MetadataContext, admin: boolean) {
  const { repo } = await c.refresh();
  if (repo.issuesEnabled === false) throw new PortalError(422, 'ISSUE_UNIT_DISABLED', '项目未开启Issue单元。'); if (repo.issuesEnabled !== true) throw metadataBad();
  if (admin) {
    if (!repo.permissions.admin) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '讨论锁定和置顶管理需要项目管理员权限。');
    if (repo.archived === true) throw new PortalError(409, 'REPO_ARCHIVED', '归档项目不能修改讨论治理状态。'); if (repo.archived !== false) throw metadataBad();
  }
}
function summary(raw: any, c: MetadataContext, number?: number): RelatedIssue {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw metadataBad();
  if (number !== undefined && raw.number !== number) throw metadataBad();
  if (raw.pull_request !== undefined && raw.pull_request !== null) throw number === undefined ? unsupported() : missing();
  if (!raw.repository || typeof raw.repository !== 'object') throw metadataBad();
  if (metadataNumber(raw.repository.id) !== c.id) throw unsupported();
  if (typeof raw.repository.owner !== 'string' || typeof raw.repository.name !== 'string' || Buffer.from(raw.repository.owner).toString('utf8') !== raw.repository.owner || Buffer.from(raw.repository.name).toString('utf8') !== raw.repository.name || !c.root.endsWith('/' + encodeURIComponent(raw.repository.owner) + '/' + encodeURIComponent(raw.repository.name))) throw metadataBad();
  if (!['open', 'closed'].includes(raw.state)) throw metadataBad();
  return { id: metadataNumber(raw.id), number: metadataNumber(raw.number), title: text(raw.title, 1024), state: raw.state, updatedAt: timestamp(raw.updated_at) };
}
async function source(c: MetadataContext, number: number) {
  const raw = await c.read(`/issues/${number}`), issue = summary(raw, c, number);
  if (typeof raw.is_locked !== 'boolean' || !raw.user || typeof raw.user.login !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(raw.user.login)) throw metadataBad();
  const ids = (v: unknown) => metadataRows(v === null ? [] : v, 200, r => ({ id: metadataNumber(r.id) })).map(r => r.id).sort((a, b) => a - b);
  const invariant = JSON.stringify([issue.id, issue.number, issue.title, issue.state, text(raw.body, 65536, true), metadataNumber(raw.user.id), raw.user.login, timestamp(raw.created_at), ids(raw.labels), ids(raw.assignees), raw.milestone === null ? null : metadataNumber(raw.milestone?.id)]);
  return { issue, locked: raw.is_locked as boolean, invariant };
}
function rows(raw: unknown, c: MetadataContext, max: number) {
  const list = metadataRows(raw, max, r => summary(r, c)); if (new Set(list.map(r => r.number)).size !== list.length) throw metadataBad(); return list;
}
async function relationList(c: MetadataContext, number: number, kind: 'dependencies' | 'blocks') {
  const all: RelatedIssue[] = [];
  for (let page = 1; page <= 3; page++) {
    await access(c, false); const raw = await c.read(`/issues/${number}/${kind}?limit=50&page=${page}`), list = rows(raw, c, 50);
    if (!list.length) return all.sort((a, b) => a.number - b.number);
    if (page === 3) throw metadataLimit(); all.push(...list);
    if (new Set(all.map(r => r.id)).size !== all.length || new Set(all.map(r => r.number)).size !== all.length) throw metadataBad();
  }
  throw metadataLimit();
}
export async function issueRelations(c: MetadataContext, number: number): Promise<IssueRelations> {
  await access(c, false); const before = await source(c, number);
  const observe = async () => ({ dependencies: await relationList(c, number, 'dependencies'), blocks: await relationList(c, number, 'blocks') });
  const first = await observe(), second = await observe(), after = await source(c, number); await access(c, false);
  if (JSON.stringify(first) !== JSON.stringify(second) || JSON.stringify(before) !== JSON.stringify(after)) throw changed();
  return { issue: after.issue, ...second, complete: true, nonAtomic: true };
}
async function governance(c: MetadataContext, number: number) {
  await access(c, true); const s = await source(c, number), pins = rows(await c.read('/issues/pinned'), c, 100); await access(c, true);
  if (pins.some(p => (p.id === s.issue.id || p.number === number) && (p.id !== s.issue.id || p.number !== number))) throw metadataBad();
  if (pins.some(p => p.number === number && (p.id !== s.issue.id || p.title !== s.issue.title || p.state !== s.issue.state || p.updatedAt !== s.issue.updatedAt))) throw changed();
  const revision = createHash('sha256').update(JSON.stringify([c.id, s, pins])).digest('hex');
  const snapshot: IssueGovernance = { issue: s.issue, locked: s.locked, pinned: pins.some(p => p.id === s.issue.id), pins, revision, nonAtomic: true }; return { snapshot, invariant: s.invariant };
}
export async function issueGovernance(c: MetadataContext, number: number): Promise<IssueGovernance> { return (await governance(c, number)).snapshot; }
export async function changeIssueGovernance(c: MetadataContext, number: number, action: 'lock' | 'pin', raw: unknown): Promise<IssueGovernance> {
  const field = action === 'lock' ? 'locked' : 'pinned', input = metadataInput(raw, ['expectedRevision', 'confirm', 'nonAtomic', field]);
  if (typeof input.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(input.expectedRevision) || input.confirm !== true || input.nonAtomic !== true || typeof input[field] !== 'boolean') throw metadataInvalid();
  const before = await governance(c, number); if (before.snapshot.revision !== input.expectedRevision) throw changed();
  if (before.snapshot[field] === input[field]) throw new PortalError(409, 'ISSUE_GOVERNANCE_NO_CHANGE', '讨论已处于此状态，没有派发操作。');
  const latest = await governance(c, number); await access(c, true); if (latest.snapshot.revision !== input.expectedRevision) throw changed();
  try {
    const r = await c.adapter.request(c.root + `/issues/${number}/${action}`, c.identity, { method: action === 'lock' ? input[field] ? 'PUT' : 'DELETE' : input[field] ? 'POST' : 'DELETE', ...(action === 'lock' && input[field] ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}) });
    if (r.status !== 204) throw metadataBad();
    const after = await governance(c, number), a = after.snapshot, b = before.snapshot;
    const withoutSubject = (pins: RelatedIssue[]) => pins.filter(p => p.id !== b.issue.id);
    const normalizeSubjectTime = (pins: RelatedIssue[]) => pins.map(p => p.id === b.issue.id ? { ...p, updatedAt: b.issue.updatedAt } : p);
    if (after.invariant !== before.invariant || a[field] !== input[field] || (action === 'lock' ? a.pinned !== b.pinned || JSON.stringify(normalizeSubjectTime(a.pins)) !== JSON.stringify(b.pins) : a.locked !== b.locked || JSON.stringify(withoutSubject(a.pins)) !== JSON.stringify(withoutSubject(b.pins)))) throw metadataBad();
    await access(c, true); c.recordWrite('issue.governance.' + action, `${number}:${String(input[field])}:non-atomic`); return a;
  } catch { throw new PortalError(503, 'ISSUE_GOVERNANCE_UNCERTAIN', '讨论治理状态可能已改变，请只读核对原Issue和置顶列表，不要自动重试或反向恢复。'); }
}
