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
