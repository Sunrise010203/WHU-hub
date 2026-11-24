import type { ProjectAssignee, ProjectAutomationPolicy } from './project-automation';
import type { ProjectRuleHandoffInput } from './project-rule-handoff';

export interface ProjectAutomationHandoff {
  id: string; revision: number; status: 'offered' | 'cancelled' | 'accepted' | 'superseded';
  from: ProjectAssignee; to: ProjectAssignee; sourcePolicy: ProjectAutomationPolicy;
  fieldRevision: number; nativeRevision: string;
  resolution?: { actor: ProjectAssignee; fieldRevision: number; nativeRevision: string; originalAuthorizationCertified: false; skipBacklog?: true; targetPolicy?: ProjectAutomationPolicy };
  recoverySupersession?: import('./project-automation-recovery').ProjectAutomationRecoverySupersession;
}
export type ProjectAutomationHandoffInput = ProjectRuleHandoffInput;
export interface ProjectAutomationHandoffStatus { actorId: number; handoff: ProjectAutomationHandoff; currentFieldRevision: number; workerManagedExternally: true }
