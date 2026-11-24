import type { ProjectAssignee, ProjectAutomationPolicy, ProjectAutomationReceipt } from './project-automation';
import type { ProjectFieldRulePolicy, ProjectFieldRuleReceipt } from './project-field-rules';
import type { ProjectAutomationHandoff } from './project-automation-handoff';
import type { ProjectRuleHandoff } from './project-rule-handoff';
import type { ProjectAssigneeObservation } from './project-automation';
import type { NativeMembershipContext } from './project-membership';

export interface ProjectAutomationRecovery {
  id: string; revision: number; status: 'prepared' | 'cancelled';
  admin: ProjectAssignee; target: ProjectAssignee; reason: string;
  fieldRevision: number; nativeRevision: string; originalAuthorizationCertified: false;
  policies: { fixed: ProjectAutomationPolicy | null; generic: ProjectFieldRulePolicy | null };
  pausedPolicies: ProjectAutomationRecovery['policies'];
  pending: { fixed: ProjectAutomationReceipt[]; generic: ProjectFieldRuleReceipt[] };
  handoffs: { fixed: ProjectAutomationHandoff[]; generic: ProjectRuleHandoff[] };
  resolution?: { actor: ProjectAssignee; fieldRevision: number; nativeRevision: string; remainsPaused: true; originalAuthorizationCertified: false };
}

export interface ProjectAutomationRecoveryReview {
  id: string; recoveryId: string; recoveryRevision: number; admin: ProjectAssignee;
  fieldRevision: number; fieldHead: { revision: number; hash: string };
  contexts: NativeMembershipContext[];
  assignments: Array<{ engine: 'fixed' | 'generic'; key: string; observation: ProjectAssigneeObservation }>;
  originalAuthorizationCertified: false; repeatsEffect: false;
}
