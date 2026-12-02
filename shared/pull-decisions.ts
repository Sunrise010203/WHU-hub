import type { Review } from './contracts';

const isDecision = (review: Review) => review.state === 'APPROVED' || review.state === 'REQUEST_CHANGES';
export function pullDecisions(items: Review[], head: string) {
  const latest = new Map<string, Review>();
  for (const item of [...items].sort((first, second) => first.createdAt.localeCompare(second.createdAt) || first.id - second.id)) {
    if (isDecision(item)) latest.set(`${item.author.id}:${item.commitSha}`, item);
  }
  const decisions = [...latest.values()].sort((first, second) => second.createdAt.localeCompare(first.createdAt) || second.id - first.id);
  return {
    approved: decisions.some(item => item.commitSha === head && !item.dismissed && !item.stale && item.state === 'APPROVED'),
    rejected: decisions.find(item => item.commitSha === head && !item.dismissed && !item.stale && item.state === 'REQUEST_CHANGES'),
    priorRejection: decisions.find(item => /^[a-f0-9]{40}$/.test(item.commitSha) && item.commitSha !== head && !item.dismissed && item.state === 'REQUEST_CHANGES'),
  };
}
