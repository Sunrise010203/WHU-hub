import type { ProjectFieldExpression, ProjectFieldSchema, ProjectFieldSort, ProjectFieldValue } from './project-custom-fields';
import type { ProjectBoardFilters, ProjectCard, ProjectColumnMetadata, RepositoryProject } from './projects';
import type { ProjectViewExpression } from './project-view-expression';
import type { ProjectCombinedExpression } from './project-combined-expression';

export type ProjectViewSelection = { ids: number[]; mode: 'any' | 'all' } | 'none';
export interface ProjectViewFilters extends Omit<ProjectBoardFilters, 'labelId' | 'assigneeId' | 'milestoneId'> {
  labels?: ProjectViewSelection;
  assignees?: ProjectViewSelection;
  milestones?: number[] | 'none';
  where?: ProjectViewExpression;
  customWhere?: ProjectFieldExpression;
  customSort?: ProjectFieldSort;
  combinedWhere?: ProjectCombinedExpression;
  includeUnassigned?: true;
  placement?: 'placed' | 'unassigned';
}
export interface ProjectViewMetadata {
  labels: Array<{ id: number; name: string; color: string }>;
  assignees: Array<{ id: number; login: string }>;
  milestone: { id: number; title: string; state: 'open' | 'closed' } | null;
}
export interface ProjectViewCard extends ProjectCard, ProjectViewMetadata { columnId: number | null; requiredMissing?: string[]; customValues?: Record<string, ProjectFieldValue> }
export interface ProjectView {
  customFields?: ProjectFieldSchema;
  requiredValidation?: { scope: 'placed-cards' | 'project-members'; missingCards: number; missingValues: number };
  project: RepositoryProject;
  columns: ProjectColumnMetadata[];
  cards: ProjectViewCard[];
  filters: ProjectViewFilters;
  coverage: { scope: 'placed-cards' | 'project-members'; totalCards: number; matchedCards: number };
  complete: true;
  nonAtomic: true;
}
