import type { ProjectFieldValue } from './project-custom-fields';
import type { ProjectAssignee, ProjectAssigneeIntent, ProjectAssigneeProof, ProjectAssigneeObservation } from './project-automation';

export type ProjectFieldRuleTrigger = 'member-added' | 'closed' | 'reopened' | 'merged';
export type ProjectFieldRuleAction = { fieldId: string; mode: 'fill-missing'; value: ProjectFieldValue } | { fieldId: string; mode: 'transition'; from: ProjectFieldValue; to: ProjectFieldValue };
export interface ProjectFieldRule { id: string; name: string; trigger: ProjectFieldRuleTrigger; kind: 'any' | 'issue' | 'pull'; actions: ProjectFieldRuleAction[]; assignee?: ProjectAssignee }
export interface ProjectFieldRulePolicy { revision: number; actor: number; stream: string; epoch: string; after: number; enabled: boolean; rules: ProjectFieldRule[] }
export interface ProjectFieldRuleReceipt {
  key: string; ordinal: number; status: 'applied' | 'verified' | 'unknown' | 'acknowledged' | 'unchanged' | 'ignored' | 'stale';
  ruleRevision: number; fieldRevision: number; nativeRevision: string; ruleIds: string[];
  assignment?: ProjectAssigneeIntent; assignmentResult?: ProjectAssigneeProof;
  resolution?: { priorStatus: 'applied' | 'unknown'; fieldRevision: number; nativeRevision: string; actor: number; originalAuthorizationCertified: false; assignment?: ProjectAssigneeObservation };
}
export interface ProjectFieldRuleConfiguration { revision: number; fieldRevision: number; actorId: number; confirm: true; rules: ProjectFieldRule[]; enabled: boolean }
export interface ProjectFieldRuleAcknowledgementInput { eventKey: string; fieldRevision: number; ruleRevision: number; actorId: number; confirm: true }
export interface ProjectFieldRuleStatus { actorId: number; policy?: ProjectFieldRulePolicy; pending?: ProjectFieldRuleReceipt; currentFieldRevision: number; workerManagedExternally: true }
export interface ProjectFieldRuleAcknowledgement { receipt: ProjectFieldRuleReceipt; repeatsEffect: false; originalAuthorizationCertified: false }
