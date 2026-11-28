export const eventSelection = { actorId: 4, repositoryId: 1 };
export const eventHeaders = () => new Headers({ 'X-Gitea-Project-Events': 'guarded-v1', 'Cache-Control': 'no-store, private' });
export const projectEventFact = () => ({ id: 2, title: 'PRIVATE-PROJECT', description_sha256: 'b'.repeat(64), owner_id: 0, repo_id: 1, creator_id: 4, is_closed: false, template_type: 0, card_type: 0, type: 2 });
export const issueEventFact = () => ({ id: 10, repo_id: 1, index: 3, is_pull: false, is_closed: false, closed_unix: 0, time_estimate: 60, assignee_ids: [], pull_known: false, has_merged: false, merged_unix: 0 });
export const memberEventFact = () => ({ id: 7, issue_id: 10, project_id: 2, column_id: 0, sorting: 0, unassigned: true, issue_known: true, repo_id: 1, issue_index: 3, is_pull: false, is_closed: false, time_estimate: 60 });
export function projectEventPageFixture() {
  return { capability: 'project-events-guarded-v1', actor_id: 4, repository_id: 1, epoch: 'A'.repeat(26), coverage_observed_unix: 100, baseline_present: true,
    baseline: [
      { key: 'a'.repeat(64), kind: 'project', entity_id: 2, project_id: 2, issue_id: 0, data: JSON.stringify(projectEventFact()) },
      { key: 'b'.repeat(64), kind: 'issue', entity_id: 10, project_id: 0, issue_id: 10, data: JSON.stringify(issueEventFact()) },
      { key: 'c'.repeat(64), kind: 'membership', entity_id: 7, project_id: 2, issue_id: 10, data: JSON.stringify(memberEventFact()) },
    ], events: [{ key: 'd'.repeat(64), kind: 'issue.updated', project_id: 0, issue_id: 10, before_data: JSON.stringify(issueEventFact()), after_data: JSON.stringify({ ...issueEventFact(), is_closed: true, closed_unix: 101 }), observed_unix: 101 }], next_cursor: Buffer.alloc(130, 1).toString('base64url'), caught_up: true };
}
export const eventResponse = (value: unknown = projectEventPageFixture()) => ({ status: 200, headers: eventHeaders(), data: Buffer.from(JSON.stringify(value)) });
