export type CopilotSessionState =
  | 'queued'
  | 'running'
  | 'verifying'
  | 'ready'
  | 'failed'
  | 'cancelled'
  | 'publishing'
  | 'published'
  | 'publish-uncertain';

export interface CopilotStep {
  id: string;
  kind: 'plan' | 'read' | 'search' | 'edit' | 'verify' | 'summary' | 'error';
  title: string;
  detail?: string;
  at: string;
}

export interface CopilotMessage {
  role: 'user' | 'assistant';
  text: string;
  at: string;
}

export interface CopilotChange {
  path: string;
  before: string | null;
  after: string | null;
  added: number;
  removed: number;
}

export interface CopilotVerification {
  status: 'passed' | 'failed' | 'skipped';
  profile: string;
  checkedAt: string;
  message: string;
  output?: string;
}

export interface CopilotSessionSummary {
  id: string;
  repoId: number;
  base: string;
  instruction: string;
  issueNumber?: number;
  state: CopilotSessionState;
  fileCount: number;
  pullNumber?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CopilotSessionDetail extends CopilotSessionSummary {
  baseSha: string;
  branch: string;
  digest: string;
  summary: string;
  messages: CopilotMessage[];
  steps: CopilotStep[];
  changes: CopilotChange[];
  verification?: CopilotVerification;
  error?: string;
}

export interface CopilotAgentStatus {
  enabled: boolean;
  modelOrigin?: string;
  verifier: boolean;
  verifierOrigin?: string;
  profiles: string[];
}
