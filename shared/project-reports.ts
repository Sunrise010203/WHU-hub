export const PROJECT_REPORT_REASONS = ['spam', 'abuse', 'other'] as const;
export const PROJECT_REPORT_STATUSES = ['pending', 'reviewing', 'resolved', 'dismissed'] as const;
export type ProjectReportReason = typeof PROJECT_REPORT_REASONS[number];
export type ProjectReportStatus = typeof PROJECT_REPORT_STATUSES[number];
export interface ProjectReport {
  id: string;
  repoId: number;
  reason: ProjectReportReason;
  detail: string;
  status: ProjectReportStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface ProjectModerationReport extends ProjectReport {
  reporterId: number;
  projectAtSubmission: { owner: string; name: string; createdAt: string };
}
export interface ProjectReportEvent {
  version: number;
  status: ProjectReportStatus;
  actorId: number;
  note: string | null;
  createdAt: string;
}
