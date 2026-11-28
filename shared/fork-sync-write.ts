export interface ForkSyncSelection { upstreamBranch: string; upstream: string; forkBranch: string; fork: string }
export interface ForkSyncWriteRequest extends ForkSyncSelection {
  expectedRevision: string; confirm: true; nonAtomic: true; confirmHistoryRetained: true; confirmPullPublication: true;
}
export interface ForkSyncWritePlan extends ForkSyncSelection {
  upstreamRepoId: number; forkRepoId: number;
  state: 'identical' | 'fork-ahead' | 'fast-forward' | 'merge' | 'conflict';
  treeSha?: string; revision: string; nonAtomic: true; historyRetained: true; pullPublicationPossible: true;
  mergePolicy: 'builtin-text-no-renames-ignore-attributes';
}
export interface ForkSyncWriteResult {
  upstreamRepoId: number; forkRepoId: number; upstreamSha: string; previousForkSha: string;
  commitSha: string; treeSha: string; method: 'fast-forward' | 'merge';
  nonAtomic: true; historyRetained: true; pullPublicationPossible: true;
}
