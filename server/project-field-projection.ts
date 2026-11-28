import { missingProjectRequired } from './project-required';
import type { ProjectCustomState, ProjectFieldValue } from '../shared/project-custom-fields';
import type { ProjectView, ProjectViewCard, ProjectViewFilters } from '../shared/project-view';
import { projectFieldChanged, projectFieldValue } from './project-custom-fields';
import { activeProjectField, matchesProjectFieldExpression, validateProjectFieldExpression } from './project-field-expression';
import { validateProjectCombinedExpression } from './project-combined-expression';
import { attachProjectFormulaValues, projectFormulaGraph } from './project-formulas';

export function attachProjectFields(view: ProjectView, state: ProjectCustomState) {
  const formulas = projectFormulaGraph(state.fields);
  if (view.filters.combinedWhere) validateProjectCombinedExpression(view.filters.combinedWhere, state.fields);
  if (view.filters.customWhere) validateProjectFieldExpression(view.filters.customWhere, state.fields); if (view.filters.customSort) activeProjectField(state.fields, view.filters.customSort.fieldId);
  const fields = state.fields.filter(f => !f.archived); view.customFields = { revision: state.revision, fields };
  const required = fields.some(f => f.required); if (required) view.requiredValidation = { scope: view.coverage.scope, missingCards: 0, missingValues: 0 }; else delete view.requiredValidation;
  for (const card of view.cards) {
    const old = state.cards[card.id]; if (old && (old.number !== card.number || old.kind !== card.kind)) throw projectFieldChanged();
    const values: Record<string, ProjectFieldValue> = {}; for (const field of fields) if (old?.values[field.id] !== undefined) { if (field.type === 'formula') throw projectFieldChanged(); values[field.id] = projectFieldValue(field, old.values[field.id]); } attachProjectFormulaValues(values, formulas); card.customValues = values;
    if (required) { card.requiredMissing = missingProjectRequired(fields, values); if (card.requiredMissing.length) view.requiredValidation!.missingCards++; view.requiredValidation!.missingValues += card.requiredMissing.length; } else delete card.requiredMissing;
  }
}
export function selectProjectFields(cards: ProjectViewCard[], filters: ProjectViewFilters, state: ProjectCustomState): ProjectViewCard[] {
  const rows = filters.customWhere ? cards.filter(c => matchesProjectFieldExpression(filters.customWhere!, c.customValues!, state.fields)) : cards, sort = filters.customSort;
  if (sort) { const field = activeProjectField(state.fields, sort.fieldId); rows.sort((a, b) => {
    const av = a.customValues![field.id], bv = b.customValues![field.id]; if (av === undefined || bv === undefined) return av === bv ? a.id - b.id : av === undefined ? 1 : -1;
    const key = (v: ProjectFieldValue) => { if (field.type === 'iteration') { const p = field.iterations!.find(p => p.id === v)!; return p.startDate + '/' + p.endDate + '/' + p.id; } return field.type === 'single_select' ? field.options!.findIndex(o => o.id === v) : field.type === 'text' ? String(v).toLowerCase() : v; };
    let order: number;
    if (field.type === 'multi_select') { const ranks = (v: ProjectFieldValue) => (v as string[]).map(id => field.options!.findIndex(o => o.id === id)).sort((x, y) => x - y), x = ranks(av), y = ranks(bv); order = 0; for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) { order = x[i] - y[i]; break; } if (!order) order = x.length - y.length; }
    else { const x = key(av), y = key(bv); order = x < y ? -1 : x > y ? 1 : 0; } return (sort.direction === 'desc' ? -order : order) || a.id - b.id;
  }); }
  return rows;
}
