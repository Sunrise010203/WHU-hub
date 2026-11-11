import type { RepositoryLifecycleConfirmation } from './repository-lifecycle';
export type BinaryWebChange = { operation: 'create' | 'update'; path: string; contentBase64: string } | { operation: 'delete'; path: string };
export interface BinaryWebChangeRequest { baseBranch: string; baseSha: string; newBranch: string; message: string; files: BinaryWebChange[]; confirm: true }
export interface RefManageRequest {
  action: 'delete' | 'rename' | 'default'; kind: 'branch' | 'tag'; name: string;
  objectSha: string; commitSha: string; newName?: string; expectedDefault?: string; nonAtomic: true; confirm: true;
}
export interface RepositoryOrganizationTransferRequest extends RepositoryLifecycleConfirmation { organization: string; organizationId: number; expectedPrivate: boolean }
