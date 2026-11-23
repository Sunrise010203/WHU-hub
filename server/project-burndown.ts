import { isDeepStrictEqual } from 'node:util';
import type { ProjectBurndown, ProjectBurndownRequest, ProjectBurndownPoint } from '../shared/project-burndown';
import type { ProjectCustomState } from '../shared/project-custom-fields';
import type { ProjectEventHistory } from './project-event-store';
import type { ProjectFieldHistory } from './project-field-history';
import type { EventFact, FactKind, IssueFact, MemberFact, ProjectFact } from './project-event-contract';
import { PortalError } from './domain';
import { projectFieldDate, projectFieldId } from './project-custom-fields';
import { attachProjectFormulaValues, projectFormulaGraph } from './project-formulas';

export interface ProjectBurndownCalculation { chart: ProjectBurndown; current: { project: ProjectFact | null; members: MemberFact[]; issues: IssueFact[] }; fieldRevision?: number }
const unavailable = () => new PortalError(409, 'PROJECT_BURNDOWN_HISTORY_UNAVAILABLE', '历史覆盖、真实成员或状态变化不完整，无法计算燃尽；不会从当前值倒推。');
const clock = () => new PortalError(409, 'PROJECT_BURNDOWN_TIME_UNCERTAIN', '源观察时间倒退、越界或晚于当前观察，不能可靠分配UTC日。');
const missingEstimate = () => new PortalError(409, 'PROJECT_BURNDOWN_ESTIMATE_UNAVAILABLE', '当日实际估算、字段定义或值缺失/为负，无法计算完整燃尽；不会猜0或套用当前默认值。');
const invalid = () => new PortalError(400, 'INVALID_PROJECT_BURNDOWN', '燃尽需要明确有效UTC日期、最多366日及合法估算源。');
const limit = () => new PortalError(413, 'PROJECT_BURNDOWN_LIMIT', '完整燃尽超过容量，不会截断历史或成员。');
const day = 86400000;
function milliseconds(n: number) { const ms = n * 1000; if (!Number.isSafeInteger(ms) || ms <= 0 || !Number.isFinite(new Date(ms).getTime())) throw clock(); return ms; }
function memberRow(f: EventFact) { const { is_closed, time_estimate, ...row } = f as MemberFact; return row; }
function comparable(kind: FactKind, f: EventFact) {
  if (kind === 'membership') return memberRow(f);
  // Native MergedUnix is xorm:"updated" even while HasMerged=false. It is not a merge time then.
  if (kind === 'issue' && (f as IssueFact).is_pull && !(f as IssueFact).has_merged) { const { merged_unix, ...row } = f as IssueFact; return row; }
  return f;
}
function same(kind: FactKind, a: EventFact, b: EventFact) { return isDeepStrictEqual(comparable(kind, a), comparable(kind, b)); }
interface Amount { units: bigint; scale: number }
function decimal(n: number): Amount {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > Number.MAX_SAFE_INTEGER) throw missingEstimate();
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(n)); if (!m) throw missingEstimate();
  let scale = (m[2]?.length || 0) - Number(m[3] || 0), units = BigInt(m[1] + (m[2] || ''));
  if (scale < 0) { units *= 10n ** BigInt(-scale); scale = 0; } return { units, scale };
}
function formatted(units: bigint, scale: number) {
  if (!scale) return String(units); const raw = String(units).padStart(scale + 1, '0'), result = (raw.slice(0, -scale) + '.' + raw.slice(-scale)).replace(/0+$/, '').replace(/\.$/, ''); return result;
}
export function calculateProjectBurndown(history: ProjectEventHistory, projectId: number, request: ProjectBurndownRequest, fields?: ProjectFieldHistory, now = Date.now()): ProjectBurndownCalculation {
  if (!Number.isSafeInteger(projectId) || projectId <= 0 || !Number.isSafeInteger(now) || now <= 0) throw invalid();
  const from = Date.parse(projectFieldDate(request.from)), to = Date.parse(projectFieldDate(request.to));
  if (from > to || to > Math.floor(now / day) * day || (to - from) / day >= 366 || !['count', 'native-estimate', 'field'].includes(request.metric.type)) throw invalid();
  if (request.metric.type === 'field') projectFieldId(request.metric.fieldId);
  if (!history.checkpoint.caughtUp || !history.checkpoint.version || history.events.length !== history.head.ordinal) throw unavailable();
  if (history.baseline.length > 10000 || history.events.length > 10000) throw limit();
  if (Buffer.byteLength(JSON.stringify(history)) > 16 * 1024 * 1024) throw limit();
  const nativeStart = milliseconds(history.checkpoint.coverageObservedUnix), needsFields = request.metric.type === 'field';
  if (needsFields && !fields) throw unavailable();
  if (fields && needsFields && (fields.baseline.state.revision !== fields.coverage.fromRevision || fields.state.revision !== fields.head.revision || fields.events.length !== fields.head.revision - fields.coverage.fromRevision)) throw unavailable();
  const starts = needsFields ? Math.max(nativeStart, fields!.coverage.observedUnixMs) : nativeStart;
  if (starts > now) throw clock(); if (from < Math.floor(starts / day) * day) throw unavailable();
  const maps: Record<FactKind, Map<number, EventFact>> = { project: new Map(), column: new Map(), membership: new Map(), issue: new Map() }, seen = new Set<string>(), keys = new Set<string>();
  for (const b of history.baseline) { const id = b.kind + ':' + b.entity_id; if (seen.has(id) || keys.has(b.key) || b.fact.id !== b.entity_id) throw unavailable(); seen.add(id); keys.add(b.key); maps[b.kind].set(b.entity_id, structuredClone(b.fact)); }
  let last = nativeStart;
  for (const [index, { ordinal, event }] of history.events.entries()) { const time = milliseconds(event.observed_unix); if (ordinal !== index + 1 || keys.has(event.key)) throw unavailable(); keys.add(event.key); if (time < last || time > now) throw clock(); last = time; }
  if (needsFields) {
    last = fields!.coverage.observedUnixMs; if (!Number.isSafeInteger(last) || last <= 0 || last > now) throw clock();
    if (fields!.events.length > 10000 || Buffer.byteLength(JSON.stringify(fields)) > 16 * 1024 * 1024) throw limit();
    for (const [index, event] of fields!.events.entries()) { if (event.revision !== fields!.coverage.fromRevision + index + 1) throw unavailable(); if (!Number.isSafeInteger(event.observedUnixMs) || event.observedUnixMs < last || event.observedUnixMs > now) throw clock(); last = event.observedUnixMs; }
  }
  const fieldState = needsFields ? structuredClone(fields!.baseline.state) : undefined;
  let nativeAfter = 0, fieldAfter = 0;
  const advance = (through: number) => {
    while (nativeAfter < history.events.length && milliseconds(history.events[nativeAfter].event.observed_unix) <= through) {
      const e = history.events[nativeAfter++].event, kind = e.kind.split('.')[0] as FactKind, value = e.after || e.before; if (!value || !maps[kind]) throw unavailable();
      const old = maps[kind].get(value.id), id = kind + ':' + value.id;
      if (e.before ? !old || !same(kind, old, e.before) : old || seen.has(id)) throw unavailable();
      if (e.after) { maps[kind].set(value.id, structuredClone(e.after)); seen.add(id); } else maps[kind].delete(value.id);
    }
    while (needsFields && fieldAfter < fields!.events.length && fields!.events[fieldAfter].observedUnixMs <= through) {
      const e = fields!.events[fieldAfter++], delta = e.delta;
      if (delta.fields) { if (!isDeepStrictEqual(fieldState!.fields, delta.fields.before)) throw unavailable(); fieldState!.fields = structuredClone(delta.fields.after); }
      const changed = new Set<number>();
      for (const c of delta.cards) { if (changed.has(c.id) || !isDeepStrictEqual(fieldState!.cards[c.id] ?? null, c.before) || c.after && c.after.id !== c.id) throw unavailable(); changed.add(c.id); if (c.after) fieldState!.cards[c.id] = structuredClone(c.after); else delete fieldState!.cards[c.id]; }
      fieldState!.revision = e.revision;
    }
  };
  const selected = () => {
    const project = maps.project.get(projectId) as ProjectFact | undefined, members = [...maps.membership.values()].filter(m => (m as MemberFact).project_id === projectId) as MemberFact[];
    if (members.length > 1000) throw limit(); const ids = new Set<number>(), issues: IssueFact[] = [];
    for (const m of members) {
      const i = maps.issue.get(m.issue_id) as IssueFact | undefined;
      if (!project || !i || i.repo_id !== history.stream.repository || m.repo_id !== i.repo_id || m.issue_index !== i.index || m.is_pull !== i.is_pull || ids.has(i.id) || m.column_id > 0 && (maps.column.get(m.column_id) as any)?.project_id !== projectId || i.has_merged && (!i.is_pull || !i.pull_known || !i.is_closed)) throw unavailable();
      ids.add(i.id); issues.push(i);
    }
    return { project: project || null, members: members.sort((a, b) => a.id - b.id), issues: issues.sort((a, b) => a.id - b.id) };
  };
  const points: ProjectBurndownPoint[] = [];
  for (let date = from; date <= to; date += day) {
    const through = Math.min(date + day - 1, now); advance(through); const state = selected(); if (!state.project) throw unavailable();
    let formulas: ReturnType<typeof projectFormulaGraph> = [];
    if (needsFields) {
      const field = fieldState!.fields.find(f => f.id === (request.metric as { fieldId: string }).fieldId);
      if (!field || field.archived || !['number', 'formula'].includes(field.type)) throw missingEstimate(); formulas = projectFormulaGraph(fieldState!.fields);
    }
    const amounts = state.issues.map(i => {
      if (request.metric.type === 'count') return { issue: i, amount: { units: 1n, scale: 0 } };
      if (request.metric.type === 'native-estimate') { if (!/^(0|[1-9][0-9]*)$/.test(i.time_estimate)) throw missingEstimate(); return { issue: i, amount: { units: BigInt(i.time_estimate), scale: 0 } }; }
      const card = fieldState!.cards[i.id]; if (!card || card.id !== i.id || card.number !== i.index || card.kind !== (i.is_pull ? 'pull' : 'issue')) throw missingEstimate();
      const values = { ...card.values }; attachProjectFormulaValues(values, formulas); return { issue: i, amount: decimal(values[request.metric.fieldId] as number) };
    });
    const scale = Math.max(0, ...amounts.map(a => a.amount.scale)); let total = 0n, remaining = 0n;
    for (const { issue, amount } of amounts) { const units = amount.units * 10n ** BigInt(scale - amount.scale); total += units; if (!issue.is_closed) remaining += units; }
    const open = state.issues.filter(i => !i.is_closed).length;
    points.push({ date: new Date(date).toISOString().slice(0, 10), throughObservedUnixMs: through, partialStart: starts > date, partialEnd: date + day > now, members: state.issues.length, open, closed: state.issues.length - open, total: formatted(total, scale), remaining: formatted(remaining, scale), completed: formatted(total - remaining, scale) });
  }
  advance(now); const current = selected(); if (needsFields && !isDeepStrictEqual(fieldState, fields!.state)) throw unavailable();
  const chart: ProjectBurndown = { repositoryId: history.stream.repository, projectId, ...request, timezone: 'UTC', timeBasis: 'independent-source-observation-days', completion: 'native-closed-including-closed-unmerged-pulls', coverage: { native: { epoch: history.checkpoint.epoch, observedUnixMs: nativeStart }, ...(needsFields ? { fields: { epoch: fields!.epoch, observedUnixMs: fields!.coverage.observedUnixMs, fromRevision: fields!.coverage.fromRevision } } : {}), startsObservedUnixMs: starts, prehistoryCertified: false }, points, completeWithinCoverage: true, nonAtomic: true };
  if (Buffer.byteLength(JSON.stringify(chart)) > 256 * 1024) throw limit();
  return { chart, current, ...(needsFields ? { fieldRevision: fields!.head.revision } : {}) };
}
