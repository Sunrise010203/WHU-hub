import { PortalError } from './domain';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import type { NativeMembershipContext, NativeMembershipColumn, NativeMembershipRow, NativeMembershipIssue } from '../shared/project-membership';
export interface MembershipSelection { repositoryId: number; owner: string; repository: string; projectId: number; targetId: number }
export interface MembershipResponse { status: number; headers: Headers; data: unknown }
const bad = () => new PortalError(502, 'INVALID_PROJECT_MEMBERSHIP_RESPONSE', '代码服务未返回完整且可核对的原生项目成员上下文。');
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const positive = (v: unknown): v is number => integer(v) && v > 0;
const nonnegative = (v: unknown): v is number => integer(v) && v >= 0;
const digest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
function fields(v: any, keys: string[]): Record<string, any> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v, k))) throw bad(); return v;
}
function text(v: unknown, max: number, multiline = false): string {
  if (typeof v !== 'string' || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/ : /[\x00-\x1f\x7f-\x9f]/).test(v)) throw bad(); return v;
}
function list<T>(raw: unknown, max: number, decode: (v: unknown) => T, compare: (a: T, b: T) => number): T[] {
  if (!Array.isArray(raw) || raw.length > max) throw bad(); const values = raw.map(decode);
  if (values.some((v, i) => i > 0 && compare(values[i - 1], v) >= 0)) throw bad(); return values;
}
function member(raw: unknown): NativeMembershipRow {
  const v = fields(raw, ['id', 'issue_id', 'project_id', 'stored_column_id', 'unassigned', 'column_id', 'sorting']);
  if (![v.id, v.issue_id, v.project_id].every(positive) || !nonnegative(v.stored_column_id) || typeof v.unassigned !== 'boolean' || typeof v.sorting !== 'string' || v.sorting.length > 20 || !/^(0|-?[1-9][0-9]*)$/.test(v.sorting)) throw bad();
  const rank = BigInt(v.sorting); if (rank < -9223372036854775808n || rank > 9223372036854775807n) throw bad();
  if (v.unassigned ? v.column_id !== null || v.stored_column_id !== 0 : !positive(v.column_id) || v.stored_column_id > 0 && v.stored_column_id !== v.column_id) throw bad();
  return v as NativeMembershipRow;
}

