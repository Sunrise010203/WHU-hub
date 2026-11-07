import type { RepoInput, Repository, RepositoryScenario, RepoSettings } from '../shared/contracts';
import { PortalError } from './domain';

const scenarios: RepositoryScenario[] = ['coursework', 'research', 'personal', 'open-source'];
export const scenarioTopic = (scenario: RepositoryScenario) => `luojia-scenario-${scenario}`;
export function creationPolicy(input: RepoInput): RepoInput {
  if (input.scenario !== undefined && !scenarios.includes(input.scenario)) throw new PortalError(400, 'INVALID_SCENARIO', '项目场景无效。');
  return { ...input, visibility: input.scenario === 'coursework' ? 'private' : input.visibility };
}
export function repositoryScenario(topics: string[]): RepositoryScenario | null {
  if (!Array.isArray(topics) || topics.some(topic => typeof topic !== 'string')) throw new PortalError(502, 'INVALID_SCENARIO_RESPONSE', '项目场景标记无效。');
  // A coursework marker always wins, even if a native administrator added conflicting markers.
  if (topics.includes(scenarioTopic('coursework'))) return 'coursework';
  const values = topics.filter(topic => topic.startsWith('luojia-scenario-'));
  const result = scenarios.find(scenario => values.includes(scenarioTopic(scenario)));
  if (values.length > 1 || values.length && !result) throw new PortalError(502, 'INVALID_SCENARIO_RESPONSE', '项目场景标记无效。');
  return result || null;
}
export function assertRepositoryVisibility(repo: Repository, input: RepoSettings): void {
  if (repositoryScenario(repo.topics) === 'coursework' && input.visibility !== 'private') throw new PortalError(403, 'COURSEWORK_VISIBILITY_LOCKED', '课程作业项目仅限成员可见，不能改为全校可见。');
}
