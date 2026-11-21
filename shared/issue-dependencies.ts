export interface DependencyNode {
  id: number; repository_id: number; owner: string; repository: string; number: number; kind: 'issue' | 'pull'; title: string; state: 'open' | 'closed';
}
export interface DependencyContext {
  capability: 'issue-dependencies-guarded-v1'; issue: DependencyNode; dependency: DependencyNode;
  dependencies: DependencyNode[]; blocks: DependencyNode[]; repository_archived: boolean; dependencies_enabled: boolean;
  cross_repository_enabled: boolean; revision: string; complete: true;
}
export interface DependencyEdit { kind: 'issue' | 'pull'; number: number; dependencyId: number; operation: 'add' | 'remove' }
export interface DependencyPreview { items: Array<{ edit: DependencyEdit; context: DependencyContext; willChange: boolean }>; revision: string; complete: true; nonAtomic: true }
export interface DependencyOperationStep extends DependencyEdit {
  issueId: number; dependencyRepositoryId: number; status: 'not_dispatched' | 'verified' | 'unknown' | 'unchanged';
}
export interface DependencyOperation {
  operationId: string; state: 'completed' | 'stopped' | 'unknown'; steps: DependencyOperationStep[]; createdAt: string;
}
