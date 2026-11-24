import type { ProjectEventHistory } from './project-event-store';
import type { ProjectFact, MemberFact, IssueFact } from './project-event-contract';
import type { ProjectFieldCard } from '../shared/project-custom-fields';
import type { ProjectFieldRuleTrigger } from '../shared/project-field-rules';
import { isDeepStrictEqual } from 'node:util';
import { PortalError } from './domain';
import type { EventFact, EventRecord, FactKind, ColumnFact } from './project-event-contract';

export interface ProjectRuleEventObservation {
  target: Omit<ProjectFieldCard, 'values'> | 'ignored' | 'stale'; triggers: ProjectFieldRuleTrigger[];
  current: { project: ProjectFact | null; members: MemberFact[]; issues: IssueFact[] };
}
const unavailable = () => new PortalError(409, 'PROJECT_FIELD_RULE_HISTORY_UNAVAILABLE', '事件发生时的成员或完整事实链无法证明；不会从当前成员倒推。');
function comparable(kind: FactKind, value: EventFact) {
  if (kind === 'membership') { const { is_closed, time_estimate, ...row } = value as MemberFact; return row; }
  if (kind === 'issue' && (value as IssueFact).is_pull && !(value as IssueFact).has_merged) { const { merged_unix, ...row } = value as IssueFact; return row; }
  return value;
}
function triggers(event: EventRecord): ProjectFieldRuleTrigger[] {
  if (event.kind === 'membership.created') return ['member-added'];
  if (event.kind !== 'issue.updated') return [];
  const before = event.before as IssueFact, after = event.after as IssueFact, result: ProjectFieldRuleTrigger[] = [];
  if (!before.is_closed && after.is_closed) result.push('closed');
  if (before.is_closed && !after.is_closed) result.push('reopened');
  if (before.is_pull && before.pull_known && after.pull_known && !before.has_merged && after.has_merged && after.is_closed) result.push('merged');
  return result;
}
// Input must come from ProjectEventStore.history: this validates replay semantics, not its manifest hash.
export function observeProjectRuleEvent(history: ProjectEventHistory, project: number, ordinal: number): ProjectRuleEventObservation {
  if (ordinal < 1) throw unavailable(); return observeProjectRuleHistory(history, project, ordinal);
}
export function observeProjectRuleCurrent(history: ProjectEventHistory, project: number): ProjectRuleEventObservation['current'] { return observeProjectRuleHistory(history, project, 0).current; }
function observeProjectRuleHistory(history: ProjectEventHistory, project: number, ordinal: number): ProjectRuleEventObservation {
  if (!Number.isSafeInteger(project) || project <= 0 || !Number.isSafeInteger(ordinal) || ordinal < 0 || ordinal > history.head.ordinal || !history.checkpoint.caughtUp || history.events.length !== history.head.ordinal || history.events.length > 10000 || history.baseline.length > 10000 || Buffer.byteLength(JSON.stringify(history)) > 16 * 1024 * 1024) throw unavailable();
  const maps: Record<FactKind, Map<number, EventFact>> = { project: new Map(), column: new Map(), membership: new Map(), issue: new Map() }, seen = new Set<string>(), keys = new Set<string>();
  for (const b of history.baseline) { const id = b.kind + ':' + b.entity_id; if (seen.has(id) || keys.has(b.key) || b.fact.id !== b.entity_id) throw unavailable(); seen.add(id); keys.add(b.key); maps[b.kind].set(b.entity_id, b.fact); }
  const snapshot = () => {
    const p = maps.project.get(project) as ProjectFact | undefined, members = [...maps.membership.values()].filter(m => (m as MemberFact).project_id === project) as MemberFact[], issues: IssueFact[] = [], ids = new Set<number>();
    if (members.length > 1000) throw unavailable();
    for (const m of members) {
      const i = maps.issue.get(m.issue_id) as IssueFact | undefined;
      if (!p || !i || i.repo_id !== history.stream.repository || m.repo_id !== i.repo_id || m.issue_index !== i.index || m.is_pull !== i.is_pull || ids.has(i.id) || m.column_id > 0 && (maps.column.get(m.column_id) as ColumnFact)?.project_id !== project || i.has_merged && (!i.is_pull || !i.pull_known || !i.is_closed)) throw unavailable();
      ids.add(i.id); issues.push(i);
    }
    return structuredClone({ project: p || null, members: members.sort((a, b) => a.id - b.id), issues: issues.sort((a, b) => a.id - b.id) });
  };
  let selected: MemberFact | undefined, issue: IssueFact | undefined, matched: ProjectFieldRuleTrigger[] = [], stale = false;
  for (const [index, row] of history.events.entries()) {
    if (row.ordinal !== index + 1 || keys.has(row.event.key)) throw unavailable(); keys.add(row.event.key);
    const e = row.event, kind = e.kind.split('.')[0] as FactKind, value = e.after || e.before; if (!value || !maps[kind]) throw unavailable();
    const old = maps[kind].get(value.id), id = kind + ':' + value.id;
    if (e.before ? !old || !isDeepStrictEqual(comparable(kind, old), comparable(kind, e.before)) : old || seen.has(id)) throw unavailable();
    if (e.after) { maps[kind].set(value.id, e.after); seen.add(id); } else maps[kind].delete(value.id);
    if (row.ordinal === ordinal) {
      matched = triggers(e); const at = snapshot();
      if (matched.length && at.project && !at.project.is_closed) {
        selected = at.members.find(m => m.issue_id === e.issue_id && (e.kind !== 'membership.created' || m.id === value.id));
        issue = at.issues.find(i => i.id === e.issue_id);
      }
    } else if (row.ordinal > ordinal && issue && !matched.includes('member-added') && e.issue_id === issue.id && kind === 'issue') {
      const before = e.before as IssueFact | null, after = e.after as IssueFact | null;
      if (!after || before && (before.is_closed !== after.is_closed || before.has_merged !== after.has_merged)) stale = true;
    }
  }
  const current = snapshot();
  if (!selected || !issue) return { target: 'ignored', triggers: matched, current };
  const member = current.members.find(m => m.issue_id === issue.id), now = current.issues.find(i => i.id === issue.id);
  if (stale || !member || member.id !== selected.id || !now || now.index !== issue.index || now.is_pull !== issue.is_pull || !matched.includes('member-added') && (now.is_closed !== issue.is_closed || now.has_merged !== issue.has_merged)) return { target: 'stale', triggers: matched, current };
  return { target: { id: issue.id, number: issue.index, kind: issue.is_pull ? 'pull' : 'issue' }, triggers: matched, current };
}
