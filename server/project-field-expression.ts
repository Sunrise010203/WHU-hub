import type { ProjectCustomField, ProjectFieldExpression, ProjectFieldSort, ProjectFieldValue } from '../shared/project-custom-fields';
import { projectJson } from './project-json';
import { projectAssignedPeriod, projectFieldChanged, projectFieldDate, projectFieldId, projectFieldInvalid, projectFieldSelection, projectFieldText, projectFieldValue } from './project-custom-fields';
import type { ProjectCombinedExpression } from '../shared/project-combined-expression';
import { missing } from './domain';

export function parseProjectFieldExpression(raw: unknown): ProjectFieldExpression {
  const value = projectJson(raw); let nodes = 0;
  const parse = (raw: unknown, depth: number): ProjectFieldExpression => {
    if (++nodes > 50 || depth > 6 || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw projectFieldInvalid();
    const r = raw as Record<string, unknown>, keys = Object.keys(r), exact = (wanted: string[]) => { if (keys.length !== wanted.length || keys.some(k => !wanted.includes(k))) throw projectFieldInvalid(); };
    for (const key of ['all', 'any'] as const) if (Object.hasOwn(r, key)) { exact([key]); if (!Array.isArray(r[key]) || !r[key].length || r[key].length > 10) throw projectFieldInvalid(); const children = r[key].map(v => parse(v, depth + 1)); return key === 'all' ? { all: children } : { any: children }; }
    if (Object.hasOwn(r, 'not')) { exact(['not']); return { not: parse(r.not, depth + 1) }; }
    const fieldId = projectFieldId(r.fieldId); if (r.op === 'empty') { exact(['fieldId', 'op']); return { fieldId, op: 'empty' }; }
    exact(['fieldId', 'op', 'value']); if (!['eq', 'contains', 'gt', 'gte', 'lt', 'lte', 'has_any', 'has_all', 'active_on', 'starts_before', 'starts_on_or_after'].includes(r.op as string)) throw projectFieldInvalid();
    let value: ProjectFieldValue; if (['active_on', 'starts_before', 'starts_on_or_after'].includes(r.op as string)) value = projectFieldDate(r.value); else if (Array.isArray(r.value)) value = projectFieldSelection(r.value); else if (typeof r.value === 'string') value = projectFieldText(r.value, 1024); else if (typeof r.value === 'number' && Number.isFinite(r.value) && Math.abs(r.value) <= Number.MAX_SAFE_INTEGER) value = r.value === 0 ? 0 : r.value; else throw projectFieldInvalid();
    if ((r.op === 'has_any' || r.op === 'has_all') && !Array.isArray(value)) throw projectFieldInvalid();
    return { fieldId, op: r.op as 'eq' | 'contains' | 'gt' | 'gte' | 'lt' | 'lte' | 'has_any' | 'has_all' | 'active_on' | 'starts_before' | 'starts_on_or_after', value };
  };
  return parse(value, 1);
}
export function projectExpressionUsesMulti(expr: ProjectFieldExpression | ProjectCombinedExpression | undefined): boolean {
  if (!expr) return false; if ('all' in expr || 'any' in expr) return ('all' in expr ? expr.all : expr.any).some(projectExpressionUsesMulti);
  if ('not' in expr) return projectExpressionUsesMulti(expr.not); return 'fieldId' in expr && expr.op !== 'empty' && (Array.isArray(expr.value) || expr.op === 'has_any' || expr.op === 'has_all');
}
export function projectExpressionUsesIterations(expr: ProjectFieldExpression | ProjectCombinedExpression | undefined): boolean {
  if (!expr) return false; if ('all' in expr || 'any' in expr) return ('all' in expr ? expr.all : expr.any).some(projectExpressionUsesIterations);
  if ('not' in expr) return projectExpressionUsesIterations(expr.not); return 'fieldId' in expr && ['active_on', 'starts_before', 'starts_on_or_after'].includes(expr.op);
}
export function parseProjectFieldSort(raw: unknown): ProjectFieldSort {
  if (typeof raw !== 'string') throw projectFieldInvalid(); const parts = raw.split(':'); if (parts.length !== 2 || !['asc', 'desc'].includes(parts[1])) throw projectFieldInvalid(); return { fieldId: projectFieldId(parts[0]), direction: parts[1] as 'asc' | 'desc' };
}
export function activeProjectField(fields: ProjectCustomField[], id: string): ProjectCustomField { const field = fields.find(f => f.id === id); if (!field) throw missing(); if (field.archived) throw projectFieldChanged(); return field; }
export function validateProjectFieldExpression(expr: ProjectFieldExpression, fields: ProjectCustomField[]): void {
  if ('all' in expr || 'any' in expr) { for (const child of 'all' in expr ? expr.all : expr.any) validateProjectFieldExpression(child, fields); return; }
  if ('not' in expr) { validateProjectFieldExpression(expr.not, fields); return; }
  const field = activeProjectField(fields, expr.fieldId); if (expr.op === 'empty') return;
  if (['active_on', 'starts_before', 'starts_on_or_after'].includes(expr.op)) { if (field.type !== 'iteration' && field.type !== 'recurring_iteration') throw projectFieldInvalid(); projectFieldDate(expr.value); return; }
  if ((expr.op === 'has_any' || expr.op === 'has_all') && field.type !== 'multi_select') throw projectFieldInvalid();
  if (expr.op === 'contains' && field.type !== 'text' || ['gt', 'gte', 'lt', 'lte'].includes(expr.op) && field.type !== 'number' && field.type !== 'date' && field.type !== 'formula') throw projectFieldInvalid();
  projectFieldValue(field, expr.value);
}
export function matchesProjectFieldExpression(expr: ProjectFieldExpression, values: Record<string, ProjectFieldValue>, fields: ProjectCustomField[] = []): boolean {
  if ('all' in expr) return expr.all.every(e => matchesProjectFieldExpression(e, values, fields)); if ('any' in expr) return expr.any.some(e => matchesProjectFieldExpression(e, values, fields)); if ('not' in expr) return !matchesProjectFieldExpression(expr.not, values, fields);
  const value = values[expr.fieldId]; if (expr.op === 'empty') return value === undefined; if (value === undefined) return false;
  if (expr.op === 'active_on' || expr.op === 'starts_before' || expr.op === 'starts_on_or_after') { const period = projectAssignedPeriod(activeProjectField(fields, expr.fieldId), value)!; return expr.op === 'active_on' ? period.startDate <= expr.value && expr.value < period.endDate : expr.op === 'starts_before' ? period.startDate < expr.value : period.startDate >= expr.value; }
  if (expr.op === 'eq') { const wanted = expr.value; return Array.isArray(value) ? Array.isArray(wanted) && value.length === wanted.length && value.every((id, i) => id === wanted[i]) : value === wanted; }
  if (expr.op === 'has_any' || expr.op === 'has_all') { const ids = expr.value as string[], set = value as string[]; return expr.op === 'has_any' ? ids.some(id => set.includes(id)) : ids.every(id => set.includes(id)); }
  if (expr.op === 'contains') return (value as string).toLowerCase().includes((expr.value as string).toLowerCase());
  const order = value < expr.value ? -1 : value > expr.value ? 1 : 0; return expr.op === 'gt' ? order > 0 : expr.op === 'gte' ? order >= 0 : expr.op === 'lt' ? order < 0 : order <= 0;
}
