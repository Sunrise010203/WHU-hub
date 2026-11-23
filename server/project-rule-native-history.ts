import { isDeepStrictEqual } from 'node:util';
import type { ProjectEventHistory } from './project-event-store';
import type { IssueFact } from './project-event-contract';
import type { ProjectAssigneeIntent, ProjectAssigneeProof } from './project-assignee-contract';
import { PortalError } from './domain';

const changed = () => new PortalError(409, 'PROJECT_FIELD_RULE_OBSERVATION_CHANGED', '原生分配后未证明只有本次负责人的精确事实变化；不会认证或重放。');
function comparable(fact: IssueFact | null) {
  // The native feed gives a nonmerged PR a fresh zero-time conversion on every observation.
  if (fact?.is_pull && !fact.has_merged) { const { merged_unix, ...rest } = fact; return rest; }
  return fact;
}
// Both inputs must be complete manifest-validated ProjectEventStore.history snapshots.
export function proveProjectRuleAssignmentHistory(before: ProjectEventHistory, after: ProjectEventHistory, current: IssueFact | undefined, intent: ProjectAssigneeIntent, proof: ProjectAssigneeProof): void {
  if (!current || current.id !== intent.target_id || current.index !== intent.number || current.is_pull !== (intent.kind === 'pull') || !isDeepStrictEqual(before.stream, after.stream) || before.checkpoint.epoch !== after.checkpoint.epoch || before.checkpoint.coverageObservedUnix !== after.checkpoint.coverageObservedUnix || !after.checkpoint.caughtUp || !isDeepStrictEqual(before.baseline, after.baseline) || !isDeepStrictEqual(before.events, after.events.slice(0, before.events.length))) throw changed();
  if (!proof.applied) {
    if (!isDeepStrictEqual(before.head, after.head) || !isDeepStrictEqual(current.assignee_ids, proof.assigneeIds)) throw changed();
    return;
  }
  const row = after.events[before.events.length], e = row?.event;
  if (current.assignee_ids.length || after.events.length !== before.events.length + 1 || after.head.ordinal !== before.head.ordinal + 1 || row?.ordinal !== after.head.ordinal || e?.kind !== 'issue.updated' || e.project_id !== 0 || e.issue_id !== intent.target_id || !isDeepStrictEqual(comparable(e.before as IssueFact | null), comparable(current)) || !isDeepStrictEqual(comparable(e.after as IssueFact | null), comparable({ ...current, assignee_ids: proof.assigneeIds }))) throw changed();
}
