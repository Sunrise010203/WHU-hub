import type { ProjectFieldValue } from './project-custom-fields';

export type ProjectFieldRuleTrigger = 'member-added' | 'closed' | 'reopened' | 'merged';
export type ProjectFieldRuleAction = { fieldId: string; mode: 'fill-missing'; value: ProjectFieldValue } | { fieldId: string; mode: 'transition'; from: ProjectFieldValue; to: ProjectFieldValue };
export interface ProjectFieldRule { id: string; name: string; trigger: ProjectFieldRuleTrigger; kind: 'any' | 'issue' | 'pull'; actions: ProjectFieldRuleAction[] }
export interface ProjectFieldRulePolicy { revision: number; actor: number; stream: string; epoch: string; after: number; enabled: boolean; rules: ProjectFieldRule[] }
export interface ProjectFieldRuleReceipt {
  key: string; ordinal: number; status: 'applied' | 'verified' | 'unknown' | 'acknowledged' | 'unchanged' | 'ignored' | 'stale';
  ruleRevision: number; fieldRevision: number; nativeRevision: string; ruleIds: string[];
  resolution?: { priorStatus: 'applied' | 'unknown'; fieldRevision: number; nativeRevision: string; actor: number; originalAuthorizationCertified: false };
}
