import type { DependencyNode } from './issue-dependencies';

export type RelationNode = DependencyNode;
export type RelationType = 'parent' | 'duplicate' | 'related';
export interface RelationEdge { type: RelationType; source: RelationNode; target: RelationNode }
export interface RelationContext {
  capability: 'issue-relations-guarded-v1'; issue: RelationNode; target: RelationNode; relations: RelationEdge[];
  children: { open: number; closed: number; total: number }; repository_archived: boolean; target_repository_archived: boolean;
  revision: string; complete: true;
}
