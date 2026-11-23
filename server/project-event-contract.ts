import { PortalError } from './domain';
import { parseNativeReviewJSON } from './native-review-thread-contract';

export interface EventSelection { actorId: number; repositoryId: number; cursor?: string; epoch?: string; coverageObservedUnix?: number }
export interface ProjectFact { id: number; repo_id: number; title: string; description_sha256: string; owner_id: 0; creator_id: number; is_closed: boolean; template_type: number; card_type: number; type: 2 }
export interface ColumnFact { id: number; project_id: number; repo_id: number; title: string; default: boolean; sorting: number; color: string; creator_id: number }
export interface MemberFact { id: number; project_id: number; issue_id: number; repo_id: number; column_id: number; sorting: string; unassigned: boolean; issue_known: true; issue_index: number; is_pull: boolean; is_closed: boolean; time_estimate: string }
export interface IssueFact { id: number; repo_id: number; index: number; is_pull: boolean; is_closed: boolean; closed_unix: number; time_estimate: string; assignee_ids: number[]; pull_known: boolean; has_merged: boolean; merged_unix: number }
export type EventFact = ProjectFact | ColumnFact | MemberFact | IssueFact;
export type FactKind = 'project' | 'column' | 'membership' | 'issue';
export interface EventBaseline { key: string; kind: FactKind; entity_id: number; project_id: number; issue_id: number; data: string; fact: EventFact }
export interface EventRecord { key: string; kind: string; project_id: number; issue_id: number; before_data: string; after_data: string; observed_unix: number; before: EventFact | null; after: EventFact | null }
export interface ProjectEventPage { capability: 'project-events-guarded-v1'; actor_id: number; repository_id: number; epoch: string; coverage_observed_unix: number; baseline_present: boolean; baseline: EventBaseline[]; events: EventRecord[]; next_cursor: string; caught_up: boolean }
const bad = () => new PortalError(502, 'INVALID_PROJECT_EVENT_RESPONSE', '代码服务未返回完整且可核对的项目事实事件。');
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const positive = (v: unknown): v is number => integer(v) && v > 0;
const natural = (v: unknown): v is number => integer(v) && v >= 0;
const digest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
function fields(v: any, keys: string[]): Record<string, any> { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v, k))) throw bad(); return v; }
function text(v: unknown, max: number): asserts v is string { if (typeof v !== 'string' || Buffer.byteLength(v) > max || Buffer.from(v).toString('utf8') !== v || v.includes('\0')) throw bad(); }
export function validEventCursor(v: unknown): v is string { return typeof v === 'string' && v.length > 0 && v.length <= 2048 && /^[A-Za-z0-9_-]+$/.test(v) && Buffer.from(v, 'base64url').toString('base64url') === v; }
function json(raw: string, wide: string[] = []): any {
  parseNativeReviewJSON(raw);
  const parse = JSON.parse as (s: string, reviver: (key: string, value: any, context: { source?: string }) => any) => any;
  return parse(raw, (key, value, context) => {
    if (wide.includes(key) && typeof value !== 'number') throw bad();
    if (typeof value !== 'number') return value;
    if (!context?.source || !/^(0|-?[1-9][0-9]*)$/.test(context.source)) throw bad();
    if (wide.includes(key)) { const n = BigInt(context.source); if (n < -9223372036854775808n || n > 9223372036854775807n) throw bad(); return context.source; }
    if (!integer(value)) throw bad(); return value;
  });
}
function fact(raw: unknown, kind: FactKind, repository: number, project: number, issue: number): EventFact {
  text(raw, 64 * 1024); const v = json(raw, kind === 'membership' ? ['sorting', 'time_estimate'] : kind === 'issue' ? ['time_estimate'] : []);
  const keys: Record<FactKind, string[]> = {
    project: ['id', 'title', 'description_sha256', 'owner_id', 'repo_id', 'creator_id', 'is_closed', 'template_type', 'card_type', 'type'],
    column: ['id', 'project_id', 'repo_id', 'title', 'default', 'sorting', 'color', 'creator_id'],
    membership: ['id', 'issue_id', 'project_id', 'column_id', 'sorting', 'unassigned', 'issue_known', 'repo_id', 'issue_index', 'is_pull', 'is_closed', 'time_estimate'],
    issue: ['id', 'repo_id', 'index', 'is_pull', 'is_closed', 'closed_unix', 'time_estimate', 'assignee_ids', 'pull_known', 'has_merged', 'merged_unix'],
  };
  fields(v, keys[kind]); if (!positive(v.id) || v.repo_id !== repository || !natural(project) || !natural(issue)) throw bad();
  if (kind === 'issue' ? project !== 0 || v.id !== issue : !positive(project) || (kind === 'project' ? v.id !== project : v.project_id !== project) || (kind === 'membership' ? v.issue_id !== issue || !positive(issue) : issue !== 0)) throw bad();
  if (kind === 'project') {
    text(v.title, 64 * 1024);
    if (!digest(v.description_sha256) || v.owner_id !== 0 || v.type !== 2 || !natural(v.creator_id) || typeof v.is_closed !== 'boolean' || ![0, 1, 2].includes(v.template_type) || ![0, 1].includes(v.card_type)) throw bad();
  } else if (kind === 'column') {
    text(v.title, 64 * 1024); text(v.color, 7);
    if (v.color !== '' && !/^#[a-f0-9]{6}$/i.test(v.color) || typeof v.default !== 'boolean' || !integer(v.sorting) || v.sorting < -128 || v.sorting > 127 || !natural(v.creator_id)) throw bad();
  } else {
    if (typeof v.is_pull !== 'boolean' || typeof v.is_closed !== 'boolean' || typeof v.time_estimate !== 'string') throw bad();
    if (kind === 'membership') {
      if (!natural(v.column_id) || typeof v.unassigned !== 'boolean' || v.unassigned && v.column_id !== 0 || v.issue_known !== true || !positive(v.issue_index) || typeof v.sorting !== 'string') throw bad();
    } else {
      if (!positive(v.index) || !integer(v.closed_unix) || !integer(v.merged_unix) || typeof v.pull_known !== 'boolean' || typeof v.has_merged !== 'boolean' || !v.is_pull && (v.pull_known || v.has_merged || v.merged_unix !== 0) || !v.pull_known && (v.has_merged || v.merged_unix !== 0) || !Array.isArray(v.assignee_ids) || v.assignee_ids.some((id: unknown, i: number) => !positive(id) || i > 0 && v.assignee_ids[i - 1] >= id)) throw bad();
    }
  }
  return v;
}
function sameIdentity(a: EventFact, b: EventFact, kind: FactKind) {
  const keys = kind === 'membership' ? ['id', 'project_id', 'issue_id', 'repo_id', 'issue_index', 'is_pull'] : kind === 'column' ? ['id', 'project_id', 'repo_id'] : kind === 'issue' ? ['id', 'repo_id', 'index', 'is_pull'] : ['id', 'repo_id', 'owner_id', 'type'];
  if (keys.some(k => (a as any)[k] !== (b as any)[k])) throw bad();
}
function eventRecord(raw: unknown, repositoryId: number): EventRecord {
      const e = fields(raw, ['key', 'kind', 'project_id', 'issue_id', 'before_data', 'after_data', 'observed_unix']); if (!digest(e.key)) throw bad();
      if (typeof e.kind !== 'string' || !/^(project|column|membership|issue)\.(created|updated|deleted)$|^issue\.imported$/.test(e.kind) || !positive(e.observed_unix)) throw bad();
      text(e.before_data, 64 * 1024); text(e.after_data, 64 * 1024); if (Buffer.byteLength(e.before_data) + Buffer.byteLength(e.after_data) > 64 * 1024) throw bad();
      const [kind, action] = e.kind.split('.') as [FactKind, string], before = e.before_data === 'null' ? null : fact(e.before_data, kind, repositoryId, e.project_id, e.issue_id), after = e.after_data === 'null' ? null : fact(e.after_data, kind, repositoryId, e.project_id, e.issue_id);
      if (action === 'created' || action === 'imported' ? before !== null || after === null : action === 'deleted' ? before === null || after !== null : before === null || after === null || e.before_data === e.after_data) throw bad();
      if (before && after) sameIdentity(before, after, kind); return { ...e, before, after } as EventRecord;
}
export function storedProjectEvent(raw: string, repositoryId: number): EventRecord {
  try { text(raw, 512 * 1024); return eventRecord(json(raw), repositoryId); } catch { throw bad(); }
}
function baselineRecord(raw: unknown, repositoryId: number): EventBaseline {
  const b = fields(raw, ['key', 'kind', 'entity_id', 'project_id', 'issue_id', 'data']);
  if (!digest(b.key) || !['project', 'column', 'membership', 'issue'].includes(b.kind) || !positive(b.entity_id)) throw bad();
  const f = fact(b.data, b.kind, repositoryId, b.project_id, b.issue_id); if (f.id !== b.entity_id) throw bad();
  return { ...b, fact: f } as EventBaseline;
}
export function storedProjectBaseline(raw: string, repositoryId: number): EventBaseline {
  try { text(raw, 512 * 1024); return baselineRecord(json(raw), repositoryId); } catch { throw bad(); }
}
export function projectEventBaselineRelations(baseline: EventBaseline[]) {
  const projects = new Set(baseline.filter(b => b.kind === 'project').map(b => b.entity_id)), columns = new Map(baseline.filter(b => b.kind === 'column').map(b => [b.entity_id, b.project_id])), issues = new Map(baseline.filter(b => b.kind === 'issue').map(b => [b.entity_id, b.fact as IssueFact])), pairs = new Set<string>(), entities = new Set<string>();
  for (const b of baseline) {
    const entity = b.kind + ':' + b.entity_id; if (entities.has(entity)) throw bad(); entities.add(entity);
    if (b.kind !== 'issue' && !projects.has(b.project_id)) throw bad();
    if (b.kind === 'membership') { const m = b.fact as MemberFact, i = issues.get(m.issue_id), pair = `${m.project_id}:${m.issue_id}`; if (!i || i.index !== m.issue_index || i.is_pull !== m.is_pull || m.column_id > 0 && columns.get(m.column_id) !== m.project_id || pairs.has(pair)) throw bad(); pairs.add(pair); }
  }
}
export function parseProjectEventPage(response: { status: number; headers: Headers; data: unknown }, selection: EventSelection): ProjectEventPage {
  try {
    if (response.status !== 200 || response.headers.get('x-gitea-project-events') !== 'guarded-v1' || response.headers.get('cache-control') !== 'no-store, private' || !(response.data instanceof Uint8Array) || response.data.byteLength > 32 * 1024 * 1024 || !positive(selection.actorId) || !positive(selection.repositoryId)) throw bad();
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(response.data), v = fields(json(raw), ['capability', 'actor_id', 'repository_id', 'epoch', 'coverage_observed_unix', 'baseline_present', 'baseline', 'events', 'next_cursor', 'caught_up']);
    if (v.capability !== 'project-events-guarded-v1' || v.actor_id !== selection.actorId || v.repository_id !== selection.repositoryId || typeof v.epoch !== 'string' || !/^[A-Z2-7]{26}$/.test(v.epoch) || !positive(v.coverage_observed_unix) || typeof v.baseline_present !== 'boolean' || v.baseline_present !== (selection.cursor === undefined) || !validEventCursor(v.next_cursor) || typeof v.caught_up !== 'boolean') throw bad();
    if (selection.cursor !== undefined && (!validEventCursor(selection.cursor) || v.epoch !== selection.epoch || v.coverage_observed_unix !== selection.coverageObservedUnix)) throw bad();
    if (!Array.isArray(v.baseline) || v.baseline.length > 10000 || !v.baseline_present && v.baseline.length !== 0 || !Array.isArray(v.events) || v.events.length > 100) throw bad();
    const keys = new Set<string>(), entities = new Set<string>(); let baselineBytes = 0;
    const key = (k: unknown) => { if (!digest(k) || keys.has(k)) throw bad(); keys.add(k); };
    const baseline: EventBaseline[] = v.baseline.map((raw: unknown) => {
      const b = baselineRecord(raw, v.repository_id); key(b.key); const entity = b.kind + ':' + b.entity_id;
      if (entities.has(entity)) throw bad(); entities.add(entity); baselineBytes += Buffer.byteLength(b.data); if (baselineBytes > 16 * 1024 * 1024) throw bad(); return b;
    });
    projectEventBaselineRelations(baseline);
    const events = v.events.map((raw: unknown) => { const e = eventRecord(raw, v.repository_id); key(e.key); return e; });
    return { ...v, baseline, events } as ProjectEventPage;
  } catch { throw bad(); }
}
