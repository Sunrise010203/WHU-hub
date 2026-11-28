import type { IssueFormField } from './issue-forms';
export type TemplateChange = { operation: 'create' | 'update'; path: string; source: string } | { operation: 'delete'; path: string };
export interface ManagedTemplate {
  format: 'markdown' | 'form'; name: string; about: string; title: string; labels: string[]; assignees: string[]; ref: string;
  content: string | null; fields?: IssueFormField[];
}
export type TemplateCandidate = { kind: 'template'; template: ManagedTemplate } | { kind: 'config'; config: { blankIssuesEnabled: boolean; contactLinks: Array<{ name: string; url: string; about: string }> } };
export type TemplateManagementResult = { kind: 'template'; template: ManagedTemplate | null } | { kind: 'config'; selectedPath: string | null; editedSourceSelected: boolean; config: Extract<TemplateCandidate, { kind: 'config' }>['config'] };
export interface TemplateManagementPreview {
  selection?: { legacyDefaultFileName: string | null; editedSourceIsLegacyDefault: boolean };
  branch: string; baseSha: string; baseRevision: string; change: TemplateChange; result: TemplateManagementResult; revision: string; nonAtomic: true; historyRetained: true;
}
