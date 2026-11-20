import type { Discussion, PullRequest } from './contracts';

export interface NativeIssueContentSnapshot {
  capability: 'issue-text-cas-v1'; nativeId: number; contentVersion: number;
  discussion: Discussion | PullRequest; revision: string; canEdit: boolean; nonAtomic: true;
}
export interface NativeIssueContentEdit {
  expectedRevision: string; contentVersion: number; title: string; body: string; confirm: true; nonAtomic: true;
}
