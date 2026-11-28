import { projectRequiredGuard } from './project-required';
import { PortalError } from './domain';
import { projectsActor } from './projects-read';
import type { ProjectView, ProjectViewFilters } from '../shared/project-view';
import { metadataInput, type MetadataContext } from './issue-metadata';
import { projectView, projectViewQuery } from './project-view';
import { ProjectCustomFields, projectFieldChanged, projectMultiSelectDisabled, projectMultiSelectGuard, projectIterationsDisabled, projectIterationsGuard, projectRecurringGuard } from './project-custom-fields';
import { parseProjectFieldExpression, parseProjectFieldSort, projectExpressionUsesMulti, projectExpressionUsesIterations } from './project-field-expression';
import { parseProjectCombinedExpression } from './project-combined-expression';
import { projectFormulasGuard } from './project-formulas';

export type ProjectCustomView = (c: MetadataContext, projectId: number, filters: ProjectViewFilters, checkComplete?: (view: ProjectView) => void, captureCurrent?: (assertCurrent: () => void) => void) => Promise<ProjectView>;
export function projectCustomViewQuery(raw: unknown, allowCombined = false, allowMembership = false, allowMultiSelect = false, allowIterations = false): ProjectViewFilters {
  const input = metadataInput(raw, ['kind','state','q','columnId','sort','labelIds','labelMode','assigneeIds','assigneeMode','milestoneIds','where','customWhere','customSort',...(allowCombined ? ['combinedWhere'] : []),...(allowMembership ? ['includeUnassigned','placement'] : [])]);
  const { customWhere, customSort, combinedWhere, ...native } = input, filters = projectViewQuery(native, true, allowMembership);
  if (combinedWhere !== undefined) filters.combinedWhere = parseProjectCombinedExpression(combinedWhere);
  if (customWhere !== undefined) filters.customWhere = parseProjectFieldExpression(customWhere); if (customSort !== undefined) filters.customSort = parseProjectFieldSort(customSort);
  if (!allowMultiSelect && (projectExpressionUsesMulti(filters.customWhere) || projectExpressionUsesMulti(filters.combinedWhere))) throw projectMultiSelectDisabled();
  if (!allowIterations && (projectExpressionUsesIterations(filters.customWhere) || projectExpressionUsesIterations(filters.combinedWhere))) throw projectIterationsDisabled(); return filters;
}
export async function projectFieldScope(c: MetadataContext, projectId: number) { const { repo } = await c.refresh(); return { key: JSON.stringify([c.id, repo.ownerId, repo.owner, repo.name]), projectId }; }
export function projectCustomView(store: ProjectCustomFields, allowCombined = false, allowMembership = false, allowMultiSelect = false, allowIterations = false, allowRecurring = false, allowFormulas = false, allowRequired = false): ProjectCustomView {
  return async (c, projectId, filters, checkComplete, captureCurrent) => {
    if (filters.includeUnassigned && !allowMembership) throw new PortalError(503, 'PROJECT_MEMBERSHIP_DISABLED', '当前环境未开放Projects完整成员读取。');
    if (filters.combinedWhere && !allowCombined) throw new PortalError(503, 'PROJECT_COMBINED_FILTERS_DISABLED', '当前环境未开放Projects混合字段查询。');
    const identity = c.identity, bound = projectsActor(identity), current = await c.refresh();
    if (projectsActor(identity) !== bound || projectsActor(current.identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
    const repo = current.repo, scope = { key: JSON.stringify([c.id, repo.ownerId, repo.owner, repo.name]), projectId }, snapshot = store.get(scope);
    projectMultiSelectGuard(snapshot, allowMultiSelect); projectIterationsGuard(snapshot, allowIterations); projectRecurringGuard(snapshot, allowRecurring);
    projectFormulasGuard(snapshot, allowFormulas); projectRequiredGuard(snapshot, allowRequired);
    if (!allowMultiSelect && (projectExpressionUsesMulti(filters.customWhere) || projectExpressionUsesMulti(filters.combinedWhere))) throw projectMultiSelectDisabled();
    if (!allowIterations && !allowRecurring && (projectExpressionUsesIterations(filters.customWhere) || projectExpressionUsesIterations(filters.combinedWhere))) throw projectIterationsDisabled();
    const view = await projectView(c, projectId, filters, snapshot, checkComplete);
    const assertCurrent = () => {
      if (projectsActor(identity) !== bound) throw new PortalError(401, 'SESSION_EXPIRED', '登录身份或凭据已变化。');
      if (store.revision(scope) !== snapshot.revision) throw projectFieldChanged();
    };
    assertCurrent(); captureCurrent?.(assertCurrent); return view;
  };
}
