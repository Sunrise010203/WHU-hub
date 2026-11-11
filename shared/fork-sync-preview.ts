export interface ForkSyncPreview {
  upstreamRepoId: number;
  forkRepoId: number;
  upstreamBranch: string;
  forkBranch: string;
  upstreamSha: string;
  forkSha: string;
  state: 'identical' | 'fork-behind' | 'fork-ahead' | 'both-have-unique-commits';
}
