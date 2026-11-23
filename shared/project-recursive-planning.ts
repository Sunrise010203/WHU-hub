import type { ProjectPlanning } from './project-planning';

export interface ProjectRecursivePlanning extends Omit<ProjectPlanning, 'graph'> {
  graph: Omit<ProjectPlanning['graph'], 'scope'> & { scope: 'selected-project-members-and-recursive-relations' };
}
