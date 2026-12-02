export interface ProjectAssignee { id: number; login: string }
export interface ProjectAssigneeIntent { expected_revision: string; member_id: number; target_id: number; assignee_id: number; assignee_login: string; number: number; kind: 'issue' | 'pull' }
export interface ProjectAssigneeProof { applied: boolean; assigneeIds: number[]; nativeRevision: string }
export interface ProjectAssigneeObservation { assigneeIds: number[]; memberPresent: boolean }
export interface ProjectAutomationPolicy { revision: number; actor: number; stream: string; epoch: string; after: number; enabled: boolean; defaults: boolean; iterations: string[]; assignee?: ProjectAssignee }
export interface ProjectAutomationReceipt { key: string; ordinal: number; status: 'applied' | 'verified' | 'unknown' | 'acknowledged' | 'unchanged' | 'ignored' | 'stale'; ruleRevision: number; fieldRevision: number; nativeRevision: string; assignment?: ProjectAssigneeIntent; assignmentResult?: ProjectAssigneeProof; resolution?: { priorStatus: 'applied' | 'unknown'; fieldRevision: number; nativeRevision: string; actor: number; originalAuthorizationCertified: false; assignment?: ProjectAssigneeObservation } }
export interface ProjectAutomationConfiguration { revision: number; fieldRevision: number; actorId: number; confirm: true; defaults: boolean; iterations: string[]; enabled: boolean; assignee?: ProjectAssignee }
export interface ProjectAutomationAcknowledgementInput { eventKey: string; fieldRevision: number; ruleRevision: number; actorId: number; confirm: true }
export interface ProjectAutomationStatus { actorId: number; policy?: ProjectAutomationPolicy; pending?: ProjectAutomationReceipt; currentFieldRevision: number; workerManagedExternally: true }
export interface ProjectAutomationAcknowledgement { receipt: ProjectAutomationReceipt; repeatsEffect: false; originalAuthorizationCertified: false }
export interface ProjectAutomationBoard {
  repositoryId: number;
  projectId: number;
}

