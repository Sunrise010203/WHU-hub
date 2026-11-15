import type { ProjectRoadmap, ProjectRoadmapOptions } from '../shared/project-roadmap';
import type { ProjectView } from '../shared/project-view';
import { missing, PortalError } from './domain';
import { projectAssignedPeriod, projectFieldDate, projectFieldId } from './project-custom-fields';

const day = 86400000;
export const roadmapInvalid = () => new PortalError(400, 'INVALID_PROJECT_ROADMAP', '路线图需要明确有效的日期窗口、刻度和日期字段或迭代字段。');
export function projectRoadmapOptions(raw: Record<string, unknown>): { options: ProjectRoadmapOptions; native: Record<string, unknown> } {
  const { windowStart: start, windowEnd: end, scale = 'week', iterationFieldId, startFieldId, endFieldId, ...native } = raw;
  const windowStart = projectFieldDate(start), windowEnd = projectFieldDate(end), days = (Date.parse(windowEnd) - Date.parse(windowStart)) / day;
  if (days < 1 || days > 366 || !['day', 'week', 'month'].includes(scale as string) || native.includeUnassigned !== undefined && native.includeUnassigned !== 'true') throw roadmapInvalid();
  let source: ProjectRoadmapOptions['source'];
  if (iterationFieldId !== undefined) {
    if (startFieldId !== undefined || endFieldId !== undefined) throw roadmapInvalid(); source = { iterationFieldId: projectFieldId(iterationFieldId) };
  } else {
    const a = projectFieldId(startFieldId), b = projectFieldId(endFieldId); if (a === b) throw roadmapInvalid(); source = { startFieldId: a, endFieldId: b };
  }
  return { options: { windowStart, windowEnd, scale: scale as ProjectRoadmapOptions['scale'], source }, native: { ...native, includeUnassigned: 'true' } };
}
export function projectRoadmap(view: ProjectView, options: ProjectRoadmapOptions): ProjectRoadmap {
  const { source, windowStart, windowEnd, scale } = options, fields = view.customFields!.fields;
  const field = (id: string, type: string) => { const f = fields.find(f => f.id === id); if (!f || f.archived) throw missing(); if (f.type !== type && !(type === 'iteration' && f.type === 'recurring_iteration')) throw roadmapInvalid(); return f; };
  const iteration = 'iterationFieldId' in source ? field(source.iterationFieldId, 'iteration') : undefined;
  if ('startFieldId' in source) { field(source.startFieldId, 'date'); field(source.endFieldId, 'date'); }
  const timeline: ProjectRoadmap['timeline'] = { ...options, buckets: [], bars: [], unscheduled: [], outsideWindow: [] };
  const start = Date.parse(windowStart), end = Date.parse(windowEnd), iso = (n: number) => new Date(n).toISOString().slice(0, 10);
  for (let cursor = start; cursor < end;) {
    const d = new Date(cursor); let next = cursor + day;
    if (scale === 'week') next = cursor + ((8 - d.getUTCDay()) % 7 || 7) * day;
    if (scale === 'month') { d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); next = d.getTime(); }
    next = Math.min(next, end); timeline.buckets.push({ startDate: iso(cursor), endDate: iso(next), offsetDays: (cursor - start) / day, durationDays: (next - cursor) / day }); cursor = next;
  }
  for (const card of view.cards) {
    const values = card.customValues!, period = iteration ? projectAssignedPeriod(iteration, values[iteration.id]) : undefined;
    const a = 'startFieldId' in source ? values[source.startFieldId] as string | undefined : period?.startDate, b = 'endFieldId' in source ? values[source.endFieldId] as string | undefined : period?.endDate;
    if (a === undefined || b === undefined) {
      timeline.unscheduled.push({ cardId: card.id, reason: iteration ? 'missing_iteration' : a === undefined && b === undefined ? 'missing_dates' : a === undefined ? 'missing_start' : 'missing_end' }); continue;
    }
    if (a >= b) throw new PortalError(409, 'PROJECT_ROADMAP_DATES_INVALID', '当前任务存在开始日不早于结束日的规划，请修正日期后重新读取。');
    if (a >= windowEnd || b <= windowStart) { timeline.outsideWindow.push(card.id); continue; }
    const visibleStart = a < windowStart ? windowStart : a, visibleEnd = b > windowEnd ? windowEnd : b;
    timeline.bars.push({ cardId: card.id, startDate: a, endDate: b, visibleStart, visibleEnd, offsetDays: (Date.parse(visibleStart) - start) / day, durationDays: (Date.parse(visibleEnd) - Date.parse(visibleStart)) / day, clippedStart: a < windowStart, clippedEnd: b > windowEnd, ...(period ? { iteration: period } : {}) });
  }
  const result = { view, timeline };
  if (Buffer.byteLength(JSON.stringify(result)) > 256 * 1024) throw new PortalError(413, 'PROJECT_ROADMAP_LIMIT', '完整路线图超过容量限制，不会截断或忽略未命中任务。');
  return result;
}
