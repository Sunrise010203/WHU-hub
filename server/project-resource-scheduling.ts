import type { ProjectPlanningEdge, ProjectPlanningNode } from '../shared/project-planning';
import type { ProjectResourceSchedule, ProjectResourceSchedulingInput } from '../shared/project-resource-scheduling';
import { PortalError } from './domain';
import { projectPlanningAnalysis } from './project-planning-analysis';

const day = 86400000;
const invalid = () => new PortalError(422, 'INVALID_PROJECT_SCHEDULING_INPUT', '排程日历、工作量、资源或约束无效。');
const limit = () => new PortalError(413, 'PROJECT_SCHEDULING_LIMIT', '完整排程超出有界计算范围。');
function date(value: string): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01') throw invalid();
  const n = Date.parse(value) / day;
  if (!Number.isInteger(n) || new Date(n * day).toISOString().slice(0, 10) !== value) throw invalid();
  return n;
}
const iso = (n: number) => new Date(n * day).toISOString().slice(0, 10);
const id = (value: string) => { if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(value)) throw invalid(); return value; };
const integer = (n: number, max: number) => { if (!Number.isSafeInteger(n) || n < 1 || n > max) throw invalid(); return n; };
function object(value: unknown, required: string[], optional: string[] = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || required.some(k => !Object.hasOwn(value, k)) || Object.keys(value).some(k => !required.includes(k) && !optional.includes(k))) throw invalid();
}
function array(value: unknown, max: number): asserts value is unknown[] {
  if (!Array.isArray(value)) throw invalid(); if (value.length > max) throw limit();
}

function schedulingContext(input: ProjectResourceSchedulingInput) {
  object(input, ['horizonStart', 'horizonEnd', 'calendars', 'resources', 'tasks']);
  const start = date(input.horizonStart), end = date(input.horizonEnd), days = end - start;
  if (days < 1) throw invalid(); if (days > 3660) throw limit();
  array(input.calendars, 50); array(input.resources, 100); array(input.tasks, 200);
  const calendars = new Map<string, boolean[]>();
  for (const calendar of input.calendars) {
    object(calendar, ['id', 'workingWeekdays', 'exceptions']); id(calendar.id);
    if (calendars.has(calendar.id)) throw invalid(); array(calendar.workingWeekdays, 7); array(calendar.exceptions, 3660);
    const weekdays = new Set(calendar.workingWeekdays), exceptions = new Map<number, boolean>();
    if (weekdays.size !== calendar.workingWeekdays.length || [...weekdays].some(n => !Number.isInteger(n) || n < 0 || n > 6)) throw invalid();
    for (const exception of calendar.exceptions) {
      object(exception, ['date', 'working']); const n = date(exception.date);
      if (typeof exception.working !== 'boolean' || exceptions.has(n)) throw invalid(); exceptions.set(n, exception.working);
    }
    calendars.set(calendar.id, Array.from({ length: days }, (_, n) => exceptions.get(start + n) ?? weekdays.has(new Date((start + n) * day).getUTCDay())));
  }
  const resources = new Map<string, { capacity: number; calendar: boolean[]; used: number[] }>();
  for (const resource of input.resources) {
    object(resource, ['id', 'calendarId', 'capacity']); id(resource.id); id(resource.calendarId);
    const calendar = calendars.get(resource.calendarId);
    if (resources.has(resource.id) || !calendar) throw invalid();
    resources.set(resource.id, { capacity: integer(resource.capacity, 1000000), calendar, used: Array(days).fill(0) });
  }
  const tasks = new Map<string, { input: ProjectResourceSchedulingInput['tasks'][number]; release?: number; fixed?: number; deadline?: number }>();
  let workDays = 0;
  for (const task of input.tasks) {
    object(task, ['key', 'calendarId', 'workDays', 'demands'], ['notBefore', 'startOn', 'finishBy']); id(task.key); id(task.calendarId);
    if (tasks.has(task.key) || !calendars.has(task.calendarId)) throw invalid();
    workDays += integer(task.workDays, 3660); array(task.demands, 20); const seen = new Set<string>();
    for (const demand of task.demands) {
      object(demand, ['resourceId', 'units']); id(demand.resourceId);
      const resource = resources.get(demand.resourceId);
      if (!resource || seen.has(demand.resourceId)) throw invalid(); integer(demand.units, resource.capacity); seen.add(demand.resourceId);
    }
    tasks.set(task.key, {
      input: task,
      release: Object.hasOwn(task, 'notBefore') ? date(task.notBefore!) : undefined,
      fixed: Object.hasOwn(task, 'startOn') ? date(task.startOn!) : undefined,
      deadline: Object.hasOwn(task, 'finishBy') ? date(task.finishBy!) : undefined,
    });
  }
  if (workDays > 10000) throw limit(); return { start, days, calendars, resources, tasks };
}

