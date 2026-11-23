import type { ProjectCustomState, ProjectFieldCard, ProjectFieldValue } from '../shared/project-custom-fields';
import type { ProjectFieldRule, ProjectFieldRuleTrigger } from '../shared/project-field-rules';
import { projectFieldChanged, projectFieldId, projectFieldInvalid, projectFieldText, projectFieldValue } from './project-custom-fields';
import { projectRequiredValues } from './project-required';
import { PortalError } from './domain';
import { projectAssignee, type ProjectAssignee } from './project-assignee-contract';

function object(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || keys.some(key => !Object.hasOwn(raw, key))) throw projectFieldInvalid();
  return raw as Record<string, unknown>;
}
export function projectFieldRules(raw: unknown, state: ProjectCustomState): ProjectFieldRule[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > 20) throw projectFieldInvalid();
  let actions = 0; const ids = new Set<string>();
  return raw.map(item => {
    const r = object(item, ['id', 'name', 'trigger', 'kind', 'actions', ...(Object.hasOwn(item ?? {}, 'assignee') ? ['assignee'] : [])]), id = projectFieldId(r.id), name = projectFieldText(r.name), assignee = Object.hasOwn(r, 'assignee') ? projectAssignee(r.assignee) : undefined;
    if (ids.has(id) || !['member-added', 'closed', 'reopened', 'merged'].includes(r.trigger as string) || !['any', 'issue', 'pull'].includes(r.kind as string) || r.trigger === 'merged' && r.kind === 'issue' || !Array.isArray(r.actions) || !r.actions.length && !assignee || (actions += r.actions.length + (assignee ? 1 : 0)) > 20) throw projectFieldInvalid();
    ids.add(id); const fields = new Set<string>();
    const result: ProjectFieldRule = { id, name, trigger: r.trigger as ProjectFieldRuleTrigger, kind: r.kind as ProjectFieldRule['kind'], ...(assignee ? { assignee } : {}), actions: r.actions.map(raw => {
      const a = object(raw, raw?.mode === 'fill-missing' ? ['fieldId', 'mode', 'value'] : ['fieldId', 'mode', 'from', 'to']), fieldId = projectFieldId(a.fieldId), field = state.fields.find(f => f.id === fieldId);
      if (fields.has(fieldId) || !field || field.archived) throw projectFieldInvalid(); fields.add(fieldId);
      if (a.mode === 'fill-missing') return { fieldId, mode: a.mode, value: projectFieldValue(field, a.value, true) };
      if (a.mode !== 'transition') throw projectFieldInvalid();
      return { fieldId, mode: a.mode, from: projectFieldValue(field, a.from), to: projectFieldValue(field, a.to, true) };
    }) };
    return result;
  });
}
export function automaticProjectRulePatch(state: ProjectCustomState, card: Omit<ProjectFieldCard, 'values'>, raw: ProjectFieldRule[], trigger: ProjectFieldRuleTrigger | ProjectFieldRuleTrigger[]): { values: Record<string, ProjectFieldValue>; ruleIds: string[]; assignee?: ProjectAssignee } {
  const triggers = Array.isArray(trigger) ? trigger : [trigger];
  if (!triggers.length || triggers.length > 4 || new Set(triggers).size !== triggers.length || triggers.some(t => !['member-added', 'closed', 'reopened', 'merged'].includes(t))) throw projectFieldInvalid();
  const rules = projectFieldRules(raw, state), old = state.cards[card.id];
  if (old && (old.number !== card.number || old.kind !== card.kind)) throw projectFieldChanged();
  const values: Record<string, ProjectFieldValue> = {}, ruleIds: string[] = [];
  let assignee: ProjectAssignee | undefined;
  for (const rule of rules) {
    if (!triggers.includes(rule.trigger) || rule.kind !== 'any' && rule.kind !== card.kind || rule.trigger === 'merged' && card.kind !== 'pull') continue;
    ruleIds.push(rule.id);
    if (rule.assignee) {
      if (assignee && JSON.stringify(assignee) !== JSON.stringify(rule.assignee)) throw new PortalError(409, 'PROJECT_FIELD_RULE_CONFLICT', '匹配规则给出不同负责人；不会按顺序覆盖。');
      assignee = rule.assignee;
    }
    for (const action of rule.actions) {
      const before = old?.values[action.fieldId]; let next: ProjectFieldValue;
      if (action.mode === 'fill-missing') {
        if (before !== undefined || old && (old.cleared === undefined || old.cleared.includes(action.fieldId))) continue;
        next = action.value;
      } else {
        if (before === undefined || JSON.stringify(before) !== JSON.stringify(action.from)) continue;
        next = action.to;
      }
      if (Object.hasOwn(values, action.fieldId) && JSON.stringify(values[action.fieldId]) !== JSON.stringify(next)) throw new PortalError(409, 'PROJECT_FIELD_RULE_CONFLICT', '匹配规则对同一字段给出不同结果；不会按顺序覆盖。');
      values[action.fieldId] = next;
    }
  }
  for (const id of Object.keys(values)) if (JSON.stringify(old?.values[id]) === JSON.stringify(values[id])) delete values[id];
  if (ruleIds.length) projectRequiredValues(state.fields, { ...old?.values, ...values });
  return { values, ruleIds, ...(assignee ? { assignee } : {}) };
}
