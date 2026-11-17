import type { ForkSyncSelection, ForkSyncWritePlan, ForkSyncWriteResult } from './fork-sync-write';

export interface ForkConflictEntry {
  mode: '100644' | '100755' | '120000' | '160000'; sha: string; contentBase64?: string;
}
export interface ForkConflict { path: string; base?: ForkConflictEntry; fork?: ForkConflictEntry; upstream?: ForkConflictEntry }
export type ForkConflictChoice =
  | { path: string; action: 'base' | 'fork' | 'upstream' | 'delete' }
  | { path: string; action: 'content'; mode: '100644' | '100755'; contentBase64: string };
export interface ForkConflictPlanRequest extends ForkSyncSelection { resolutions: ForkConflictChoice[] }
export interface ForkConflictWriteRequest extends ForkConflictPlanRequest {
  expectedRevision: string; confirm: true; nonAtomic: true; confirmHistoryRetained: true; confirmPullPublication: true;
}
export interface ForkConflictRead extends ForkSyncWritePlan { conflicts: ForkConflict[] }
export interface ForkConflictPlan extends ForkSyncWritePlan { resolutionHash: string; operation: 'conflict-resolution' }
export interface ForkConflictResult extends Omit<ForkSyncWriteResult, 'method'> { method: 'conflict-resolution'; resolutionHash: string }
