// Explicit native contracts; these are not inferred legacy comment collections.
export interface ReviewSelection { pull_request_id: number; base_repo_id: number; head_repo_id: number; base_branch: string; head_branch: string }
export interface NativeReviewContext { selection: ReviewSelection; commit_id: string; base_commit_id: string; number: number; state: 'open' | 'closed'; merged: boolean; capability: 'review-threads-v1'; suggestionsCapability: 'review-suggestions-v1'; nonAtomic: true }
export interface ReviewThreadRoot { path: string; side: 'old' | 'new'; start_line: number; end_line: number; body: string }
export interface ThreadedReviewInput { selection: ReviewSelection; event: 'COMMENT' | 'APPROVED' | 'REQUEST_CHANGES'; body: string; commit_id: string; base_commit_id: string; threads: ReviewThreadRoot[] }
export interface ReviewThread { id: number; review_id: number; root_comment_id: number; revision: number; selection: ReviewSelection; commit_id: string; base_commit_id: string; merge_base_id: string; blob_id: string; path: string; side: 'old' | 'new'; start_line: number; end_line: number; resolve_doer_id: number; outdated: boolean; outdated_reason: string }
export interface ReviewThreadComment { id: number; parent_id: number; user: { id: number; login: string }; body: string; content_version: number; deleted: boolean; created_at: string; updated_at: string }
export interface ReviewThreadSnapshot { thread: ReviewThread; comments: ReviewThreadComment[]; has_more: boolean }
export interface ReviewThreadMutation { selection: ReviewSelection; expected_revision: number; action: 'REPLY' | 'EDIT' | 'DELETE' | 'RESOLVE' | 'UNRESOLVE'; parent_id?: number; comment_id?: number; body?: string }
export interface ReviewSuggestionBinding { selection: ReviewSelection; expected_revision: number; review_id: number; comment_id: number; content_version: number; commit_id: string; blob_id: string; start_line: number; end_line: number }
export interface ReviewSuggestionIntent { id: number; thread_id: number; suggestion_id: number; source_repo_id: number; publisher_id: number; thread_revision: number; old_head: string; new_head: string; state: 'PUBLISHING' | 'APPLIED' | 'REJECTED' }
export interface ReviewSuggestion { id: number; thread_id: number; comment_id: number; content_version: number; thread_revision: number; creator_id: number; replacement: string; intent?: ReviewSuggestionIntent }
export interface NativeReviewPreview { revision: string; capability: 'review-threads-v1'; suggestionsCapability: 'review-suggestions-v1'; nonAtomic: true }
export interface NativeReviewSubmission<T> { input: T; expectedPreview: string; confirm: true; nonAtomic: true }
