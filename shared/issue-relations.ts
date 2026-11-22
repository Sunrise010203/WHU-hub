import type { DependencyNode } from './issue-dependencies';

export type RelationNode = DependencyNode;
export type RelationType = 'parent' | 'duplicate' | 'related';
export interface RelationEdge { type: RelationType; source: RelationNode; target: RelationNode }
export interface RelationContext {
  capability: 'issue-relations-guarded-v1'; issue: RelationNode; target: RelationNode; relations: RelationEdge[];
  children: { open: number; closed: number; total: number }; repository_archived: boolean; target_repository_archived: boolean;
  revision: string; complete: true;
}
export interface RelationEdit { kind: 'issue' | 'pull'; number: number; targetId: number; type: RelationType; operation: 'add' | 'remove' }
export interface RelationPreview { items: Array<{ edit: RelationEdit; context: RelationContext; willChange: boolean }>; revision: string; complete: true; nonAtomic: true }
export interface RelationOperationStep extends RelationEdit { issueId: number; targetRepositoryId: number; status: 'not_dispatched' | 'verified' | 'unknown' | 'unchanged' }
export interface RelationOperation { operationId: string; state: 'completed' | 'stopped' | 'unknown'; steps: RelationOperationStep[]; createdAt: string }
