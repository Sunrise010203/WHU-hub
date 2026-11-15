export type ProjectFieldValue = string | number | string[];
export interface ProjectFieldOption { id: string; name: string; archived: boolean }
export interface ProjectCustomField { id: string; name: string; type: 'text' | 'number' | 'date' | 'single_select' | 'multi_select'; archived: boolean; options?: ProjectFieldOption[] }
export interface ProjectFieldSchema { revision: number; fields: ProjectCustomField[] }
export interface ProjectFieldCard { id: number; number: number; kind: 'issue' | 'pull'; values: Record<string, ProjectFieldValue> }
export interface ProjectCustomState extends ProjectFieldSchema { cards: Record<string, ProjectFieldCard> }
export type ProjectFieldExpression = { all: ProjectFieldExpression[] } | { any: ProjectFieldExpression[] } | { not: ProjectFieldExpression } | { fieldId: string; op: 'empty' } | { fieldId: string; op: 'eq' | 'contains' | 'gt' | 'gte' | 'lt' | 'lte' | 'has_any' | 'has_all'; value: ProjectFieldValue };
export interface ProjectFieldSort { fieldId: string; direction: 'asc' | 'desc' }
export interface ProjectFieldCardResult { revision: number; card: { id: number; number: number; kind: 'issue' | 'pull' }; values: Record<string, ProjectFieldValue> }
