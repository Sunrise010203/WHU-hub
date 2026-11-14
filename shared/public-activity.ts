import type { SocialUser } from './social';

export const PUBLIC_ACTIVITY_TYPES = ['create_repo', 'rename_repo', 'star_repo', 'watch_repo', 'commit_repo', 'create_issue', 'create_pull_request', 'transfer_repo', 'push_tag', 'comment_issue', 'merge_pull_request', 'close_issue', 'reopen_issue', 'close_pull_request', 'reopen_pull_request', 'delete_tag', 'delete_branch', 'mirror_sync_push', 'mirror_sync_create', 'mirror_sync_delete', 'approve_pull_request', 'reject_pull_request', 'comment_pull', 'publish_release', 'pull_review_dismissed', 'pull_request_ready_for_review', 'auto_merge_pull_request'] as const;
export type PublicActivityType = typeof PUBLIC_ACTIVITY_TYPES[number];
export interface PublicActivity {
  id: number;
  type: PublicActivityType;
  createdAt: string;
  repository: { id: number; owner: string; name: string };
}
export interface PublicActivityWindow {
  user: SocialUser;
  activities: PublicActivity[];
  page: number;
  hasMore: boolean;
  windowComplete: boolean;
  nonAtomic: true;
}
