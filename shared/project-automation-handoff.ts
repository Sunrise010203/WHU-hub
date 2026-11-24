import type { ProjectAssignee, ProjectAutomationPolicy } from './project-automation';

export interface ProjectAutomationHandoff {
  id: string; revision: number; status: 'offered' | 'cancelled' | 'accepted';
  from: ProjectAssignee; to: ProjectAssignee; sourcePolicy: ProjectAutomationPolicy;
  fieldRevision: number; nativeRevision: string;
  resolution?: { actor: ProjectAssignee; fieldRevision: number; nativeRevision: string; originalAuthorizationCertified: false; skipBacklog?: true; targetPolicy?: ProjectAutomationPolicy };
}
