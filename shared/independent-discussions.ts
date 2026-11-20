// Independent domain, deliberately not the Issue/PR Discussion DTO in contracts.ts.
export type DiscussionCategoryKind = 'conversation' | 'question' | 'announcement';
export interface DiscussionCategory { id: string; name: string; kind: DiscussionCategoryKind; archived: boolean }
export interface DiscussionTag { id: string; name: string; color: string; archived: boolean }
export interface DiscussionAuthor { id: number; login: string }
export interface IndependentTopicSummary {
  id: string; categoryId: string; title: string; author: DiscussionAuthor; createdAt: string; replyCount: number; answerId: string | null;
  tags?: DiscussionTag[]; contentVersion?: number; moderation?: { pinned: boolean; locked: boolean; closed: boolean; hidden: boolean };
}
export interface IndependentTopic extends IndependentTopicSummary { body: string }
export interface IndependentReply { id: string; parentId: string | null; body: string; author: DiscussionAuthor; createdAt: string; contentVersion?: number; hidden?: boolean; parentHidden?: boolean }
export interface DiscussionPage<T> { items: T[]; total: number; page: number; pageSize: 20 }
export interface IndependentDiscussionCatalog { revision: number; enabled: boolean; categories: DiscussionCategory[]; tags?: DiscussionTag[]; topics: DiscussionPage<IndependentTopicSummary> }
export interface IndependentDiscussionDetail { revision: number; topic: IndependentTopic; category: DiscussionCategory; replies: DiscussionPage<IndependentReply>; acceptedAnswer: IndependentReply | null }
export interface DiscussionWriteResult { revision: number; tagId?: string; categoryId?: string; topicId?: string; replyId?: string; enabled?: boolean; notificationId?: string; subscribed?: boolean; read?: boolean; deletedNotificationIds?: string[]; reportId?: string; reportStatus?: import('./discussions-reports').DiscussionReportStatus }
export interface DiscussionPastVersion { version: number; title: string | null; body: string; replacedAt: string; replacedBy: DiscussionAuthor; supersededAtRevision: number }
export interface DiscussionHistory { revision: number; topicId: string; replyId: string | null; currentVersion: number; versions: DiscussionPage<DiscussionPastVersion> }
export interface IndependentDiscussionSearch { revision: number; topics: DiscussionPage<IndependentTopicSummary> }
export interface DiscussionSubscription { revision: number; topicId: string; subscribed: boolean }
export interface DiscussionNotification { id: string; topicId: string; replyId: string | null; actorId: number; action: string; eventRevision: number; createdAt: string; read: boolean }
export interface DiscussionInbox { revision: number; unreadTotal: number; notifications: DiscussionPage<DiscussionNotification> }
