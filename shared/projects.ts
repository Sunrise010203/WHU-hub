export interface RepositoryProject { id: number; title: string; description: string; state: 'open' | 'closed' }
export interface ProjectCard { id: number; number: number; title: string; state: 'open' | 'closed'; kind: 'issue' | 'pull'; updatedAt: string }
export interface ProjectColumn<T extends ProjectCard = ProjectCard> { id: number; title: string; color: string; default: boolean; sorting: number; cards: T[] }
export interface ProjectCatalog { projects: RepositoryProject[]; complete: true; nonAtomic: true }
export interface ProjectBoard<T extends ProjectCard = ProjectCard> { project: RepositoryProject; columns: ProjectColumn<T>[]; complete: true; nonAtomic: true }
export type ProjectMetadataFilterValue = number | 'none';
export interface ProjectBoardFilters { kind: 'all' | ProjectCard['kind']; state: 'all' | ProjectCard['state']; q: string; columnId: number | null; sort: 'native' | 'updated-asc' | 'updated-desc' | 'title-asc' | 'title-desc'; labelId?: ProjectMetadataFilterValue; assigneeId?: ProjectMetadataFilterValue; milestoneId?: ProjectMetadataFilterValue }
export interface FilteredProjectBoard extends ProjectBoard { filters: ProjectBoardFilters; coverage: { scope: 'placed-cards'; totalCards: number; matchedCards: number } }
export interface ProjectManagement { project: RepositoryProject; revision: string; nonAtomic: true }
export interface ProjectCreationContext { projects: RepositoryProject[]; revision: string; nonAtomic: true }
export type ProjectColumnMetadata = Omit<ProjectColumn, 'cards'>;
export interface ProjectColumnsManagement { project: RepositoryProject; columns: ProjectColumnMetadata[]; revision: string; nonAtomic: true }
export interface ProjectColumnResult { column: ProjectColumnMetadata; revision: string; nonAtomic: true }
export interface ProjectColumnOrderResult extends ProjectColumnResult { columns: ProjectColumnMetadata[] }
export interface ProjectCardPlacementManagement { project: RepositoryProject; card: ProjectCard; columns: Array<{ id: number; title: string }>; columnId: number | null; revision: string; nonAtomic: true }
export interface ProjectCardPlacementResult { card: ProjectCard; columnId: number; revision: string; nonAtomic: true }
export interface ProjectCardDetachmentResult { card: ProjectCard; columnId: null; revision: string; nonAtomic: true }
export interface ProjectColumnDefaultResult extends ProjectColumnResult { columns: ProjectColumnMetadata[] }
