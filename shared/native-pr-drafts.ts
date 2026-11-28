export interface DraftSelection {
  pull_request_id: number; base_repo_id: number; head_repo_id: number; base_branch: string; head_branch: string;
}
export interface NativeDraftState {
  capability: 'independent-pr-draft-v1'; selection: DraftSelection; issue_id: number; index: number; context_id: string;
  draft: boolean; draft_revision: number; legacy_wip: boolean; merge_blocked: boolean; merge_intent_pending: boolean;
  is_closed: boolean; has_merged: boolean; can_transition: boolean; head_commit_id: string; base_commit_id: string;
}
export interface DraftTransition {
  selection: DraftSelection; expected_context_id: string; expected_draft: boolean; expected_revision: number;
  draft: boolean; head_commit_id: string; base_commit_id: string;
}
export interface DraftCreateContext {
  capability: 'independent-pr-draft-v1'; headRepoId: number; baseBranch: string; headBranch: string; baseSha: string; headSha: string;
}
export interface DraftCreateInput {
  headRepoId: number; baseBranch: string; headBranch: string; baseSha: string; headSha: string; title: string; body: string; draft: true;
}
export interface DraftPreview { capability: 'independent-pr-draft-v1'; revision: string; nonAtomic: true }
export interface DraftSubmission<T> { input: T; expectedPreview: string; confirm: true; nonAtomic: true }
