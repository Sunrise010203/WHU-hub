import type { ProjectAssignee, ProjectAutomationPolicy, ProjectAutomationReceipt } from './project-automation';
import type { ProjectFieldRulePolicy, ProjectFieldRuleReceipt } from './project-field-rules';
import type { ProjectAutomationHandoff } from './project-automation-handoff';
import type { ProjectRuleHandoff } from './project-rule-handoff';
import type { ProjectAssigneeObservation } from './project-automation';
import type { NativeMembershipContext } from './project-membership';

export interface ProjectAutomationRecovery {
  id: string; revision: number; status: 'prepared' | 'cancelled' | 'accepted';
  admin: ProjectAssignee; target: ProjectAssignee; reason: string;
  fieldRevision: number; nativeRevision: string; originalAuthorizationCertified: false;
  policies: { fixed: ProjectAutomationPolicy | null; generic: ProjectFieldRulePolicy | null };
  pausedPolicies: ProjectAutomationRecovery['policies'];
  pending: { fixed: ProjectAutomationReceipt[]; generic: ProjectFieldRuleReceipt[] };
  handoffs: { fixed: ProjectAutomationHandoff[]; generic: ProjectRuleHandoff[] };
  resolution?: { actor: ProjectAssignee; fieldRevision: number; nativeRevision: string; remainsPaused: true; originalAuthorizationCertified: false; acceptanceId?: string };
}

export interface ProjectAutomationRecoveryReview {
  id: string; recoveryId: string; recoveryRevision: number; admin: ProjectAssignee;
  fieldRevision: number; fieldHead: { revision: number; hash: string };
  contexts: NativeMembershipContext[];
  assignments: Array<{ engine: 'fixed' | 'generic'; key: string; observation: ProjectAssigneeObservation }>;
  originalAuthorizationCertified: false; repeatsEffect: false;
}

export interface ProjectAutomationRecoveryResolution {
  id: string; recoveryId: string; recoveryRevision: number; reviewId: string; admin: ProjectAssignee;
  fieldRevision: number; fieldHead: ProjectAutomationRecoveryReview['fieldHead']; reason: string;
  pending: Array<{ engine: 'fixed' | 'generic'; key: string; action: 'preserve-current-no-replay' }>;
  handoffs: Array<{ engine: 'fixed' | 'generic'; id: string; revision: number; action: 'supersede-for-recovery' }>;
  remainsPaused: true; originalAuthorizationCertified: false; repeatsEffect: false;
}

export interface ProjectAutomationRecoveryAcceptance {
  id: string; recoveryId: string; recoveryRevision: number; reviewId: string; resolutionId: string;
  target: ProjectAssignee; fieldRevision: number; fieldHead: ProjectAutomationRecoveryReview['fieldHead'];
  stream: string; epoch: string; after: number; nativeRevision: string;
  targetPolicies: ProjectAutomationRecovery['policies'];
  skipBacklog: true; remainsPaused: true; originalAuthorizationCertified: false; repeatsEffect: false;
}
export type ProjectAutomationRecoveryAcceptanceInput = Omit<ProjectAutomationRecoveryAcceptance, 'id' | 'targetPolicies' | 'remainsPaused' | 'originalAuthorizationCertified' | 'repeatsEffect'>;

export interface ProjectAutomationRecoverySupersession {
  recoveryId: string; acceptanceId: string; reviewId: string; resolutionId: string;
  admin: ProjectAssignee; target: ProjectAssignee; originalAuthorizationCertified: false;
}

export interface ProjectAutomationRecoveryStatus {
  actorId: number; recovery: ProjectAutomationRecovery; currentFieldRevision: number;
  latestReview?: ProjectAutomationRecoveryReview; latestResolution?: ProjectAutomationRecoveryResolution;
  latestAcceptance?: ProjectAutomationRecoveryAcceptance; workerManagedExternally: true;
}
type RecoveryConfirmation = { actorId: number; confirm: true; fieldRevision: number };
export type ProjectAutomationRecoveryInput =
  | RecoveryConfirmation & { action: 'prepare'; fixedRevision: number; genericRevision: number; target: ProjectAssignee; reason: string }
  | RecoveryConfirmation & { action: 'review'; revision: number }
  | RecoveryConfirmation & { action: 'cancel'; revision: number }
  | RecoveryConfirmation & { action: 'resolve'; revision: number; reviewId: string; pending: ProjectAutomationRecoveryResolution['pending']; handoffs: ProjectAutomationRecoveryResolution['handoffs']; reason: string }
  | RecoveryConfirmation & { action: 'accept'; revision: number; reviewId: string; resolutionId: string; skipBacklog: true };
