import type { ProjectAssignee } from './project-automation';
import type { ProjectFieldRulePolicy } from './project-field-rules';

export interface ProjectRuleHandoff {
  id: string; revision: number; status: 'offered' | 'cancelled' | 'accepted' | 'superseded';
  from: ProjectAssignee; to: ProjectAssignee; sourcePolicy: ProjectFieldRulePolicy;
  fieldRevision: number; nativeRevision: string;
  resolution?: { actor: ProjectAssignee; fieldRevision: number; nativeRevision: string; originalAuthorizationCertified: false; skipBacklog?: true; targetPolicy?: ProjectFieldRulePolicy };
  recoverySupersession?: import('./project-automation-recovery').ProjectAutomationRecoverySupersession;
}
export interface ProjectRuleHandoffStatus { actorId: number; handoff: ProjectRuleHandoff; currentFieldRevision: number; workerManagedExternally: true }
export interface ProjectRuleHandoffConfirmation { revision: number; fieldRevision: number; actorId: number; confirm: true }
export type ProjectRuleHandoffInput = ProjectRuleHandoffConfirmation & ({ action: 'offer'; to: ProjectAssignee } | { action: 'cancel' } | { action: 'accept'; skipBacklog: true });
