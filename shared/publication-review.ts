export type PublicationStatus = 'pending' | 'rejected' | 'approved' | 'publishing' | 'published';
export interface PublicationActor { id: number; login: string }
export interface PublicationReview {
  id: number;
  repoId: number;
  repository: string;
  applicant: PublicationActor;
  branch: string;
  commit: string;
  status: PublicationStatus;
  source?: { repoId: number; repository: string; branch: string; baseCommit: string };
}
export interface PublicationEvent {
  reviewId: number;
  status: PublicationStatus;
  actor: PublicationActor;
  at: string;
  comment: string;
}
export interface PublicationHistory {
  canSubmit: boolean;
  canSubmitUpdate?: boolean;
  reviews: PublicationReview[];
  events: PublicationEvent[];
}
export interface GovernanceAccount extends PublicationActor { active: boolean; prohibited: boolean; admin: boolean }
export interface GovernanceRepository {
  id: number; name: string; visibility: 'private' | 'campus'; archived: boolean; suspended: boolean;
  suspensionState: 'suspending' | 'suspended' | 'restoring' | null;
}
