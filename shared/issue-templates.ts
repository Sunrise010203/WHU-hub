export type IssueTemplate = {
  fileName: string; name: string; about: string; title: string; labels: string[]; ref: string;
} & ({ format: 'markdown'; content: string } | { format: 'form'; content: null });
export interface IssueTemplates { templates: IssueTemplate[]; complete: true; nonAtomic: true }

export interface MarkdownIssueTemplates { templates: Extract<IssueTemplate, { format: 'markdown' }>[]; revision: string; complete: true; nonAtomic: true }
export interface MarkdownIssuePreview { fileName: string; title: string; body: string; revision: string; nonAtomic: true }
export interface TemplateIssueSubmission { issue: { id: number; number: number; title: string; body: string; state: 'open' }; nonAtomic: true }
