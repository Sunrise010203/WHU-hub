import type { ProjectPlanningAnalysis } from './project-planning';
import type { ProjectRecursivePlanning } from './project-recursive-planning';

export interface ProjectWorkCalendar {
  id: string;
  workingWeekdays: number[];
  exceptions: Array<{ date: string; working: boolean }>;
}
export interface ProjectSchedulingResource { id: string; calendarId: string; capacity: number }
export interface ProjectSchedulingTaskInput {
  key: string;
  calendarId: string;
  workDays: number;
  demands: Array<{ resourceId: string; units: number }>;
  notBefore?: string;
  startOn?: string;
  finishBy?: string;
}
export interface ProjectResourceSchedulingInput {
  horizonStart: string;
  horizonEnd: string;
  calendars: ProjectWorkCalendar[];
  resources: ProjectSchedulingResource[];
  tasks: ProjectSchedulingTaskInput[];
}
type GraphReason = Extract<ProjectPlanningAnalysis, { status: 'unavailable' }>['reasons'][number];
export type ProjectResourceSchedule =
  | { status: 'empty' }
  | { status: 'unavailable'; reasons: Array<GraphReason | { code: 'priority_search_exhausted'; nodeKeys: string[] }>; cycles: string[][] }
  | {
    status: 'ready'; algorithm: 'serial-key-order'; optimal: false;
    horizonStart: string; horizonEnd: string; finishDate: string;
    tasks: Array<{ key: string; startDate: string; finishDate: string; workDates: string[] }>;
  };

export interface ProjectResourceSchedulingPreview {
  planning: ProjectRecursivePlanning;
  schedule: ProjectResourceSchedule;
  complete: true;
  nonAtomic: true;
}
