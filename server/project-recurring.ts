import type { ProjectCustomField, ProjectRecurringPeriod } from '../shared/project-custom-fields';
import { metadataInput } from './issue-metadata';
import { projectFieldDate, projectFieldInvalid, projectRecurringPeriod } from './project-custom-fields';

export function projectRecurringQuery(raw: unknown, today = new Date().toISOString().slice(0, 10)) {
  const q = metadataInput(raw, ['on', 'windowStart', 'windowEnd']);
  if (q.windowStart === undefined && q.windowEnd === undefined) return { on: projectFieldDate(q.on === undefined ? today : q.on) };
  if (q.on !== undefined) throw projectFieldInvalid();
  const windowStart = projectFieldDate(q.windowStart), windowEnd = projectFieldDate(q.windowEnd), days = (Date.parse(windowEnd) - Date.parse(windowStart)) / 86400000;
  if (days < 1 || days > 366) throw projectFieldInvalid(); return { windowStart, windowEnd };
}
export function projectRecurringCalendar(field: ProjectCustomField, q: ReturnType<typeof projectRecurringQuery>) {
  const r = field.recurrence!, day = 86400000, anchor = Date.parse(r.startDate), duration = r.durationDays * day, step = (r.durationDays + r.gapDays) * day;
  const max = Math.floor((Date.parse('9999-12-31') - anchor - duration) / step);
  if (q.on !== undefined) {
    const date = Date.parse(q.on), index = Math.floor((date - anchor) / step);
    return { on: q.on, period: index < 0 || index > max || date >= anchor + index * step + duration ? null : projectRecurringPeriod(field, index) };
  }
  const start = Date.parse(q.windowStart!), end = Date.parse(q.windowEnd!), periods: ProjectRecurringPeriod[] = [];
  for (let index = Math.max(0, Math.floor((start - anchor) / step)); index <= max && anchor + index * step < end; index++) if (anchor + index * step + duration > start) periods.push(projectRecurringPeriod(field, index));
  return { windowStart: q.windowStart!, windowEnd: q.windowEnd!, periods };
}