export function parseMembershipContext(response: MembershipResponse, selection: MembershipSelection): NativeMembershipContext {
  if (response.status !== 200) throw bad();
  if (response.headers.get('X-Gitea-Project-Membership') !== 'guarded-v1' || response.headers.get('X-Gitea-Project-Membership-Access') !== 'unit-v1') throw new PortalError(422, 'PROJECT_MEMBERSHIP_UNSUPPORTED', '当前代码服务未证明可靠项目成员能力，不会降级为旧写接口。');
  if (response.headers.get('Cache-Control') !== 'no-store, private' || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get('Content-Type') || '') || !(response.data instanceof Uint8Array) || response.data.byteLength > 8 * 1024 * 1024) throw bad();
  let decoded: unknown;
  try { decoded = parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(response.data)); } catch { throw bad(); }
  return decodeMembershipContext(decoded, selection);
}
export function decodeMembershipContext(decoded: unknown, selection: MembershipSelection): NativeMembershipContext {
  const v = fields(decoded, ['capability', 'projects_write', 'repository_id', 'owner', 'repository', 'repository_archived', 'project_id', 'exists', 'project', 'columns', 'members', 'other_memberships', 'issues', 'target_id', 'revision', 'complete']);
  if (v.capability !== 'project-membership-guarded-v1' || v.complete !== true || typeof v.projects_write !== 'boolean' || !digest(v.revision) || typeof v.repository_archived !== 'boolean' || typeof v.exists !== 'boolean' || !positive(v.repository_id) || !positive(v.project_id) || !nonnegative(v.target_id)) throw bad();
  if (v.repository_id !== selection.repositoryId || v.owner !== selection.owner || v.repository !== selection.repository || v.project_id !== selection.projectId || v.target_id !== selection.targetId) throw bad();
  const owner = text(v.owner, 100), repository = text(v.repository, 255);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(owner) || !repository || /[\\/?#]/.test(repository) || ['.', '..'].includes(repository)) throw bad();
  let project = null;
  if (v.exists) {
    const p = fields(v.project, ['id', 'repository_id', 'creator_id', 'title', 'description', 'is_closed', 'template_type', 'card_type', 'created_unix', 'updated_unix', 'closed_date_unix']);
    if (p.id !== v.project_id || p.repository_id !== v.repository_id || !nonnegative(p.creator_id) || typeof p.is_closed !== 'boolean' || ![0, 1, 2].includes(p.template_type) || ![0, 1].includes(p.card_type) || ![p.created_unix, p.updated_unix, p.closed_date_unix].every(integer)) throw bad();
    text(p.title, 4096); text(p.description, 4 * 1024 * 1024, true); project = p as NativeMembershipContext['project'];
  } else if (v.project !== null) throw bad();
  const columns = list<NativeMembershipColumn>(v.columns, 127, raw => {
    const c = fields(raw, ['id', 'project_id', 'creator_id', 'title', 'color', 'default', 'sorting', 'created_unix', 'updated_unix']);
    if (!positive(c.id) || c.project_id !== v.project_id || !nonnegative(c.creator_id) || typeof c.default !== 'boolean' || !integer(c.sorting) || c.sorting < -128 || c.sorting > 127 || ![c.created_unix, c.updated_unix].every(integer)) throw bad();
    text(c.title, 4096); text(c.color, 7); if (c.color !== '' && !/^#[a-f0-9]{6}$/i.test(c.color)) throw bad(); return c as NativeMembershipColumn;
  }, (a, b) => a.sorting - b.sorting || a.id - b.id);
  const columnIds = new Map(columns.map(c => [c.id, c])), defaults = columns.filter(c => c.default);
  if (columnIds.size !== columns.length || defaults.length > 1) throw bad();
  const members = list(v.members, 1000, member, (a, b) => a.id - b.id);
  const other_memberships = list(v.other_memberships, 10000, member, (a, b) => a.id - b.id);
  if (members.length + other_memberships.length > 10000 || !v.exists && (columns.length !== 0 || members.length !== 0)) throw bad();
  const issueIds = new Set<number>(v.target_id > 0 ? [v.target_id] : []), rowIds = new Set<number>(), pairs = new Set<string>(), projectIds = new Set<number>([v.project_id]);
  for (const r of members) {
    if (r.project_id !== v.project_id || r.column_id !== null && (!columnIds.has(r.column_id) || r.stored_column_id === 0 && defaults[0]?.id !== r.column_id)) throw bad();
    issueIds.add(r.issue_id);
  }
  for (const r of [...members, ...other_memberships]) {
    const key = `${r.project_id}:${r.issue_id}`;
    if (rowIds.has(r.id) || pairs.has(key) || !issueIds.has(r.issue_id)) throw bad();
    rowIds.add(r.id); pairs.add(key); projectIds.add(r.project_id);
  }
  if (other_memberships.some(r => r.project_id === v.project_id) || projectIds.size > 100) throw bad();
  const numbers = new Set<number>();
  const issues = list<NativeMembershipIssue>(v.issues, 1001, raw => {
    const e = fields(raw, ['issue', 'content_sha256', 'updated_unix']), n = fields(e.issue, ['id', 'repository_id', 'owner', 'repository', 'number', 'kind', 'title', 'state']);
    if (!positive(n.id) || !positive(n.number) || !issueIds.has(n.id) || numbers.has(n.number) || n.repository_id !== v.repository_id || n.owner !== owner || n.repository !== repository || !['issue', 'pull'].includes(n.kind) || !['open', 'closed'].includes(n.state) || !digest(e.content_sha256) || !integer(e.updated_unix)) throw bad();
    text(n.title, 4096); numbers.add(n.number); return e as NativeMembershipIssue;
  }, (a, b) => a.issue.id - b.issue.id);
  if (issues.length !== issueIds.size) throw bad();
  return { capability: v.capability, projects_write: v.projects_write, repository_id: v.repository_id, owner, repository, repository_archived: v.repository_archived, project_id: v.project_id, exists: v.exists, project, columns, members, other_memberships, issues, target_id: v.target_id, revision: v.revision, complete: true };
}
