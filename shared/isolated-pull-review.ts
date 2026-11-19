export interface IsolatedReviewInput {
  pullRequestId: number;
  headRepoId: number;
  baseBranch: string;
  headBranch: string;
  baseSha: string;
  headSha: string;
  event: 'COMMENT' | 'APPROVED' | 'REQUEST_CHANGES';
  body: string;
  comments: Array<{ path: string; body: string; oldPosition: number; newPosition: number }>;
}
export interface IsolatedReviewContext extends Pick<IsolatedReviewInput, 'pullRequestId' | 'headRepoId' | 'baseBranch' | 'headBranch' | 'baseSha' | 'headSha'> {
  baseRepoId: number;
  number: number;
  nonAtomic: true;
  capability: 'isolated-review-v2';
}
export interface IsolatedReviewPreview {
  revision: string;
  pullRequestId: number;
  baseRepoId: number;
  number: number;
  nonAtomic: true;
  capability: 'isolated-review-v2';
}
export interface IsolatedReviewSubmission extends IsolatedReviewInput {
  expectedRevision: string;
  confirm: true;
  nonAtomic: true;
}
export interface IsolatedReviewResult {
  submitted: true;
  reviewId: number;
  pullRequestId: number;
  number: number;
  baseRepoId: number;
  headRepoId: number;
  headSha: string;
  event: IsolatedReviewInput['event'];
  commentsCount: number;
  commitBound: true;
  nonAtomic: true;
}
