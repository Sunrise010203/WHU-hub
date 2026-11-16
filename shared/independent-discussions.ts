// Independent domain, deliberately not the Issue/PR Discussion DTO in contracts.ts.
export type DiscussionCategoryKind = 'conversation' | 'question' | 'announcement';
export interface DiscussionCategory { id: string; name: string; kind: DiscussionCategoryKind; archived: boolean }
export interface DiscussionAuthor { id: number; login: string }
export interface IndependentTopicSummary {
  id: string; categoryId: string; title: string; author: DiscussionAuthor; createdAt: string; replyCount: number; answerId: string | null;
}
export interface IndependentTopic extends IndependentTopicSummary { body: string }
export interface IndependentReply { id: string; parentId: string | null; body: string; author: DiscussionAuthor; createdAt: string }
export interface DiscussionPage<T> { items: T[]; total: number; page: number; pageSize: 20 }
export interface IndependentDiscussionCatalog { revision: number; enabled: boolean; categories: DiscussionCategory[]; topics: DiscussionPage<IndependentTopicSummary> }
export interface IndependentDiscussionDetail { revision: number; topic: IndependentTopic; category: DiscussionCategory; replies: DiscussionPage<IndependentReply>; acceptedAnswer: IndependentReply | null }
export interface DiscussionWriteResult { revision: number; categoryId?: string; topicId?: string; replyId?: string; enabled?: boolean }
