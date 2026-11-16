export type IssueBatchChange = { kind: 'state'; state: 'open' | 'closed' } | { kind: 'label' | 'assignee'; action: 'add' | 'remove'; id: number } | { kind: 'milestone'; id: number | null };
export interface IssueBatchItem {
  id: number; number: number; title: string; state: 'open' | 'closed'; updatedAt: string;
  labels: { id: number; name: string }[]; assignees: { id: number; login: string }[];
  milestone: { id: number; title: string; state: 'open' | 'closed' } | null; willChange: boolean;
}
export interface IssueBatchPreview {
  change: IssueBatchChange; target: { id: number; display: string } | null; items: IssueBatchItem[];
  revision: string; complete: true; nonAtomic: true;
}
export interface IssueBatchResult { results: { number: number; status: 'changed' | 'unchanged' }[]; snapshot: IssueBatchPreview }

export type IssueBatchPlanChange = IssueBatchChange | { kind: 'content'; title?: string; body?: string };
export interface IssueBatchPlanEdit { number: number; changes: IssueBatchPlanChange[] }
export interface IssueBatchPlanPreview {
  items: (IssueBatchItem & { body?: string; changes: { change: IssueBatchPlanChange; target: { id: number; display: string } | null; willChange: boolean }[] })[];
  revision: string; complete: true; nonAtomic: true;
}
export interface IssueBatchPlanResult { results: { number: number; index: number; status: 'changed' | 'unchanged' }[]; snapshot: IssueBatchPlanPreview }
