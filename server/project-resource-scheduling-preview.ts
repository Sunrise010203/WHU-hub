import type { ProjectResourceSchedule, ProjectResourceSchedulingInput, ProjectResourceSchedulingPreview } from '../shared/project-resource-scheduling';
import { projectRecursivePlanning as recursivePlanning } from './project-recursive-planning';
import { projectResourceScheduling } from './project-resource-scheduling';
import { PortalError, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import type { projectPortfolioInput } from './project-portfolio';
import type { ProjectCustomView } from './project-custom-view';
import type { MetadataAccess } from './issue-metadata';

export async function projectResourceSchedulingPreview(input: ProjectResourceSchedulingInput, adapter: GiteaAdapter, targets: ReturnType<typeof projectPortfolioInput>, customView: ProjectCustomView, current: () => Promise<Identity>, access: MetadataAccess, completion?: { authorize(): Promise<void>; assertCurrent(): void; observe?(value: ProjectResourceSchedulingPreview): void }): Promise<ProjectResourceSchedulingPreview> {
  let schedule: ProjectResourceSchedule | undefined;
  const planning = await recursivePlanning(adapter, targets, customView, current, access, (portfolio, value) => {
    const next = projectResourceScheduling(value.graph.nodes, value.graph.edges, input);
    if (Buffer.byteLength(JSON.stringify({ planning: { portfolio, ...value, complete: true, nonAtomic: true }, schedule: next, complete: true, nonAtomic: true })) > 256 * 1024) throw new PortalError(413, 'PROJECT_SCHEDULING_LIMIT', '完整未筛规划及排程超过容量，不会返回部分建议。');
    completion?.observe?.({ planning: { portfolio, ...value, complete: true, nonAtomic: true }, schedule: next, complete: true, nonAtomic: true });
    schedule = next;
  }, completion);
  return { planning, schedule: schedule!, complete: true, nonAtomic: true };
}
