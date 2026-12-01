export const pagesAgentApi = '/api/portal/v1/pages-agent';
export const pagesAgentConnect = '/sites/agent-connect';
export const pagesAgentLogin = '/auth/login?destination=pages-agent';
const pagesAgentProjectName = /^[a-z0-9][a-z0-9._-]{0,99}$/;
export const isPagesAgentProjectName = (name: unknown): name is string =>
  typeof name === 'string' && name.trim() === name && pagesAgentProjectName.test(name) && !name.endsWith('.git');

export type PagesAgentScope = number | string;
export type PagesAgentPairing = { repositoryId: number; repositoryName: string } | { projectName: string };

export interface PagesAgentTarget {
  repositoryId: number;
  repositoryName: string;
  activeId: string | null;
  sourceRevision: string | null;
  sourceEnabled: boolean;
  url: string;
}
