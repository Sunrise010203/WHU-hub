export type IssueTemplate = {
  fileName: string; name: string; about: string; title: string; labels: string[]; ref: string;
} & ({ format: 'markdown'; content: string } | { format: 'form'; content: null });
export interface IssueTemplateSelection {
  defaultFileName: string | null;
  diagnostics: Array<{ fileName: string; sha: string; status: 'valid' | 'invalid' | 'ignored'; legacy: boolean; nativeFallback?: true }>;
}
export interface IssueTemplates { templates: IssueTemplate[]; selection?: IssueTemplateSelection; complete: true; nonAtomic: true }
export interface IssueTemplateSelectionResult {
  requestedFileName: string | null; selectedFileName: string | null; usedLegacyFallback: boolean;
  revision: string; selection: IssueTemplateSelection; complete: true; nonAtomic: true;
}

export interface MarkdownIssueTemplates { templates: Extract<IssueTemplate, { format: 'markdown' }>[]; revision: string; complete: true; nonAtomic: true }
export interface MarkdownIssuePreview { fileName: string; title: string; body: string; revision: string; nonAtomic: true }
export interface TemplateIssueSubmission { issue: { id: number; number: number; title: string; body: string; state: 'open' }; nonAtomic: true }
