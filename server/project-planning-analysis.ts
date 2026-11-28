import type { ProjectPlanningAnalysis, ProjectPlanningEdge, ProjectPlanningNode } from '../shared/project-planning';
import { PortalError } from './domain';

const day = 86400000, maxDate = Date.parse('9999-12-31') / day;
const invalid = () => new PortalError(502, 'INVALID_PROJECT_PLANNING_GRAPH', '规划依赖图或日期无效，不能计算关键路径。');
function date(value: string) {
  const n = Date.parse(value) / day;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isInteger(n) || new Date(n * day).toISOString().slice(0, 10) !== value || value < '0001-01-01') throw invalid();
  return n;
}
const iso = (n: number) => new Date(n * day).toISOString().slice(0, 10);

export function projectPlanningAnalysis(nodes: ProjectPlanningNode[], edges: ProjectPlanningEdge[]): ProjectPlanningAnalysis {
  const keys = nodes.map(n => n.key).sort(), byKey = new Map(nodes.map(n => [n.key, n]));
  if (byKey.size !== nodes.length) throw invalid();
  const outgoing = new Map(keys.map(k => [k, [] as string[]])), incoming = new Map(keys.map(k => [k, [] as string[]])), seen = new Set<string>();
  const orderedEdges = [...edges].sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : 0);
  for (const e of orderedEdges) {
    const key = JSON.stringify([e.from, e.to]);
    if (!byKey.has(e.from) || !byKey.has(e.to) || seen.has(key)) throw invalid();
    seen.add(key); outgoing.get(e.from)!.push(e.to); incoming.get(e.to)!.push(e.from);
  }
  if (!keys.length) return { status: 'empty' };
  const reasons: Extract<ProjectPlanningAnalysis, { status: 'unavailable' }>['reasons'] = [], schedules = new Map<string, { start: number; end: number }>();
  const boundary: string[] = [], missing: string[] = [], conflicting: string[] = [];
  for (const key of keys) {
    const node = byKey.get(key)!;
    if (!node.occurrences.length) { boundary.push(key); continue; }
    const plans = node.occurrences.map(o => {
      if (!o.schedule) return null;
      const start = date(o.schedule.startDate), end = date(o.schedule.endDate); if (start >= end) throw invalid(); return { start, end };
    });
    if (plans.some(p => !p)) { missing.push(key); continue; }
    const first = plans[0]!;
    if (plans.some(p => p!.start !== first.start || p!.end !== first.end)) { conflicting.push(key); continue; }
    schedules.set(key, first);
  }
  if (boundary.length) reasons.push({ code: 'boundary', nodeKeys: boundary });
  if (missing.length) reasons.push({ code: 'missing_schedule', nodeKeys: missing });
  if (conflicting.length) reasons.push({ code: 'conflicting_schedule', nodeKeys: conflicting });
  // Tarjan SCCs distinguish a cycle from ordinary successors merely blocked by it.
  let index = 0; const indices = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], active = new Set<string>(), cycles: string[][] = [];
  const visit = (key: string) => {
    indices.set(key, index); low.set(key, index++); stack.push(key); active.add(key);
    for (const next of outgoing.get(key)!) {
      if (!indices.has(next)) { visit(next); low.set(key, Math.min(low.get(key)!, low.get(next)!)); }
      else if (active.has(next)) low.set(key, Math.min(low.get(key)!, indices.get(next)!));
    }
    if (low.get(key) === indices.get(key)) {
      const component: string[] = []; let next: string;
      do { next = stack.pop()!; active.delete(next); component.push(next); } while (next !== key);
      if (component.length > 1 || outgoing.get(key)!.includes(key)) cycles.push(component.sort());
    }
  };
  for (const key of keys) if (!indices.has(key)) visit(key);
  cycles.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  if (cycles.length) reasons.push({ code: 'cycle', nodeKeys: cycles.flat().sort() });
  if (reasons.length) return { status: 'unavailable', reasons, cycles };
  const degree = new Map(keys.map(k => [k, incoming.get(k)!.length])), queue = keys.filter(k => !degree.get(k)), order: string[] = [];
  while (queue.length) {
    const key = queue.shift()!; order.push(key);
    for (const next of outgoing.get(key)!) { const n = degree.get(next)! - 1; degree.set(next, n); if (!n) { queue.push(next); queue.sort(); } }
  }
  const early = new Map<string, { start: number; end: number }>(), overflow: string[] = [];
  for (const key of order) {
    const plan = schedules.get(key)!, start = Math.max(plan.start, ...incoming.get(key)!.map(p => early.get(p)!.end)), end = start + plan.end - plan.start;
    early.set(key, { start, end }); if (end > maxDate) overflow.push(key);
  }
  if (overflow.length) return { status: 'unavailable', reasons: [{ code: 'date_overflow', nodeKeys: overflow.sort() }], cycles: [] };
  const origin = Math.min(...keys.map(k => schedules.get(k)!.start)), finish = Math.max(...keys.map(k => early.get(k)!.end)), late = new Map<string, { start: number; end: number }>();
  for (const key of [...order].reverse()) {
    const successors = outgoing.get(key)!, end = successors.length ? Math.min(...successors.map(k => late.get(k)!.start)) : finish, plan = schedules.get(key)!;
    late.set(key, { start: end - plan.end + plan.start, end });
  }
  const tasks = keys.map(key => {
    const plan = schedules.get(key)!, a = early.get(key)!, b = late.get(key)!, totalFloatDays = b.start - a.start;
    return { key, durationDays: plan.end - plan.start, earliestStart: iso(a.start), earliestFinish: iso(a.end), latestStart: iso(b.start), latestFinish: iso(b.end), totalFloatDays, delayDays: a.start - plan.start, critical: totalFloatDays === 0 };
  });
  const criticalNodeKeys = tasks.filter(t => t.critical).map(t => t.key), critical = new Set(criticalNodeKeys);
  return { status: 'ready', originDate: iso(origin), finishDate: iso(finish), durationDays: finish - origin, tasks, criticalNodeKeys, criticalEdges: orderedEdges.filter(e => critical.has(e.from) && critical.has(e.to) && early.get(e.from)!.end === early.get(e.to)!.start), plannedViolations: orderedEdges.filter(e => schedules.get(e.from)!.end > schedules.get(e.to)!.start) };
}
