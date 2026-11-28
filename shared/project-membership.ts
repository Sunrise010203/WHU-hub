import type { DependencyNode } from './issue-dependencies';

export interface NativeMembershipProject {
  id: number; repository_id: number; creator_id: number; title: string; description: string; is_closed: boolean;
  template_type: number; card_type: number; created_unix: number; updated_unix: number; closed_date_unix: number;
}
export interface NativeMembershipColumn {
  id: number; project_id: number; creator_id: number; title: string; color: string; default: boolean;
  sorting: number; created_unix: number; updated_unix: number;
}
export interface NativeMembershipRow {
  id: number; issue_id: number; project_id: number; stored_column_id: number; unassigned: boolean; column_id: number | null; sorting: string;
}
export interface NativeMembershipIssue { issue: DependencyNode; content_sha256: string; updated_unix: number }
export interface NativeMembershipContext {
  capability: 'project-membership-guarded-v1'; projects_write: boolean; repository_id: number; owner: string; repository: string; repository_archived: boolean;
  project_id: number; exists: boolean; project: NativeMembershipProject | null; columns: NativeMembershipColumn[];
  members: NativeMembershipRow[]; other_memberships: NativeMembershipRow[]; issues: NativeMembershipIssue[];
  target_id: number; revision: string; complete: true;
}

export type MembershipPosition = { unassigned: true; columnId: 0 } | { unassigned: false; columnId: number };
export type MembershipEdit =
  | { operation: 'attach' | 'place'; targetId: number; position: MembershipPosition }
  | { operation: 'detach'; targetId: number }
  | { operation: 'reorder'; columnId: number; issueIds: number[] }
  | { operation: 'delete-column'; columnId: number; position: MembershipPosition }
  | { operation: 'delete-project' };
export interface MembershipPreview { edits: MembershipEdit[]; contexts: NativeMembershipContext[]; willChange: boolean[]; revision: string; complete: true; nonAtomic: true }
export interface MembershipOperation { operationId: string; projectId: number; state: 'completed' | 'stopped' | 'unknown'; steps: Array<{ edit: MembershipEdit; status: 'not_dispatched' | 'verified' | 'unknown' | 'unchanged' }>; createdAt: string }
