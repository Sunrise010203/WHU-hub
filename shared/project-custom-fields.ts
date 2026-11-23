export type ProjectFieldValue = string | number | string[];
export interface ProjectFieldOption { id: string; name: string; archived: boolean }
export interface ProjectIteration { id: string; name: string; startDate: string; endDate: string; archived: boolean }
export interface ProjectRecurrence { startDate: string; durationDays: number; gapDays: number }
export interface ProjectRecurringPeriod extends ProjectIteration { index: number }
export type ProjectFormula = number | { fieldId: string } | { op: 'add' | 'subtract' | 'multiply' | 'divide'; left: ProjectFormula; right: ProjectFormula };
export interface ProjectCustomField { id: string; name: string; type: 'text' | 'number' | 'date' | 'single_select' | 'multi_select' | 'iteration' | 'recurring_iteration' | 'formula'; archived: boolean; required?: true; defaultValue?: ProjectFieldValue; options?: ProjectFieldOption[]; iterations?: ProjectIteration[]; recurrence?: ProjectRecurrence; formula?: ProjectFormula }
export interface ProjectFieldSchema { revision: number; fields: ProjectCustomField[] }
export interface ProjectFieldCard { id: number; number: number; kind: 'issue' | 'pull'; values: Record<string, ProjectFieldValue>; cleared?: string[] }
export interface ProjectCustomState extends ProjectFieldSchema { cards: Record<string, ProjectFieldCard> }
export type ProjectFieldExpression = { all: ProjectFieldExpression[] } | { any: ProjectFieldExpression[] } | { not: ProjectFieldExpression } | { fieldId: string; op: 'empty' } | { fieldId: string; op: 'eq' | 'contains' | 'gt' | 'gte' | 'lt' | 'lte' | 'has_any' | 'has_all' | 'active_on' | 'starts_before' | 'starts_on_or_after'; value: ProjectFieldValue };
export interface ProjectFieldSort { fieldId: string; direction: 'asc' | 'desc' }
export interface ProjectFieldCardResult { requiredMissing?: string[]; revision: number; card: { id: number; number: number; kind: 'issue' | 'pull' }; values: Record<string, ProjectFieldValue> }

export interface ProjectFieldBatchResult { revision: number; cards: Array<Omit<ProjectFieldCardResult, 'revision'>>; atomic: 'local-field-document'; nonAtomic: true }
