import type { ProjectRoadmap, ProjectRoadmapOptions, ProjectRoadmapSource } from './project-roadmap';

export interface ProjectPortfolioTarget {
  repositoryId: number;
  projectId: number;
  source: ProjectRoadmapSource;
  query?: Record<string, string>;
}
export interface ProjectPortfolioRequest extends Omit<ProjectRoadmapOptions, 'source' | 'scale'> { scale?: ProjectRoadmapOptions['scale']; targets: ProjectPortfolioTarget[] }
export interface ProjectPortfolio extends Omit<ProjectRoadmapOptions, 'source'> {
  groups: Array<{ repository: { id: number; owner: string; name: string }; projectId: number; roadmap: ProjectRoadmap }>;
  coverage: { projects: number; totalCards: number; matchedCards: number };
  complete: true;
  nonAtomic: true;
}
