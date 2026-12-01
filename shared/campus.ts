import type { User } from './contracts';

export type CampusTaskKind = 'assignment' | 'challenge';
export interface CampusTask {
  id: string; kind: CampusTaskKind; title: string; description: string; criteria: string;
  teacher: User; students: string[]; deadline: string | null; createdAt: string; closed: boolean;
}
export interface CampusClaim { student: User; createdAt: string }
export interface CampusReview { id: string; teacher: User; verdict: 'accepted' | 'changes_requested'; feedback: string; createdAt: string }
export interface CampusSubmission {
  id: string; taskId: string; student: User; repositoryId: number; repositoryName: string;
  commitSha: string; paths: string[]; note: string; createdAt: string; reviews: CampusReview[];
}
export interface CampusSubmissionDetail extends CampusSubmission { files: Array<{ path: string; content: string }> }
export interface CampusTaskDetail { task: CampusTask; claimed: boolean; claims: CampusClaim[]; workbenchVersion?: string }
export interface CourseTip {
  id: string; signature: string; reason: string; guidance: string; reference: 'instructions' | 'criteria';
  author: string; updatedAt: string; withdrawn: boolean;
}
export interface CourseLibrary {
  revision: string; version: string | null; label: string; assistants: Array<{ id: number; login: string }>; tips: CourseTip[];
}
export interface CourseTips {
  taskId: string; repositoryId: number; version: string; label: string;
  tips: Array<Pick<CourseTip, 'id' | 'signature' | 'reason' | 'guidance' | 'author'> & { path: string }>;
}
export interface CodeVersion { repositoryId: number; commitSha: string; paths: string[] }
export const pagesLimits = { files: 200, fileMiB: 5, siteMiB: 20 } as const;
export interface StaticDeployment { id: string; repositoryId: number; repositoryName: string; repositoryOwnerId?: number | null; commitSha: string | null; directory: string; createdAt: string; fileCount: number; bytes: number }
export interface PagesQuickSource { commitSha: string; directories: string[]; guidance?: string }
export interface PagesSource {
  repositoryId: number; revision: string; branch: string; directory: string; enabled: boolean;
  repositoryOwner: string; repositoryOwnerId: number | null; configuredBy: number;
  updatedAt: string; checkedAt: string | null; lastCommitSha: string | null;
  retry?: { commitSha: string; retriesUsed: number; notBefore: number };
}
export interface PagesRun {
  id: string; repositoryId: number; sourceRevision: string; branch: string; directory: string;
  commitSha: string | null; trigger: 'source' | 'push' | 'manual'; status: 'running' | 'succeeded' | 'failed' | 'cancelled';
  startedAt: string; finishedAt: string | null; deploymentId: string | null; log: string[];
}
export interface StaticSite { repositoryId: number; activeId: string | null; url: string; deployments: StaticDeployment[]; source?: PagesSource | null; runs?: PagesRun[] }
export interface PagesStatus { configured: boolean; origin?: string; automatic?: boolean; pollSeconds?: number; maintenance?: boolean; publicVerification?: 'per-request'; readerConfigured?: boolean; agentDeploy?: boolean }
