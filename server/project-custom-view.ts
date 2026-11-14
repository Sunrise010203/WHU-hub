import { PortalError } from './domain';
import { projectsActor } from './projects-read';
import type { ProjectView, ProjectViewFilters } from '../shared/project-view';
import { metadataInput, type MetadataContext } from './issue-metadata';
import { projectView, projectViewQuery } from './project-view';
import { ProjectCustomFields, projectFieldChanged } from './project-custom-fields';
import { parseProjectFieldExpression, parseProjectFieldSort } from './project-field-expression';

export type ProjectCustomView = (c: MetadataContext, projectId: number, filters: ProjectViewFilters) => Promise<ProjectView>;
export function projectCustomViewQuery(raw: unknown): ProjectViewFilters {
  const input = metadataInput(raw, ['kind','state','q','columnId','sort','labelIds','labelMode','assigneeIds','assigneeMode','milestoneIds','where','customWhere','customSort']);
  const { customWhere, customSort, ...native } = input, filters = projectViewQuery(native, true);
  if (customWhere !== undefined) filters.customWhere = parseProjectFieldExpression(customWhere); if (customSort !== undefined) filters.customSort = parseProjectFieldSort(customSort); return filters;
}
export async function projectFieldScope(c: MetadataContext, projectId: number) { const { repo } = await c.refresh(); return { key: JSON.stringify([c.id, repo.ownerId, repo.owner, repo.name]), projectId }; }
export function projectCustomView(store: ProjectCustomFields): ProjectCustomView {
  return async (c, projectId, filters) => {
    const identity = c.identity, bound = projectsActor(identity), current = await c.refresh();
    if (projectsActor(identity) !== bound || projectsActor(current.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
    const repo = current.repo, scope = { key: JSON.stringify([c.id, repo.ownerId, repo.owner, repo.name]), projectId }, snapshot = store.get(scope), view = await projectView(c, projectId, filters, snapshot);
    if (projectsActor(identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
    if (store.revision(scope) !== snapshot.revision) throw projectFieldChanged(); return view;
  };
}
