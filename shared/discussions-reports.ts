import type { DiscussionPage } from './independent-discussions';

export type DiscussionReportReason = 'spam' | 'abuse' | 'off-topic' | 'other';
export type DiscussionReportStatus = 'pending' | 'reviewing' | 'resolved' | 'dismissed';
export interface DiscussionReport {
  id: string; topicId: string; replyId: string | null; targetVersion: number; reason: DiscussionReportReason; detail: string;
  status: DiscussionReportStatus; version: number; createdAt: string; updatedAt: string; reporterId?: number;
}
export interface DiscussionReportEvent { version: number; status: DiscussionReportStatus; actorId: number; note: string | null; createdAt: string; eventRevision: number }
export interface DiscussionReports { revision: number; reports: DiscussionPage<DiscussionReport> }
export interface DiscussionReportDetail { revision: number; report: DiscussionReport; events?: DiscussionPage<DiscussionReportEvent> }
