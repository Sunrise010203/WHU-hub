export const pagesAgentApi = '/api/portal/v1/pages-agent';
export const pagesAgentConnect = '/sites/agent-connect';
export const pagesAgentLogin = '/auth/login?destination=pages-agent';

export interface PagesAgentTarget {
  repositoryId: number;
  repositoryName: string;
  activeId: string | null;
  sourceRevision: string | null;
  sourceEnabled: boolean;
  url: string;
}
