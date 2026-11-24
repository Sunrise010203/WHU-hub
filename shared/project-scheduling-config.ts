import type { ProjectPortfolioRequest } from './project-portfolio';
import type { ProjectResourceSchedulingInput } from './project-resource-scheduling';

export interface ProjectSchedulingDefinition { planning: ProjectPortfolioRequest; scheduling: ProjectResourceSchedulingInput }
export interface ProjectSchedulingBinding {
  repositoryId: number; projectId: number; projectCreatedUnix: number; projectCreatorId: number;
  ownerId: number; ownerType: 'individual' | 'organization'; owner: string; name: string; createdAt: string;
}
export interface ProjectSchedulingActor { id: number; login: string }
export interface SavedProjectScheduling {
  schemaVersion: 1; id: string; revision: number; name: string; archived: boolean;
  anchor: ProjectSchedulingBinding; bindings: ProjectSchedulingBinding[];
  definition: ProjectSchedulingDefinition;
  createdBy: ProjectSchedulingActor; updatedBy: ProjectSchedulingActor; createdAt: string; updatedAt: string;
}
