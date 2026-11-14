import type { ProjectCustomField, ProjectFieldExpression, ProjectFieldSort, ProjectFieldValue } from '../shared/project-custom-fields';
import { projectJson } from './project-json';
import { projectFieldChanged, projectFieldId, projectFieldInvalid, projectFieldText, projectFieldValue } from './project-custom-fields';
import { missing } from './domain';

export function parseProjectFieldExpression(raw: unknown): ProjectFieldExpression {
  const value = projectJson(raw); let nodes = 0;
  const parse = (raw: unknown, depth: number): ProjectFieldExpression => {
    if (++nodes > 50 || depth > 6 || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw projectFieldInvalid();
    const r = raw as Record<string, unknown>, keys = Object.keys(r), exact = (wanted: string[]) => { if (keys.length !== wanted.length || keys.some(k => !wanted.includes(k))) throw projectFieldInvalid(); };
    for (const key of ['all', 'any'] as const) if (Object.hasOwn(r, key)) { exact([key]); if (!Array.isArray(r[key]) || !r[key].length || r[key].length > 10) throw projectFieldInvalid(); const children = r[key].map(v => parse(v, depth + 1)); return key === 'all' ? { all: children } : { any: children }; }
    if (Object.hasOwn(r, 'not')) { exact(['not']); return { not: parse(r.not, depth + 1) }; }
    const fieldId = projectFieldId(r.fieldId); if (r.op === 'empty') { exact(['fieldId', 'op']); return { fieldId, op: 'empty' }; }
    exact(['fieldId', 'op', 'value']); if (!['eq', 'contains', 'gt', 'gte', 'lt', 'lte'].includes(r.op as string)) throw projectFieldInvalid();
    let value: ProjectFieldValue; if (typeof r.value === 'string') value = projectFieldText(r.value, 1024); else if (typeof r.value === 'number' && Number.isFinite(r.value) && Math.abs(r.value) <= Number.MAX_SAFE_INTEGER) value = r.value === 0 ? 0 : r.value; else throw projectFieldInvalid();
    return { fieldId, op: r.op as 'eq' | 'contains' | 'gt' | 'gte' | 'lt' | 'lte', value };
  };
  return parse(value, 1);
}
export function parseProjectFieldSort(raw: unknown): ProjectFieldSort {
  if (typeof raw !== 'string') throw projectFieldInvalid(); const parts = raw.split(':'); if (parts.length !== 2 || !['asc', 'desc'].includes(parts[1])) throw projectFieldInvalid(); return { fieldId: projectFieldId(parts[0]), direction: parts[1] as 'asc' | 'desc' };
}
export function activeProjectField(fields: ProjectCustomField[], id: string): ProjectCustomField { const field = fields.find(f => f.id === id); if (!field) throw missing(); if (field.archived) throw projectFieldChanged(); return field; }
export function validateProjectFieldExpression(expr: ProjectFieldExpression, fields: ProjectCustomField[]): void {
  if ('all' in expr || 'any' in expr) { for (const child of 'all' in expr ? expr.all : expr.any) validateProjectFieldExpression(child, fields); return; }
  if ('not' in expr) { validateProjectFieldExpression(expr.not, fields); return; }
  const field = activeProjectField(fields, expr.fieldId); if (expr.op === 'empty') return;
  if (expr.op === 'contains' && field.type !== 'text' || ['gt', 'gte', 'lt', 'lte'].includes(expr.op) && field.type !== 'number' && field.type !== 'date') throw projectFieldInvalid();
  projectFieldValue(field, expr.value);
}
export function matchesProjectFieldExpression(expr: ProjectFieldExpression, values: Record<string, ProjectFieldValue>): boolean {
  if ('all' in expr) return expr.all.every(e => matchesProjectFieldExpression(e, values)); if ('any' in expr) return expr.any.some(e => matchesProjectFieldExpression(e, values)); if ('not' in expr) return !matchesProjectFieldExpression(expr.not, values);
  const value = values[expr.fieldId]; if (expr.op === 'empty') return value === undefined; if (value === undefined) return false;
  if (expr.op === 'eq') return value === expr.value; if (expr.op === 'contains') return (value as string).toLowerCase().includes((expr.value as string).toLowerCase());
  const order = value < expr.value ? -1 : value > expr.value ? 1 : 0; return expr.op === 'gt' ? order > 0 : expr.op === 'gte' ? order >= 0 : expr.op === 'lt' ? order < 0 : order <= 0;
}
