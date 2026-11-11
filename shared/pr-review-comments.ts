import type { User } from './contracts';
import type { ReviewerContext } from './pr-reviewer-requests';

export interface ReviewLineComment {
  id: number; reviewId: number; body: string; author: User; resolver: User | null; resolved: boolean;
  createdAt: string; updatedAt: string;
  // Raw native anchors, not a current file line/range or an inferred thread relationship.
  anchor: { path: string; commitSha: string; originalCommitSha: string; position: number; originalPosition: number; diffHunk: string };
}
export interface ReviewComments {
  context: ReviewerContext;
  review: { id: number; state: 'COMMENT' | 'APPROVED' | 'REQUEST_CHANGES'; author: User; commitSha: string; stale: boolean; dismissed: boolean };
  items: ReviewLineComment[]; revision: string;
}
export interface ReviewResolution {
  headRepoId: number; base: string; head: string; action: 'resolve' | 'unresolve';
  expectedRevision: string; nonAtomic: true; confirm: true;
}
