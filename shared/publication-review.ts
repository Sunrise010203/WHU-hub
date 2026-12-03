export type PublicationStatus = 'pending' | 'rejected' | 'approved' | 'publishing' | 'published';
export const publicationStageLabels = {
  youth_league: '分团委审核',
  party_committee: '分党委审核',
  original_author: '原创者审核',
  smart_campus: '智慧校园部终审',
} as const;
export type PublicationStage = keyof typeof publicationStageLabels;
export function publicationStages(update: boolean): PublicationStage[] {
  return update ? ['youth_league', 'party_committee', 'original_author', 'smart_campus']
    : ['youth_league', 'party_committee', 'smart_campus'];
}
export interface PublicationActor { id: number; login: string }
export interface PublicationReview {
  id: number;
  repoId: number;
  repository: string;
  applicant: PublicationActor;
  branch: string;
  commit: string;
  status: PublicationStatus;
  workflow?: { stage: PublicationStage; originalAuthorId?: number; targetOwnerId?: number };
  source?: { repoId: number; repository: string; branch: string; baseCommit: string };
}
export interface PublicationQueueItem extends PublicationReview {
  actions?: { decide: boolean; publish: boolean; snapshot: boolean };
}
export interface PublicationEvent {
  reviewId: number;
  status: PublicationStatus;
  actor: PublicationActor;
  at: string;
  comment: string;
  stage?: PublicationStage;
  decision?: 'approved' | 'rejected';
}
export interface PublicationHistory {
  canSubmit: boolean;
  canSubmitUpdate?: boolean;
  reviews: PublicationReview[];
  events: PublicationEvent[];
  currentActions?: PublicationQueueItem['actions'];
}
export interface GovernanceAccount extends PublicationActor { active: boolean; prohibited: boolean; admin: boolean }
export interface GovernanceRepository {
  id: number; name: string; visibility: 'private' | 'campus'; archived: boolean; suspended: boolean;
  suspensionState: 'suspending' | 'suspended' | 'restoring' | null;
  originalAuthorMissing?: boolean;
}
