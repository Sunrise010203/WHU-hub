import type { RepositoryLifecycleConfirmation } from './repository-lifecycle';
export const MAX_PDF_PREVIEW_BYTES = 8 * 1024 * 1024;
export const MAX_OFFICE_EDIT_BYTES = 8 * 1024 * 1024;
export const documentReviewBranch = (name: string) => /^document-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(name);
export interface DocumentReviewRevisionContext { number: number; head: string; headSha: string; baseSha: string; paths: string[] }
export type BinaryWebChange = { operation: 'create' | 'update'; path: string; contentBase64: string } | { operation: 'delete'; path: string };
export interface BinaryWebChangeRequest { baseBranch: string; baseSha: string; newBranch: string; message: string; files: BinaryWebChange[]; confirm: true }
export interface WebChangeReconcileRequest {
  branch: string; baseSha: string;
  files: Array<{ operation: 'create' | 'update'; path: string; blobSha: string } | { operation: 'delete'; path: string }>;
}
export type WebChangeReconcileResult = { branch: string; baseSha: string } &
  ({ state: 'confirmed'; commitSha: string } | { state: 'unknown'; commitSha: null });
export interface RefManageRequest {
  action: 'delete' | 'rename' | 'default'; kind: 'branch' | 'tag'; name: string;
  objectSha: string; commitSha: string; newName?: string; expectedDefault?: string; nonAtomic: true; confirm: true;
}
export interface RepositoryOrganizationTransferRequest extends RepositoryLifecycleConfirmation { organization: string; organizationId: number; expectedPrivate: boolean }
export const BINARY_CHANGE_MAX_BYTES = 100_000_000;
export const BINARY_CHANGE_BODY_LIMIT = 4 * Math.ceil(BINARY_CHANGE_MAX_BYTES / 3) + 1024 * 1024;
