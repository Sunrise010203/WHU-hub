export const vsixSignalsApi = '/api/portal/v1/vsix-signals';
export const vsixSignalsConnect = '/workbench/connect';

export interface VsixSignalsTarget {
  repositoryId: number;
  repositoryName: string;
  cloneUrl: string;
}

export interface VsixRadar {
  repositoryId: number;
  observedAt: number;
  complete: boolean;
  pulls: Array<{ number: number; headSha: string; paths: string[] }>;
}

export interface VsixPreflight {
  repositoryId: number;
  observedAt: number;
  branch: string;
  candidate: string | null;
  checks: Array<{ id: string; state: 'verified' | 'blocked' | 'unknown'; message: string; sha?: string }>;
}

export interface VsixDecision {
  repositoryId: number;
  sha: string;
  commitUrl: string;
  complete: boolean;
  evidence: Array<{ kind: 'pull' | 'issue' | 'review'; label: string; path: string }>;
}

export interface VsixTaskContext {
  repositoryId: number;
  key: string;
  version: string;
  title: string;
  body: string;
  criteria: string | null;
  deadline: string | null;
  path: string;
  blocked: string[];
  unknown: string[];
  assignees: string[];
  claimed?: boolean;
  experiment?: string;
}
