import type { ProjectRuleEventObservation } from './project-field-rule-events';
import type { NativeMembershipContext } from '../shared/project-membership';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

export function projectRuleCurrentMatches(current: ProjectRuleEventObservation['current'], native: NativeMembershipContext): boolean {
  const p = current.project, n = native.project;
  return !!p && !!n && native.exists && isDeepStrictEqual([p.id, p.repo_id, p.title, p.description_sha256, p.creator_id, p.is_closed, p.template_type, p.card_type], [n.id, n.repository_id, n.title, createHash('sha256').update(n.description).digest('hex'), n.creator_id, n.is_closed, n.template_type, n.card_type]) && isDeepStrictEqual(current.members.map(m => [m.id, m.issue_id, m.project_id, m.column_id, m.sorting, m.unassigned]), native.members.map(m => [m.id, m.issue_id, m.project_id, m.stored_column_id, m.sorting, m.unassigned])) && isDeepStrictEqual(current.issues.map(i => [i.id, i.index, i.is_pull, i.is_closed]), native.issues.map(i => [i.issue.id, i.issue.number, i.issue.kind === 'pull', i.issue.state === 'closed']));
}
