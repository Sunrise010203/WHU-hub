import type { ProjectCustomField, ProjectFieldSchema, ProjectFieldValue, ProjectFieldCardResult } from '../shared/project-custom-fields';
import type { ProjectView } from '../shared/project-view';
import type { SavedProjectView, SavedProjectViewPage, AppliedProjectView } from '../shared/project-saved-views';
import { checkedProjectBoard } from './project-board-read';

export const fieldTypes = { text: '文本', number: '数字', date: '日期', single_select: '单选', multi_select: '多选', iteration: '迭代（只读）' };
export const invalidProjectData = () => Error('字段或视图返回不完整，未显示无法核验的内容。');
export function fieldTypeLabel(type: ProjectCustomField['type']): string {
  if (type === 'formula' || type === 'recurring_iteration') throw invalidProjectData();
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
      const seen = new Set<string>(); field.iterations = f.iterations.map(value => { const i = record(value), startDate = fieldDate(i.startDate), endDate = fieldDate(i.endDate); if (!uuid(i.id) || seen.has(i.id) || typeof i.archived !== 'boolean' || endDate <= startDate) throw invalidProjectData(); seen.add(i.id); return { id: i.id, name: fieldText(i.name), startDate, endDate, archived: i.archived }; });
    }
    return field;
  });
  return { revision: r.revision as number, fields };
}
export function schemaChangeMatches(before:ProjectFieldSchema,after:ProjectFieldSchema,id:string|undefined,payload:{name:string;type?:ProjectCustomField['type'];options?:string[]|Array<{id:string|null;name:string;archived:boolean}>}):boolean{
  if(after.revision!==before.revision+1||after.fields.length!==before.fields.length+(id?0:1))return false;
  if(before.fields.some(old=>old.id!==id&&stable(old)!==stable(after.fields.find(f=>f.id===old.id))))return false;
  const field=after.fields.find(f=>id?f.id===id:!before.fields.some(old=>old.id===f.id));
  if(!field||field.name!==payload.name||field.type!==(id?before.fields.find(f=>f.id===id)?.type:payload.type)||field.archived)return false;
  if(payload.options){if(field.options?.length!==payload.options.length)return false;return payload.options.every((o,i)=>{const next=field.options![i];return typeof o==='string'?next.name===o&&!next.archived:next.name===o.name&&next.archived===o.archived&&(o.id===null?!before.fields.flatMap(f=>f.options||[]).some(old=>old.id===next.id):next.id===o.id);});}
  return true;
}
export function fieldValue(field: ProjectCustomField, raw: unknown, assignment = false): ProjectFieldValue {
  if (field.type === 'text') return fieldText(raw, 1024);
  if (field.type === 'number') { if (typeof raw !== 'number' || !Number.isFinite(raw) || Math.abs(raw) > Number.MAX_SAFE_INTEGER) throw Error('请填写有效的有限数字。'); return raw === 0 ? 0 : raw; }
  if (field.type === 'date') return fieldDate(raw);
  const values = field.type === 'multi_select' ? raw : [raw];
  if (!Array.isArray(values) || !values.length || values.length > 20 || new Set(values).size !== values.length) throw Error('请选择不重复的有效选项，清空请使用“清空”。');
  const options = field.type === 'iteration' ? field.iterations! : field.options!;
  for (const value of values) { const option = options.find(o => o.id === value); if (!uuid(value) || !option || assignment && option.archived) throw Error('归档选项不能重新赋值，请取消归档选项后再保存。'); }
  return field.type === 'multi_select' ? [...values].sort() as string[] : values[0] as string;
}
export function checkedValues(raw: unknown, fields: ProjectCustomField[]): Record<string, ProjectFieldValue> {
  return Object.fromEntries(Object.entries(record(raw)).map(([id, value]) => { const f = fields.find(f => f.id === id && !f.archived); if (!f) throw invalidProjectData(); return [id, fieldValue(f, value)]; }));
}
export function checkedCell(raw: unknown, schema: ProjectFieldSchema, number: number, expected?: { id: number; kind: string }): ProjectFieldCardResult {
  const r = record(raw), c = record(r.card); revision(r.revision);
  if (r.revision !== schema.revision || !positive(c.id) || c.number !== number || c.kind !== 'issue' && c.kind !== 'pull' || expected && (expected.id !== c.id || expected.kind !== c.kind)) throw invalidProjectData();
  return { revision: r.revision as number, card: { id: c.id, number, kind: c.kind }, values: checkedValues(r.values, schema.fields) };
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
    return { id: c.id, number: c.number, title: c.title, kind: c.kind, state: c.state, updatedAt: c.updatedAt, columnId: c.columnId, labels, assignees, milestone: m, ...(schema ? { customValues: checkedValues(c.customValues, schema.fields) } : {}) };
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
  if (f.iterations) { const i = f.iterations.find(i => i.id === value); return i ? i.name + (i.archived ? '（已归档）' : '') : '未知迭代'; } return String(value);
}
