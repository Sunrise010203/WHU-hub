/** Native repository lifecycle. Ordinary delete is explicitly recoverable portal deletion. */
export type RepositoryLifecycleKind = 'import' | 'generate' | 'template' | 'transfer' | 'transfer-organization' | 'accept' | 'reject' | 'recycle' | 'restore' | 'purge';
export interface RepositoryOperation {
  operationId: string;
  kind: RepositoryLifecycleKind;
  state: 'pending' | 'uncertain' | 'completed' | 'failed';
  repositoryId?: number;
  createdAt: string;
}
export interface RepositoryLifecycleConfirmation {
  operationId: string; owner: string; name: string; confirm: true;
}
export interface RepositoryImportRequest {
  operationId: string; name: string; cloneUrl: string; confirm: true;
}
export interface RepositoryGenerateRequest extends RepositoryLifecycleConfirmation { newName: string }
export interface RepositoryTemplateRequest extends RepositoryLifecycleConfirmation { expectedTemplate: boolean; template: boolean }
export interface RepositoryTransferRequest extends RepositoryLifecycleConfirmation { newOwner: string; newOwnerId: number }
export interface RepositoryTransferDecision extends RepositoryLifecycleConfirmation { recipientId: number }
export interface RepositoryRecycleRequest extends RepositoryLifecycleConfirmation { expectedArchived: boolean }
export interface RepositoryRestoreRequest extends RepositoryLifecycleConfirmation { version: string; restoreName: string }
export interface RepositoryPurgeRequest extends RepositoryLifecycleConfirmation { version: string; permanentlyDelete: true }
export interface RepositoryRecycleEntry {
  repositoryId: number; owner: string; originalName: string; storedName: string;
  version: string; originalArchived: boolean; deletedAt: string;
  /** Native repository remains private/archived; native collaborator access is not revoked. */
  recovery: 'retained-native-repository';
}
export interface RepositoryLifecycleState {
  repositoryId: number; owner: string; name: string; archived: boolean; template: boolean;
  transfer: null | { recipientId: number; recipient: string };
}
