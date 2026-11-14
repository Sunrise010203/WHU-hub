import type { User } from './contracts';
import type { ReviewerContext } from './pr-reviewer-requests';

export interface ReviewerTeam { id: number; name: string; organization: { id: number; login: string } }
export interface ReviewerManagementSnapshot { context: ReviewerContext; users: User[]; teams: ReviewerTeam[]; revision: string; nonAtomic: true }
export interface ReviewerManagementCandidates { context: ReviewerContext; users: User[]; teams: ReviewerTeam[]; complete: true; nonAtomic: true }
