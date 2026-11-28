import type { IssueLabel } from './contracts';

export interface AdvancedLabelInput {
  name: string; color: string; description: string; exclusive: boolean; archived: boolean;
  confirm: true; nonAtomic: true;
}
export interface AdvancedLabelUpdateInput extends AdvancedLabelInput { expectedRevision: string }
export interface AdvancedLabelDeleteInput { expectedRevision: string; confirm: true; nonAtomic: true; confirmDetach: true }
export interface IssueLabelChangePreview {
  label: IssueLabel; labels: IssueLabel[]; operation: 'add' | 'remove';
  removedLabelIds: number[]; resultingLabelIds: number[]; revision: string; nonAtomic: true;
}
export interface IssueLabelChangeInput {
  labelId: number; operation: 'add' | 'remove'; expectedRevision: string; confirm: true; nonAtomic: true;
}
export interface IssueLabelChangeResult { labels: IssueLabel[]; nonAtomic: true }
export interface RepositoryLabelCatalogSnapshot {
  repositoryId: number; ownerId: number; ownerType: 'User' | 'Organization' | 'Bot';
  items: { label: IssueLabel; source: { kind: 'repository' | 'organization'; id: number } }[];
  complete: true; revision: string; nonAtomic: true;
}
