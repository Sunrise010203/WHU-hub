import type { ProjectRoadmap, ProjectRoadmapOptions } from '../shared/project-roadmap';
import { checkedQuery, checkedView, fieldDate, queryFromFilters, record, recurringPeriod, sameQuery } from './project-workspace-data';

const day = 86_400_000;
const invalid = () => Error('路线图返回的范围或任务不完整，无法展示时间轴。');
export function windowDays(start: string, end: string) {
  const duration = (Date.parse(fieldDate(end)) - Date.parse(fieldDate(start))) / day;
  if (duration < 1 || duration > 366) throw Error('路线图时间窗口为 1 至 366 天。');
  return duration;
}
export function roadmapParams(options: ProjectRoadmapOptions, filters: Record<string, string>) {
  return new URLSearchParams({ ...checkedQuery(filters), windowStart: options.windowStart, windowEnd: options.windowEnd,
    scale: options.scale, ...options.source });
}

export function checkedProjectRoadmap(raw: unknown, projectId: number, options: ProjectRoadmapOptions, filters: Record<string, string>): ProjectRoadmap {
  const result = record(raw), view = checkedView(result.view, projectId), timeline = record(result.timeline);
  if (!view.customFields || view.coverage.scope !== 'project-members' || !sameQuery(filters, queryFromFilters(view.filters)) ||
      timeline.windowStart !== options.windowStart || timeline.windowEnd !== options.windowEnd || timeline.scale !== options.scale)
    throw invalid();
  const source = options.source, observed = record(timeline.source);
  if (Object.keys(observed).length !== Object.keys(source).length ||
      Object.entries(source).some(([key, value]) => observed[key] !== value)) throw invalid();
  const { windowStart: from, windowEnd: through } = options;
  const duration = windowDays(from, through), date = (s: string) => Date.parse(s);
  const buckets = timeline.buckets, bars = timeline.bars, unscheduled = timeline.unscheduled, outside = timeline.outsideWindow;
  if (!Array.isArray(buckets) || !buckets.length || buckets.length > duration || !Array.isArray(bars) ||
      !Array.isArray(unscheduled) || !Array.isArray(outside) || bars.length + unscheduled.length + outside.length !== view.cards.length) throw invalid();
  let cursor = from;
  for (const item of buckets) {
    const bucket = record(item), end = fieldDate(bucket.endDate), start = fieldDate(bucket.startDate);
    const expected = new Date(start);
    if (options.scale === 'month') { expected.setUTCDate(1); expected.setUTCMonth(expected.getUTCMonth() + 1); }
    else expected.setUTCDate(expected.getUTCDate() + (options.scale === 'day' ? 1 : (8 - expected.getUTCDay()) % 7 || 7));
    const expectedEnd = Math.min(expected.getTime(), date(through));
    if (start !== cursor || date(end) !== expectedEnd || start >= end || bucket.offsetDays !== (date(start) - date(from)) / day ||
        bucket.durationDays !== (date(end) - date(start)) / day) throw invalid();
    cursor = end;
  }
  if (cursor !== through) throw invalid();
  const fields = view.customFields.fields;
  const rowField = (id: string) => fields.find(field => field.id === id);
  const iteration = 'iterationFieldId' in source ? rowField(source.iterationFieldId) : undefined;
  if ('iterationFieldId' in source && (!iteration || !['iteration', 'recurring_iteration'].includes(iteration.type)) ||
      'startFieldId' in source && (rowField(source.startFieldId)?.type !== 'date' || rowField(source.endFieldId)?.type !== 'date')) throw invalid();
  const seen = new Set<unknown>();
  for (const [kind, entries] of [['bar', bars], ['unscheduled', unscheduled], ['outside', outside]] as const) {
    for (const rawEntry of entries) {
      const item: Record<string, unknown> = kind === 'outside' ? { cardId: rawEntry } : record(rawEntry);
      const card = view.cards.find(card => card.id === item.cardId);
      if (!card || seen.has(card.id)) throw invalid();
      seen.add(card.id);
      const values = card.customValues!, assigned = iteration && values[iteration.id];
      const period = iteration && assigned !== undefined
        ? iteration.type === 'recurring_iteration' ? recurringPeriod(iteration, assigned) : iteration.iterations?.find(period => period.id === assigned)
        : undefined;
      const start = 'startFieldId' in source ? values[source.startFieldId] as string | undefined : period?.startDate;
      const end = 'endFieldId' in source ? values[source.endFieldId] as string | undefined : period?.endDate;
      if (start === undefined || end === undefined) {
        const reason = iteration ? 'missing_iteration' : start === undefined && end === undefined ? 'missing_dates' : start === undefined ? 'missing_start' : 'missing_end';
        if (kind !== 'unscheduled' || item.reason !== reason) throw invalid();
      } else if (start >= end) throw invalid();
      else if (start >= through || end <= from) { if (kind !== 'outside') throw invalid(); }
      else {
        const visibleStart = start < from ? from : start, visibleEnd = end > through ? through : end;
        if (kind !== 'bar' || item.startDate !== start || item.endDate !== end || item.visibleStart !== visibleStart ||
            item.visibleEnd !== visibleEnd || item.offsetDays !== (date(visibleStart) - date(from)) / day ||
            item.durationDays !== (date(visibleEnd) - date(visibleStart)) / day ||
            item.clippedStart !== (start < from) || item.clippedEnd !== (end > through)) throw invalid();
        if (period) {
          const received = record(item.iteration);
          if (Object.keys(received).length !== Object.keys(period).length ||
              Object.entries(period).some(([key, value]) => received[key] !== value)) throw invalid();
        } else if (item.iteration !== undefined) throw invalid();
      }
    }
  }
  return { view, timeline: { ...options, buckets, bars, unscheduled, outsideWindow: outside } };
}