export function projectResourceSchedulingDefinition(raw: unknown): ProjectResourceSchedulingInput {
  schedulingContext(raw as ProjectResourceSchedulingInput);
  return structuredClone(raw as ProjectResourceSchedulingInput);
}

export function projectResourceScheduling(nodes: ProjectPlanningNode[], edges: ProjectPlanningEdge[], input: ProjectResourceSchedulingInput): ProjectResourceSchedule {
  array(nodes, 200); array(edges, 1000);
  const { start, days, calendars, resources, tasks } = schedulingContext(input), nodeKeys = new Set(nodes.map(n => n.key));
  if (tasks.size !== nodeKeys.size || [...tasks.keys()].some(k => !nodeKeys.has(k))) throw invalid();
  // Reuse the complete graph's structural/schedule validation and real SCCs,
  // not its elapsed-day estimates: explicit working effort has different dates.
  const graph = projectPlanningAnalysis(nodes, edges);
  if (graph.status === 'empty') return graph;
  if (graph.status === 'unavailable') {
    const reasons = graph.reasons.filter(r => r.code !== 'date_overflow');
    if (reasons.length) return { status: 'unavailable', reasons, cycles: graph.cycles };
  }
  const byKey = new Map(nodes.map(n => [n.key, n])), keys = [...byKey.keys()].sort();
  const incoming = new Map(keys.map(k => [k, [] as string[]])), outgoing = new Map(keys.map(k => [k, [] as string[]]));
  for (const e of edges) { incoming.get(e.to)!.push(e.from); outgoing.get(e.from)!.push(e.to); }
  const degree = new Map(keys.map(k => [k, incoming.get(k)!.length])), queue = keys.filter(k => !degree.get(k));
  const scheduled = new Map<string, { key: string; startDate: string; finishDate: string; workDates: string[] }>(), finishes = new Map<string, number>();
  while (queue.length) {
    const key = queue.shift()!, task = tasks.get(key)!, calendar = calendars.get(task.input.calendarId)!;
    const demands = task.input.demands.map(d => ({ ...d, resource: resources.get(d.resourceId)! }));
    const release = Math.max(start, date(byKey.get(key)!.occurrences[0].schedule!.startDate), task.release ?? start, ...incoming.get(key)!.map(k => finishes.get(k)!));
    const eligible: number[] = [], blockedPrefix = [0];
    for (let n = 0; n < days; n++) if (calendar[n] && demands.every(d => d.resource.calendar[n])) {
      eligible.push(n); const blocked = demands.some(d => d.resource.used[n] + d.units > d.resource.capacity);
      blockedPrefix.push(blockedPrefix.at(-1)! + Number(blocked));
    }
    let chosen: number | undefined;
    for (let n = 0; n + task.input.workDays <= eligible.length; n++) {
      const first = start + eligible[n], finish = start + eligible[n + task.input.workDays - 1] + 1;
      if (first < release || (task.fixed !== undefined && first !== task.fixed) || (task.deadline !== undefined && finish > task.deadline)) continue;
      // A capacity-blocked working day invalidates the whole contiguous work
      // sequence; it is never silently removed as if it were a calendar holiday.
      if (blockedPrefix[n + task.input.workDays] === blockedPrefix[n]) { chosen = n; break; }
    }
    if (chosen === undefined) return { status: 'unavailable', reasons: [{ code: 'priority_search_exhausted', nodeKeys: [key] }], cycles: [] };
    const dates = eligible.slice(chosen, chosen + task.input.workDays);
    for (const n of dates) for (const d of demands) d.resource.used[n] += d.units;
    const finish = start + dates.at(-1)! + 1; finishes.set(key, finish);
    scheduled.set(key, { key, startDate: iso(start + dates[0]), finishDate: iso(finish), workDates: dates.map(n => iso(start + n)) });
    for (const next of outgoing.get(key)!) { const n = degree.get(next)! - 1; degree.set(next, n); if (!n) { queue.push(next); queue.sort(); } }
  }
  return { status: 'ready', algorithm: 'serial-key-order', optimal: false, horizonStart: input.horizonStart, horizonEnd: input.horizonEnd, finishDate: iso(Math.max(...finishes.values())), tasks: keys.map(k => scheduled.get(k)!) };
}
