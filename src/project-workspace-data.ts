import type { ProjectCustomField, ProjectFieldSchema, ProjectFieldValue, ProjectFieldCardResult, ProjectIteration, ProjectRecurrence, ProjectRecurringPeriod, ProjectFormula } from '../shared/project-custom-fields';
import type { ProjectView } from '../shared/project-view';
import type { SavedProjectView, SavedProjectViewPage, AppliedProjectView } from '../shared/project-saved-views';
import { checkedProjectBoard } from './project-board-read';

export const fieldTypes = { text: '文本', number: '数字', date: '日期', single_select: '单选', multi_select: '多选', iteration: '手动迭代', recurring_iteration: '循环迭代', formula: '公式' };
export const invalidProjectData = () => Error('字段或视图返回不完整，未显示无法核验的内容。');
export function fieldTypeLabel(type: ProjectCustomField['type']): string {
  return fieldTypes[type];
}
export function record(v: unknown): Record<string, unknown> { if (!v || typeof v !== 'object' || Array.isArray(v)) throw invalidProjectData(); return v as Record<string, unknown>; }
export const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
export const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
export function revision(v: unknown, min = 0): number { if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v >= Number.MAX_SAFE_INTEGER) throw invalidProjectData(); return v; }
export function fieldText(v: unknown, max = 160): string {
  if (typeof v !== 'string' || /[\x00-\x1f\x7f-\x9f]/.test(v) || new TextDecoder().decode(new TextEncoder().encode(v)) !== v || !v.trim() || new TextEncoder().encode(v.trim()).length > max) throw Error(`请填写有效文本，最多 ${max} 字节。`);
  return v.trim();
}
export function fieldDate(v: unknown): string { if (typeof v !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) throw Error('请填写有效日期（年-月-日）。'); return v; }
export type PeriodDraft = Omit<ProjectIteration, 'id'> & { id: string | null };
export type FieldPayload = {
  revision: number; name: string; type?: ProjectCustomField['type'];
  options?: string[] | Array<{ id: string | null; name: string; archived: boolean }>;
  iterations?: Array<Omit<ProjectIteration, 'id' | 'archived'>> | PeriodDraft[];
  recurrence?: ProjectRecurrence;
  formula?: ProjectFormula;
};
const day = 86_400_000, lastDay = Date.parse('9999-12-31');
export function checkIterations(periods: PeriodDraft[]): PeriodDraft[] {
  if (!periods.length || periods.length > 20) throw Error('需要保留 1 至 20 个迭代（含归档）。');
  const ids = new Set<string>(), names = new Set<string>();
  const checked = periods.map(period => {
    const name = fieldText(period.name), key = name.toLowerCase();
    const startDate = fieldDate(period.startDate), endDate = fieldDate(period.endDate);
    const days = (Date.parse(endDate) - Date.parse(startDate)) / day;
    if (days < 1 || days > 366) throw Error(`迭代「${name}」的结束日期须比起始日期晚 1 至 366 天。`);
    if (names.has(key)) throw Error('迭代名称不能重复（含归档）。');
    if (period.id !== null && (!uuid(period.id) || ids.has(period.id))) throw invalidProjectData();
    if (period.id !== null) ids.add(period.id);
    names.add(key);
    return { ...period, name, startDate, endDate };
  });
  const active = checked.filter(period => !period.archived).sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (active.some((period, index) => index > 0 && period.startDate < active[index - 1].endDate))
    throw Error('进行中的迭代日期不能重叠。相邻迭代可以在前一期结束当天开始。');
  return checked;
}
export function checkRecurrence(raw: unknown): ProjectRecurrence {
  const value = record(raw), startDate = fieldDate(value.startDate);
  const { durationDays, gapDays } = value;
  if (typeof durationDays !== 'number' || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 366 ||
      typeof gapDays !== 'number' || !Number.isInteger(gapDays) || gapDays < 0 || gapDays > 366 ||
      Date.parse(startDate) + durationDays * day > lastDay) throw Error('持续天数填写 1 至 366，间隔填写 0 至 366，并核对起始日期。');
  return { startDate, durationDays, gapDays };
}
export function recurringPeriod(field: ProjectCustomField, raw: unknown): ProjectRecurringPeriod {
  const recurrence = field.recurrence;
  if (!recurrence) throw invalidProjectData();
  const anchor = Date.parse(recurrence.startDate), duration = recurrence.durationDays * day;
  const step = (recurrence.durationDays + recurrence.gapDays) * day;
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0 || raw > Math.floor((lastDay - anchor - duration) / step))
    throw Error('请选择该字段有效的循环迭代。');
  const index = raw === 0 ? 0 : raw, start = anchor + index * step;
  const iso = (date: number) => new Date(date).toISOString().slice(0, 10);
  return { id: field.id + ':' + index, index, name: field.name + ' #' + (index + 1), startDate: iso(start), endDate: iso(start + duration), archived: false };
}
export function checkedCalendar(raw: unknown, field: ProjectCustomField, expectedRevision: number, on: string) {
  const value = record(raw);
  if (value.revision !== expectedRevision) throw Error('迭代定义已变化，请重新打开编辑并读取最新版本。');
  if (value.fieldId !== field.id || value.on !== on || !field.recurrence) throw invalidProjectData();
  const { startDate, durationDays, gapDays } = field.recurrence;
  const index = Math.floor((Date.parse(on) - Date.parse(startDate)) / ((durationDays + gapDays) * day));
  const max = Math.floor((lastDay - Date.parse(startDate) - durationDays * day) / ((durationDays + gapDays) * day));
  const calculated = index < 0 || index > max ? null : recurringPeriod(field, index);
  const expected = calculated && on >= calculated.startDate && on < calculated.endDate ? calculated : null;
  if (stable(value.period) !== stable(expected)) throw invalidProjectData();
  return expected;
}
export function checkedFormula(value: unknown): ProjectFormula {
  if (new TextEncoder().encode(JSON.stringify(value) ?? '').length > 4096) throw invalidProjectData();
  let nodes = 0;
  function parse(raw: unknown, depth: number): ProjectFormula {
    if (++nodes > 50 || depth > 6) throw invalidProjectData();
    if (typeof raw === 'number' && Number.isFinite(raw) && Math.abs(raw) <= Number.MAX_SAFE_INTEGER) return raw;
    const expr = record(raw), keys = Object.keys(expr);
    if (keys.length === 1 && uuid(expr.fieldId)) return { fieldId: expr.fieldId };
    const op = expr.op;
    if (keys.length !== 3 || !keys.every(key => ['op', 'left', 'right'].includes(key)) ||
        op !== 'add' && op !== 'subtract' && op !== 'multiply' && op !== 'divide') throw invalidProjectData();
    return { op, left: parse(expr.left, depth + 1), right: parse(expr.right, depth + 1) };
  }
  return parse(value, 1);
}
export function checkedSchema(raw: unknown): ProjectFieldSchema {
  const r = record(raw); revision(r.revision);
  if (!Array.isArray(r.fields) || r.fields.length > 20) throw invalidProjectData();
  const ids = new Set<string>(), names = new Set<string>();
  const fields = r.fields.map(value => {
    const f = record(value); if (!uuid(f.id) || ids.has(f.id) || typeof f.type !== 'string' || !Object.hasOwn(fieldTypes, f.type) || typeof f.archived !== 'boolean') throw invalidProjectData();
    const name = fieldText(f.name); if (names.has(name.toLowerCase())) throw invalidProjectData(); ids.add(f.id); names.add(name.toLowerCase());
    const field: ProjectCustomField = { id: f.id, name, type: f.type as ProjectCustomField['type'], archived: f.archived };
    if (field.type === 'single_select' || field.type === 'multi_select') {
      if (!Array.isArray(f.options) || !f.options.length || f.options.length > 20) throw invalidProjectData();
      const seen = new Set<string>(), optionNames = new Set<string>();
      field.options = f.options.map(value => { const o = record(value), name = fieldText(o.name); if (!uuid(o.id) || seen.has(o.id) || optionNames.has(name.toLowerCase()) || typeof o.archived !== 'boolean') throw invalidProjectData(); seen.add(o.id); optionNames.add(name.toLowerCase()); return { id: o.id, name, archived: o.archived }; });
    }
    if (field.type === 'iteration') {
      if (!Array.isArray(f.iterations) || !f.iterations.length || f.iterations.length > 20) throw invalidProjectData();
      field.iterations = checkIterations(f.iterations.map(value => {
        const i = record(value);
        if (!uuid(i.id) || typeof i.archived !== 'boolean') throw invalidProjectData();
        return { id: i.id, name: fieldText(i.name), startDate: fieldDate(i.startDate), endDate: fieldDate(i.endDate), archived: i.archived };
      })) as ProjectIteration[];
    }
    if (field.type === 'recurring_iteration') field.recurrence = checkRecurrence(f.recurrence);
    if (field.type === 'formula') field.formula = checkedFormula(f.formula);
    if (f.required !== undefined) {
      if (f.required !== true || field.type === 'formula') throw invalidProjectData();
      field.required = true;
    }
    if (f.defaultValue !== undefined) {
      if (field.type === 'formula') throw invalidProjectData();
      field.defaultValue = fieldValue(field, f.defaultValue);
    }
    return field;
  });
  return { revision: r.revision as number, fields };
}
export function schemaChangeMatches(before:ProjectFieldSchema,after:ProjectFieldSchema,id:string|undefined,payload:FieldPayload):boolean{
  if(after.revision!==before.revision+1||after.fields.length!==before.fields.length+(id?0:1))return false;
  if(before.fields.some(old=>old.id!==id&&stable(old)!==stable(after.fields.find(f=>f.id===old.id))))return false;
  const field=after.fields.find(f=>id?f.id===id:!before.fields.some(old=>old.id===f.id)), prior=before.fields.find(f=>f.id===id);
  if(!field||field.name!==payload.name||field.type!==(prior?.type??payload.type)||field.archived)return false;
  if(stable(field.recurrence)!==stable(payload.recurrence??prior?.recurrence)||stable(field.formula)!==stable(payload.formula??prior?.formula)||
      field.required!==prior?.required||stable(field.defaultValue)!==stable(prior?.defaultValue))return false;
  if(payload.options){if(field.options?.length!==payload.options.length||!payload.options.every((o,i)=>{const next=field.options![i];return typeof o==='string'?next.name===o&&!next.archived:next.name===o.name&&next.archived===o.archived&&(o.id===null?!before.fields.flatMap(f=>f.options||[]).some(old=>old.id===next.id):next.id===o.id);}))return false;}
  else if(stable(field.options)!==stable(prior?.options))return false;
  if(payload.iterations){
    const previousIds = new Set(before.fields.flatMap(item => item.iterations?.map(period => period.id) ?? []));
    if(field.iterations?.length!==payload.iterations.length)return false;
    return payload.iterations.every((period,index)=>{
      const result=field.iterations![index], previous='id' in period ? period.id : null;
      return result.name===period.name&&result.startDate===period.startDate&&result.endDate===period.endDate&&
        result.archived===('archived' in period ? period.archived : false)&&(previous ? result.id===previous : !previousIds.has(result.id));
    });
  }
  if(stable(field.iterations)!==stable(prior?.iterations))return false;
  return true;
}
export function fieldValue(field: ProjectCustomField, raw: unknown, assignment = false): ProjectFieldValue {
  if (field.type === 'text') return fieldText(raw, 1024);
  if (field.type === 'number' || field.type === 'formula') {
    if (field.type === 'formula' && assignment) throw Error('公式结果由源字段计算。');
    if (typeof raw !== 'number' || !Number.isFinite(raw) || Math.abs(raw) > Number.MAX_SAFE_INTEGER) throw Error('请填写有效的有限数字。');
    return raw === 0 ? 0 : raw;
  }
  if (field.type === 'date') return fieldDate(raw);
  if (field.type === 'recurring_iteration') return recurringPeriod(field, raw).index;
  const values = field.type === 'multi_select' ? raw : [raw];
  if (!Array.isArray(values) || !values.length || values.length > 20 || new Set(values).size !== values.length) throw Error('请选择不重复的有效选项，清空请使用“清空”。');
  const options = field.type === 'iteration' ? field.iterations! : field.options!;
  for (const value of values) { const option = options.find(o => o.id === value); if (!uuid(value) || !option || assignment && option.archived) throw Error('归档选项不能重新赋值，请取消归档选项后再保存。'); }
  return field.type === 'multi_select' ? [...values].sort() as string[] : values[0] as string;
}
export function fieldAssignment(field: ProjectCustomField, value: ProjectFieldValue | null) {
  if (field.type === 'formula') throw Error('此字段由公式计算。');
  if (value === null) return null;
  if (field.type === 'number') {
    if (typeof value === 'string' && !value.trim()) throw Error('空数字请使用“清空”，不会自动转为 0。');
    return fieldValue(field, Number(value), true);
  }
  return fieldValue(field, value, true);
}
export function sameFieldValue(a: ProjectFieldValue | undefined, b: ProjectFieldValue | undefined) {
  return stable(a) === stable(b);
}
export function fieldRuleMatches(before: ProjectFieldSchema, after: ProjectFieldSchema, id: string,
  rule: { kind: 'required'; required: boolean } | { kind: 'default'; defaultValue: ProjectFieldValue | null }) {
  if (after.revision !== before.revision + 1 || after.fields.length !== before.fields.length) return false;
  return before.fields.every(field => {
    const next = after.fields.find(value => value.id === field.id);
    if (field.id !== id) return stable(field) === stable(next);
    const expected = { ...field };
    if (rule.kind === 'required') {
      if (rule.required) expected.required = true; else delete expected.required;
    } else if (rule.defaultValue === null) delete expected.defaultValue;
    else expected.defaultValue = rule.defaultValue;
    return stable(expected) === stable(next);
  }) && before.fields.some(field => field.id === id);
}
export function availableDefaults(schema: ProjectFieldSchema, values: Record<string, ProjectFieldValue>) {
  return schema.fields.filter(field => !field.archived && field.defaultValue !== undefined && values[field.id] === undefined);
}
export function checkedValues(raw: unknown, fields: ProjectCustomField[]): Record<string, ProjectFieldValue> {
  return Object.fromEntries(Object.entries(record(raw)).map(([id, value]) => { const f = fields.find(f => f.id === id && !f.archived); if (!f) throw invalidProjectData(); return [id, fieldValue(f, value)]; }));
}
function checkedRequired(raw: unknown, fields: ProjectCustomField[], values: Record<string, ProjectFieldValue>) {
  const required = fields.filter(field => !field.archived && field.required);
  if (!required.length && raw === undefined) return;
  const missing = required.filter(field => values[field.id] === undefined).map(field => field.id);
  if (!Array.isArray(raw) || raw.length !== missing.length || raw.some((id, i) => id !== missing[i])) throw invalidProjectData();
  return missing;
}
export function checkedCell(raw: unknown, schema: ProjectFieldSchema, number: number, expected?: { id: number; kind: string }): ProjectFieldCardResult {
  const r = record(raw), c = record(r.card); revision(r.revision);
  if (r.revision !== schema.revision || !positive(c.id) || c.number !== number || c.kind !== 'issue' && c.kind !== 'pull' || expected && (expected.id !== c.id || expected.kind !== c.kind)) throw invalidProjectData();
  const values = checkedValues(r.values, schema.fields), requiredMissing = checkedRequired(r.requiredMissing, schema.fields, values);
  return { revision: r.revision as number, card: { id: c.id, number, kind: c.kind }, values, ...(requiredMissing ? { requiredMissing } : {}) };
}
export function checkedView(raw: unknown, projectId: number): ProjectView {
  const r = record(raw), cov = record(r.coverage), filters = record(r.filters);
  if (!Array.isArray(r.cards) || r.cards.length > 100 || !Array.isArray(r.columns) || r.columns.length > 20 || !['placed-cards', 'project-members'].includes(cov.scope as string) || !Number.isSafeInteger(cov.totalCards) || Number(cov.totalCards) < r.cards.length || Number(cov.totalCards) > 100 || cov.matchedCards !== r.cards.length || !['all','issue','pull'].includes(filters.kind as string) || !['all','open','closed'].includes(filters.state as string) || typeof filters.q !== 'string' || filters.columnId !== null && !positive(filters.columnId) || typeof filters.sort !== 'string') throw invalidProjectData();
  const columns = r.columns.map(record), cards = r.cards.map(record);
  const base = checkedProjectBoard({ ...r, columns: columns.map(c => ({ ...c, cards: cards.filter(card => card.columnId === c.id) })) }, projectId);
  const unassigned = cards.filter(c => c.columnId === null);
  checkedProjectBoard({ ...r, columns: [{ id: 1, title: '', color: '', default: false, sorting: 0, cards }] }, projectId);
  if (cards.some(c => c.columnId !== null && !columns.some(col => col.id === c.columnId)) || unassigned.length && cov.scope !== 'project-members') throw invalidProjectData();
  const schema = r.customFields === undefined ? undefined : checkedSchema(r.customFields);
  if(schema?.fields.some(f=>f.archived))throw invalidProjectData();
  const result = cards.map(c => {
    if (!Array.isArray(c.labels) || !Array.isArray(c.assignees) || c.labels.length > 100 || c.assignees.length > 100) throw invalidProjectData();
    const labels = c.labels.map(v => { const l = record(v); if (!positive(l.id) || typeof l.name !== 'string' || typeof l.color !== 'string') throw invalidProjectData(); return { id: l.id, name: l.name, color: l.color }; });
    const assignees = c.assignees.map(v => { const a = record(v); if (!positive(a.id) || typeof a.login !== 'string') throw invalidProjectData(); return { id: a.id, login: a.login }; });
    const m = c.milestone === null ? null : record(c.milestone); if (m && (!positive(m.id) || typeof m.title !== 'string' || m.state !== 'open' && m.state !== 'closed')) throw invalidProjectData();
    const values = schema ? checkedValues(c.customValues, schema.fields) : undefined;
    const requiredMissing = schema && values ? checkedRequired(c.requiredMissing, schema.fields, values) : undefined;
    return { id: c.id, number: c.number, title: c.title, kind: c.kind, state: c.state, updatedAt: c.updatedAt, columnId: c.columnId, labels, assignees, milestone: m,
      ...(values ? { customValues: values } : {}), ...(requiredMissing ? { requiredMissing } : {}) };
  });
  return { project: base.project, columns: base.columns.map(({ cards: _, ...col }) => col), cards: result, filters, coverage: cov, complete: true, nonAtomic: true, ...(schema ? { customFields: schema } : {}) } as unknown as ProjectView;
}
const queryKeys = ['kind','state','q','columnId','sort','labelIds','labelMode','assigneeIds','assigneeMode','milestoneIds','where','customWhere','customSort','combinedWhere','includeUnassigned','placement'];
export function checkedQuery(raw: unknown): Record<string, string> {
  const r = record(raw); if (Object.keys(r).some(k => !queryKeys.includes(k) || typeof r[k] !== 'string') || new TextEncoder().encode(JSON.stringify(r)).length > 8192) throw invalidProjectData();
  return { ...r } as Record<string, string>;
}
function stable(value: unknown): string { if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'; if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => JSON.stringify(k) + ':' + stable(v)).join(',') + '}'; return JSON.stringify(value); }
export function sameQuery(a: Record<string,string>, b: Record<string,string>): boolean {
  const normalize = (q: Record<string,string>) => { const r: Record<string,unknown> = { kind:'all',state:'all',sort:'native',...q }; if (typeof r.q === 'string') { r.q = r.q.trim(); if (!r.q) delete r.q; } for (const k of ['where','customWhere','combinedWhere']) if (typeof r[k] === 'string') r[k] = JSON.parse(r[k] as string); return r; };
  return stable(normalize(a)) === stable(normalize(b));
}
export function checkedSaved(raw: unknown, repoId: number, projectId: number, id?: string,actor?:{id:number;login:string}): SavedProjectView {
  const r = record(raw), creator = record(r.creator); revision(r.revision, 1); checkedQuery(r.query); record(r.filters);
  if (r.schemaVersion !== 1 || !uuid(r.id) || id && r.id !== id || r.repoId !== repoId || r.projectId !== projectId || !positive(creator.id) || typeof creator.login !== 'string' || r.visibility !== 'personal' && r.visibility !== 'shared' || typeof r.archived !== 'boolean' || typeof r.createdAt !== 'string' || !Number.isFinite(Date.parse(r.createdAt)) || typeof r.updatedAt !== 'string' || !Number.isFinite(Date.parse(r.updatedAt))) throw invalidProjectData();
  if(actor&&r.visibility==='personal'&&(creator.id!==actor.id||creator.login!==actor.login))throw invalidProjectData();fieldText(r.name); return r as unknown as SavedProjectView;
}
export function checkedSavedPage(raw: unknown, repoId: number, projectId: number, page: number, archived: boolean, actor: { id: number; login: string }): SavedProjectViewPage {
  const r = record(raw); if (r.page !== page || typeof r.hasMore !== 'boolean' || !Array.isArray(r.items) || r.items.length > 20) throw invalidProjectData();
  const items = r.items.map(v => checkedSaved(v, repoId, projectId));
  if (new Set(items.map(v => v.id)).size !== items.length || items.some(v => v.archived !== archived || v.visibility === 'personal' && (v.creator.id !== actor.id || v.creator.login !== actor.login))) throw invalidProjectData();
  return { items, page, hasMore:r.hasMore };
}
export function queryFromFilters(f: ProjectView['filters']): Record<string,string> {
  const q:Record<string,string>={kind:f.kind,state:f.state,sort:f.sort}; if(f.q)q.q=f.q;if(f.columnId!==null)q.columnId=String(f.columnId);
  for(const [field,ids,mode] of [['labels','labelIds','labelMode'],['assignees','assigneeIds','assigneeMode']] as const){const v=f[field];if(v==='none')q[ids]='none';else if(v){if(!Array.isArray(v.ids)||v.ids.some(id=>!positive(id))||!['any','all'].includes(v.mode))throw invalidProjectData();q[ids]=v.ids.join(',');q[mode]=v.mode;}}
  if(f.milestones!==undefined)q.milestoneIds=f.milestones==='none'?'none':f.milestones.join(',');
  for(const key of ['where','customWhere','combinedWhere'] as const)if(f[key])q[key]=JSON.stringify(f[key]);
  if(f.customSort)q.customSort=f.customSort.fieldId+':'+f.customSort.direction;if(f.includeUnassigned)q.includeUnassigned='true';if(f.placement)q.placement=f.placement;return checkedQuery(q);
}
export function checkedApplied(raw: unknown, repoId: number, projectId: number, id: string,actor?:{id:number;login:string}): AppliedProjectView { const r = record(raw), savedView = checkedSaved(r.savedView,repoId,projectId,id,actor),view=checkedView(r.view,projectId); if (savedView.archived||!sameQuery(savedView.query,queryFromFilters(view.filters))) throw invalidProjectData(); return { savedView, view }; }
export function valueLabel(f: ProjectCustomField, value: ProjectFieldValue | undefined): string {
  if (value === undefined) return '—'; if (f.options) return (Array.isArray(value) ? value : [value]).map(id => { const o = f.options!.find(o => o.id === id); return o ? o.name + (o.archived ? '（已归档）' : '') : '未知选项'; }).join('、');
  if (f.type === 'recurring_iteration') return recurringPeriod(f, value).name;
  if (f.iterations) { const i = f.iterations.find(i => i.id === value); return i ? i.name + (i.archived ? '（已归档）' : '') : '未知迭代'; } return String(value);
}
