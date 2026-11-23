export type ProjectBurndownMetric = { type: 'count' } | { type: 'native-estimate' } | { type: 'field'; fieldId: string };
export interface ProjectBurndownRequest { from: string; to: string; metric: ProjectBurndownMetric }
export interface ProjectBurndownPoint {
  date: string; throughObservedUnixMs: number; partialStart: boolean; partialEnd: boolean;
  members: number; open: number; closed: number; total: string; remaining: string; completed: string;
}
export interface ProjectBurndown {
  repositoryId: number; projectId: number; from: string; to: string; metric: ProjectBurndownMetric;
  timezone: 'UTC'; timeBasis: 'independent-source-observation-days'; completion: 'native-closed-including-closed-unmerged-pulls';
  coverage: { native: { epoch: string; observedUnixMs: number }; fields?: { epoch: string; observedUnixMs: number; fromRevision: number }; startsObservedUnixMs: number; prehistoryCertified: false };
  points: ProjectBurndownPoint[]; completeWithinCoverage: true; nonAtomic: true;
}
export interface ProjectBurndownPreview { chart: ProjectBurndown; currentObservation: { native: 'fresh-caught-up-feed-and-guarded-membership'; fieldRevision?: number; nonAtomic: true } }
