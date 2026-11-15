import type { ProjectView, ProjectViewFilters } from './project-view';

export interface SavedProjectView {
  schemaVersion: 1;
  id: string;
  repoId: number;
  projectId: number;
  creator: { id: number; login: string };
  visibility: 'personal' | 'shared';
  name: string;
  query: Record<string, string>;
  filters: ProjectViewFilters;
  revision: number;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface SavedProjectViewPage { items: SavedProjectView[]; page: number; hasMore: boolean }
export interface AppliedProjectView { savedView: SavedProjectView; view: ProjectView }
