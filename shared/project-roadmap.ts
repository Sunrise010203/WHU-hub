import type { ProjectIteration, ProjectRecurringPeriod } from './project-custom-fields';
import type { ProjectView } from './project-view';

export type ProjectRoadmapSource = { iterationFieldId: string } | { startFieldId: string; endFieldId: string };
export interface ProjectRoadmapOptions {
  windowStart: string;
  windowEnd: string;
  scale: 'day' | 'week' | 'month';
  source: ProjectRoadmapSource;
}
export interface ProjectRoadmapBucket { startDate: string; endDate: string; offsetDays: number; durationDays: number }
export interface ProjectRoadmapBar extends ProjectRoadmapBucket {
  cardId: number;
  visibleStart: string;
  visibleEnd: string;
  clippedStart: boolean;
  clippedEnd: boolean;
  iteration?: ProjectIteration | ProjectRecurringPeriod;
}
export interface ProjectRoadmap {
  view: ProjectView;
  timeline: ProjectRoadmapOptions & {
    buckets: ProjectRoadmapBucket[];
    bars: ProjectRoadmapBar[];
    unscheduled: Array<{ cardId: number; reason: 'missing_start' | 'missing_end' | 'missing_dates' | 'missing_iteration' }>;
    outsideWindow: number[];
  };
}
