import type { ProjectPortfolio } from './project-portfolio';

export interface ProjectPlanningNode {
  key: string;
  repositoryId: number;
  issueId: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  kind: 'issue' | 'pull';
  occurrences: Array<{ projectId: number; matched: boolean; schedule: { startDate: string; endDate: string } | null }>;
}
export interface ProjectPlanningEdge { from: string; to: string }
export interface ProjectPlanningTask {
  key: string;
  durationDays: number;
  earliestStart: string;
  earliestFinish: string;
  latestStart: string;
  latestFinish: string;
  totalFloatDays: number;
  delayDays: number;
  critical: boolean;
}
export type ProjectPlanningAnalysis =
  | { status: 'empty' }
  | { status: 'unavailable'; reasons: Array<{ code: 'boundary' | 'missing_schedule' | 'conflicting_schedule' | 'cycle' | 'date_overflow'; nodeKeys: string[] }>; cycles: string[][] }
  | { status: 'ready'; originDate: string; finishDate: string; durationDays: number; tasks: ProjectPlanningTask[]; criticalNodeKeys: string[]; criticalEdges: ProjectPlanningEdge[]; plannedViolations: ProjectPlanningEdge[] };
export interface ProjectPlanning {
  portfolio: ProjectPortfolio;
  graph: { scope: 'selected-project-members-and-direct-relations'; nodes: ProjectPlanningNode[]; edges: ProjectPlanningEdge[]; boundaryNodes: number };
  analysis: ProjectPlanningAnalysis;
  complete: true;
  nonAtomic: true;
}
