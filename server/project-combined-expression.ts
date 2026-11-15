import type { ProjectCombinedExpression } from '../shared/project-combined-expression';
import type { ProjectCustomField } from '../shared/project-custom-fields';
import type { ProjectViewCard } from '../shared/project-view';
import { metadataInvalid } from './issue-metadata';
import { projectJson } from './project-json';
import { matchesProjectExpression, parseProjectExpression } from './project-view-expression';
import { matchesProjectFieldExpression, parseProjectFieldExpression, validateProjectFieldExpression } from './project-field-expression';

export function parseProjectCombinedExpression(raw: unknown): ProjectCombinedExpression {
  const value = projectJson(raw); let nodes = 0;
  const parse = (v: unknown, depth: number): ProjectCombinedExpression => {
    if (++nodes > 50 || depth > 6 || !v || typeof v !== 'object' || Array.isArray(v)) throw metadataInvalid();
    const r = v as Record<string, unknown>, keys = Object.keys(r);
    for (const key of ['all', 'any'] as const) if (Object.hasOwn(r, key)) {
      if (keys.length !== 1 || !Array.isArray(r[key]) || !r[key].length || r[key].length > 10) throw metadataInvalid();
      const children = r[key].map(child => parse(child, depth + 1)); return key === 'all' ? { all: children } : { any: children };
    }
    if (Object.hasOwn(r, 'not')) { if (keys.length !== 1) throw metadataInvalid(); return { not: parse(r.not, depth + 1) }; }
    const leaf = Object.hasOwn(r, 'fieldId') ? parseProjectFieldExpression(JSON.stringify(r)) : parseProjectExpression(JSON.stringify(r));
    if ('all' in leaf || 'any' in leaf || 'not' in leaf) throw metadataInvalid(); return leaf;
  };
  return parse(value, 1);
}
export function validateProjectCombinedExpression(expr: ProjectCombinedExpression, fields: ProjectCustomField[]): void {
  if ('all' in expr || 'any' in expr) { for (const child of 'all' in expr ? expr.all : expr.any) validateProjectCombinedExpression(child, fields); }
  else if ('not' in expr) validateProjectCombinedExpression(expr.not, fields);
  else if ('fieldId' in expr) validateProjectFieldExpression(expr, fields);
}
export function matchesProjectCombinedExpression(expr: ProjectCombinedExpression, card: ProjectViewCard, fields: ProjectCustomField[] = []): boolean {
  if ('all' in expr) return expr.all.every(child => matchesProjectCombinedExpression(child, card, fields));
  if ('any' in expr) return expr.any.some(child => matchesProjectCombinedExpression(child, card, fields));
  if ('not' in expr) return !matchesProjectCombinedExpression(expr.not, card, fields);
  return 'fieldId' in expr ? matchesProjectFieldExpression(expr, card.customValues!, fields) : matchesProjectExpression(expr, card);
}
