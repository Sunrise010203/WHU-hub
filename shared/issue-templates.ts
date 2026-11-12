export type IssueTemplate = {
  fileName: string; name: string; about: string; title: string; labels: string[]; ref: string;
} & ({ format: 'markdown'; content: string } | { format: 'form'; content: null });
export interface IssueTemplates { templates: IssueTemplate[]; complete: true; nonAtomic: true }
