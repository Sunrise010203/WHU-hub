import type { User } from './contracts';

export interface ReviewerContext {
  number: number; baseRepoId: number; headRepoId: number;
  baseBranch: string; headBranch: string; baseSha: string; headSha: string;
}
export interface ReviewerRequests { context: ReviewerContext; items: User[]; revision: string }
export interface ReviewerCandidates { context: ReviewerContext; items: User[]; page: number; hasMore: boolean }
export interface ReviewerChange {
  headRepoId: number; base: string; head: string; action: 'add' | 'remove';
  login: string; reviewerId: number; expectedRevision: string; nonAtomic: true; confirm: true;
}
