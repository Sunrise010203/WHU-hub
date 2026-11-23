import type { ProjectAssignee, ProjectAssigneeIntent, ProjectAssigneeProof, ProjectAssigneeObservation } from './project-assignee-contract';
import type { ProjectCustomState, ProjectFieldCard, ProjectFieldValue } from '../shared/project-custom-fields';
import { projectFieldChanged, projectFieldInvalid, projectFieldValue } from './project-custom-fields';
import { projectRecurringCalendar } from './project-recurring';
import { projectRequiredValues } from './project-required';
export interface ProjectAutomationPolicy { revision: number; actor: number; stream: string; epoch: string; after: number; enabled: boolean; defaults: boolean; iterations: string[]; assignee?: ProjectAssignee }
export interface ProjectAutomationReceipt { key: string; ordinal: number; status: 'applied' | 'verified' | 'unknown' | 'acknowledged' | 'unchanged' | 'ignored' | 'stale'; ruleRevision: number; fieldRevision: number; nativeRevision: string; assignment?: ProjectAssigneeIntent; assignmentResult?: ProjectAssigneeProof; resolution?: { priorStatus: 'applied' | 'unknown'; fieldRevision: number; nativeRevision: string; actor: number; originalAuthorizationCertified: false; assignment?: ProjectAssigneeObservation } }
export function automaticProjectFieldPatch(state: ProjectCustomState, card: Omit<ProjectFieldCard, 'values'>, defaults: boolean, iterations: string[], observedUnix: number): Record<string, ProjectFieldValue> {
  if (typeof defaults !== 'boolean' || !Number.isSafeInteger(observedUnix) || observedUnix <= 0 || new Set(iterations).size !== iterations.length || iterations.length > 20) throw projectFieldInvalid();
  const on = new Date(observedUnix * 1000).toISOString().slice(0, 10); if (!/^[0-9]{4}-/.test(on)) throw projectFieldInvalid();
  const old = state.cards[card.id]; if (old && (old.number !== card.number || old.kind !== card.kind)) throw projectFieldChanged();
  for (const id of iterations) { const f = state.fields.find(f => f.id === id); if (!f || f.archived || !['iteration', 'recurring_iteration'].includes(f.type)) throw projectFieldChanged(); }
  const values = { ...old?.values }, patch: Record<string, ProjectFieldValue> = {};
  for (const field of state.fields) {
    if (field.archived || values[field.id] !== undefined || old && (old.cleared === undefined || old.cleared.includes(field.id))) continue;
    let value: ProjectFieldValue | undefined;
    if (iterations.includes(field.id)) value = field.type === 'iteration' ? field.iterations!.find(p => !p.archived && p.startDate <= on && on < p.endDate)?.id : projectRecurringCalendar(field, { on }).period?.index;
    else if (defaults) value = field.defaultValue;
    if (value !== undefined) patch[field.id] = values[field.id] = projectFieldValue(field, value, true);
  }
  projectRequiredValues(state.fields, values); return patch;
}
