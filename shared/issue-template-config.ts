export interface IssueTemplateConfig {
  blankIssuesEnabled: boolean;
  contactLinks: Array<{ name: string; url: string; about: string }>;
  revision: string;
  complete: true;
  nonAtomic: true;
}
