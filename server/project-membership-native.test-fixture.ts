import type { NativeMembershipContext, NativeMembershipRow } from '../shared/project-membership';

export const membershipRowFixture = (id: number, issueId: number, columnId: number | null, sorting = '0'): NativeMembershipRow => ({ id, issue_id: issueId, project_id: 2, stored_column_id: columnId || 0, unassigned: columnId === null, column_id: columnId, sorting });
export function membershipContextFixture(targetId = 13): NativeMembershipContext {
  return {
    capability: 'project-membership-guarded-v1', projects_write: true, repository_id: 1, owner: 'owner', repository: 'source', repository_archived: false, project_id: 2, exists: true,
    project: { id: 2, repository_id: 1, creator_id: 4, title: 'PRIVATE-PROJECT', description: '', is_closed: false, template_type: 0, card_type: 0, created_unix: 0, updated_unix: 0, closed_date_unix: 0 },
    columns: [5, 6].map(id => ({ id, project_id: 2, creator_id: 4, title: 'PRIVATE-COLUMN', color: '', default: id === 5, sorting: id - 5, created_unix: 0, updated_unix: 0 })),
    members: [membershipRowFixture(1, 10, 5), membershipRowFixture(2, 11, 5), membershipRowFixture(3, 12, null)], other_memberships: [],
    issues: [...new Set([10, 11, 12, ...(targetId > 0 ? [targetId] : [])])].sort((a, b) => a - b).map(id => ({ issue: { id, repository_id: 1, owner: 'owner', repository: 'source', number: id, kind: id % 2 ? 'pull' : 'issue', title: 'PRIVATE-TITLE-' + id, state: 'open' }, content_sha256: 'b'.repeat(64), updated_unix: 0 })),
    target_id: targetId, revision: 'a'.repeat(64), complete: true,
  };
}
