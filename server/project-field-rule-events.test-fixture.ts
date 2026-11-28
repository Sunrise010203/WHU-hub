import { createHash } from 'node:crypto';
import { ProjectEventStore } from './project-event-store';
import { parseProjectEventPage } from './project-event-contract';
import { projectEventPageFixture, eventResponse, eventSelection, issueEventFact, memberEventFact, projectEventFact } from './project-event.test-fixture';

export { issueEventFact, memberEventFact, projectEventFact };
export const ruleStream = { id: 'a'.repeat(64), binding: 'b'.repeat(64), actor: 4, repository: 1 };
export const ruleEvent = (kind: string, before: any, after: any, at = 101) => ({ kind, before, after, at });
export function ruleHistory(events: Array<ReturnType<typeof ruleEvent>>, member = true, issue = issueEventFact()) {
  const page = projectEventPageFixture(); page.events = events.map((e, i) => { const fact = e.after || e.before; return { key: createHash('sha256').update('rule-event-' + i).digest('hex'), kind: e.kind, project_id: e.kind.startsWith('issue.') ? 0 : e.kind.startsWith('project.') ? fact.id : fact.project_id, issue_id: e.kind.startsWith('issue.') ? fact.id : e.kind.startsWith('membership.') ? fact.issue_id : 0, before_data: JSON.stringify(e.before), after_data: JSON.stringify(e.after), observed_unix: e.at }; });
  page.baseline[1].data = JSON.stringify(issue); page.baseline[2].data = JSON.stringify({ ...memberEventFact(), is_pull: issue.is_pull });
  if (!member) page.baseline.pop();
  const store = new ProjectEventStore(':memory:'); try { store.commit(ruleStream, 0, parseProjectEventPage(eventResponse(page), eventSelection)); return store.history(ruleStream, 1); } finally { store.close(); }
}
