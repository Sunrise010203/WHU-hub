import type { ProjectPortfolio, ProjectPortfolioRequest } from './project-portfolio';

export interface SavedProjectRoadmap {
  schemaVersion: 1;
  id: string;
  repoId: number;
  projectId: number;
  creator: { id: number; login: string };
  visibility: 'personal' | 'shared';
  name: string;
  definition: ProjectPortfolioRequest;
  revision: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface SavedProjectRoadmapPage { items: SavedProjectRoadmap[]; page: number; hasMore: boolean }
export interface AppliedProjectRoadmap { savedRoadmap: SavedProjectRoadmap; roadmap: ProjectPortfolio }
export interface ArchivedProjectRoadmap { id: string; revision: number; archived: true }
