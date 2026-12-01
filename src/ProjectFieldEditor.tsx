import { useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import type { ProjectCustomField, ProjectFieldSchema, ProjectFieldCardResult, ProjectFieldValue } from '../shared/project-custom-fields';
import { CompactSelect } from './CompactSelect';
import { checkIterations, checkRecurrence, fieldAssignment, fieldTypes, fieldTypeLabel, fieldText, valueLabel, type FieldPayload, type PeriodDraft } from './project-workspace-data';
import { defaultRecurrence, emptyPeriod, IterationDefinitions, RecurringDefinition, RecurringPeriodPicker, type CalendarReader } from './ProjectIterationEditor';
import { defineFormula, FormulaDefinition, formulaSources, toDraftFormula } from './ProjectFormulaEditor';

export function ProjectFieldEditor({ schema, field, blocked, save, close }: {schema:ProjectFieldSchema;field?:ProjectCustomField;blocked:boolean;save(payload:FieldPayload):void;close():void}) {
  const [name,setName]=useState(field?.name||''),[type,setType]=useState<ProjectCustomField['type']>(field?.type||'text');
  const [options,setOptions]=useState<Array<{id:string|null;name:string;archived:boolean}>>(()=>field?.options?.map(o=>({...o}))||[{id:null,name:'',archived:false}]);
  const [periods, setPeriods] = useState<PeriodDraft[]>(() => field?.iterations?.map(period => ({ ...period })) ?? [{ ...emptyPeriod }]);
  const [recurrence, setRecurrence] = useState(() => ({ ...(field?.recurrence ?? defaultRecurrence) }));
  const [formula, setFormula] = useState(() => toDraftFormula(field?.formula));
  const [confirmed,setConfirmed]=useState(false),[error,setError]=useState('');
  const change=()=>{setConfirmed(false);setError('');};
  const selectable=type==='single_select'||type==='multi_select';
  const sources = type === 'formula' ? formulaSources(schema.fields, field?.id) : [];
  function submit() {
    try {
      const title = fieldText(name);
      if (schema.fields.some(f => f.id !== field?.id && f.name.toLowerCase() === title.toLowerCase())) throw Error('字段名称已存在（包括归档字段）。');
      const payload: FieldPayload = { revision: schema.revision, name: title, ...(!field ? { type } : {}) };
      if (selectable) {
        const names = options.map(option => fieldText(option.name));
        if (new Set(names.map(option => option.toLowerCase())).size !== names.length) throw Error('选项名称不能重复。');
        payload.options = field ? options.map((option, i) => ({ ...option, name: names[i] })) : names;
      }
      if (type === 'iteration') {
        const dates = checkIterations(periods);
        payload.iterations = field ? dates : dates.map(({ name, startDate, endDate }) => ({ name, startDate, endDate }));
      }
      if (type === 'recurring_iteration' && !field) payload.recurrence = checkRecurrence(recurrence);
      if (type === 'formula') payload.formula = defineFormula(formula, sources);
      setConfirmed(false);
      save(payload);
    } catch (error) {
      setError(error instanceof Error ? error.message : '请核对输入。');
    }
  }
  return <form className="project-editor" aria-label={field?'编辑字段':'新增字段'} onSubmit={e=>{e.preventDefault();if(confirmed&&!blocked)submit();}}><div className="project-editor-heading"><h3>{field?'编辑字段':'新增字段'}</h3><button type="button" className="text-link" onClick={close}>关闭编辑</button></div><p className="project-hint">定义版本 {schema.revision}。{field?'字段类型和已有选项身份保持不变。':'名称在此看板内唯一，归档字段也占用名称。'}</p>
    <fieldset disabled={blocked}><label>字段名称<input aria-label="字段名称" value={name} onChange={e=>{setName(e.target.value);change();}} required /></label>
      <label>字段类型<CompactSelect label="字段类型" disabled={!!field} value={type} onChange={v=>{setType(v as typeof type);change();}}
        options={Object.entries(fieldTypes).map(([value,label])=>({value,label}))}/></label>
      {selectable&&<section className="field-option-editor" aria-label="字段选项"><h4>选项</h4>{options.map((o,index)=><div className="field-option-row" key={o.id||'new-'+index}><label className="visually-hidden" htmlFor={'field-option-'+index}>选项名称 {index+1}</label><input id={'field-option-'+index} aria-label={`选项名称 ${index+1}`} value={o.name} onChange={e=>{setOptions(options.map((v,i)=>i===index?{...v,name:e.target.value}:v));change();}}/><label className="project-check"><input type="checkbox" aria-label={`归档选项 ${index+1}`} checked={o.archived} disabled={!o.id} onChange={e=>{setOptions(options.map((v,i)=>i===index?{...v,archived:e.target.checked}:v));change();}}/>归档</label><button type="button" className="icon-button" aria-label={`上移选项 ${index+1}`} disabled={index===0} onClick={()=>{const next=[...options];[next[index-1],next[index]]=[next[index],next[index-1]];setOptions(next);change();}}><ArrowUp size={14}/></button><button type="button" className="icon-button" aria-label={`下移选项 ${index+1}`} disabled={index===options.length-1} onClick={()=>{const next=[...options];[next[index+1],next[index]]=[next[index],next[index+1]];setOptions(next);change();}}><ArrowDown size={14}/></button>{!o.id&&options.length>1&&<button type="button" className="text-link" onClick={()=>{setOptions(options.filter((_,i)=>i!==index));change();}}>移除新选项</button>}</div>)}<button type="button" className="button secondary small" disabled={options.length>=20} onClick={()=>{setOptions([...options,{id:null,name:'',archived:false}]);change();}}><Plus size={14}/>添加选项</button><p className="project-hint">已有选项可改名、调整顺序或归档，不能直接删除；归档会保留历史值。</p></section>}
      {type === 'iteration' && <IterationDefinitions items={periods} change={value => { setPeriods(value); change(); }} />}
      {type === 'recurring_iteration' && <RecurringDefinition value={recurrence} change={value => { setRecurrence(value); change(); }} existing={!!field} />}
      {type === 'formula' && <FormulaDefinition value={formula} change={value => { setFormula(value); change(); }} sources={sources} />}
      <label className="project-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>我已核对字段定义，确认保存</label>
      <button className="button primary" disabled={!confirmed}>保存字段定义</button>
    </fieldset>{error&&<p role="alert" className="inline-error">{error}</p>}</form>;
}

export function FieldValueControl({field,value,onChange,assignment=false,calendar}:{field:ProjectCustomField;value:ProjectFieldValue|undefined;onChange(value:ProjectFieldValue|null):void;assignment?:boolean;calendar?:CalendarReader}){
  if (field.type === 'iteration') return <CompactSelect label={`${field.name}的值`} value={typeof value === 'string' ? value : ''} onChange={next => onChange(next || null)}
    options={[{ value: '', label: '未设置' }, ...field.iterations!.map(period => ({
      value: period.id, label: `${period.name} · ${period.startDate} 至 ${period.endDate}${period.archived ? '（已归档）' : ''}`,
      disabled: assignment && period.archived,
    }))]} />;
  if (field.type === 'recurring_iteration') return <RecurringPeriodPicker field={field} value={value} change={onChange} calendar={calendar} />;
  if (field.type === 'formula' && assignment) return <span>{valueLabel(field, value)}（自动计算）</span>;
  if(field.type==='multi_select')return <div className="project-multi">{field.options!.map(o=>{const selected=Array.isArray(value)&&value.includes(o.id);return <label className="project-check" key={o.id}><input type="checkbox" checked={selected} disabled={assignment&&o.archived&&!selected} onChange={e=>{const next=Array.isArray(value)?value:[];const changed=e.target.checked?[...next,o.id]:next.filter(id=>id!==o.id);onChange(changed.length?[...changed].sort():null);}}/>{o.name}{o.archived?'（已归档）':''}</label>;})}</div>;
  if(field.type==='single_select')return <CompactSelect label={`${field.name}的值`} value={typeof value==='string'?value:''} onChange={v=>onChange(v||null)} options={[{value:'',label:'未设置'},...field.options!.map(o=>({value:o.id,label:o.name+(o.archived?'（已归档）':''),disabled:assignment&&o.archived}))]}/>;
  return <input aria-label={`${field.name}的值`} type={field.type==='date'?'date':'text'} inputMode={field.type==='number'||field.type==='formula'?'decimal':undefined} value={value===undefined?'':String(value)} onChange={e=>onChange(e.target.value)} />;
}
export function ProjectCellEditor({ schema, cell, blocked, save, close, calendar, defaultsPanel }: {
  schema: ProjectFieldSchema; cell: ProjectFieldCardResult; blocked: boolean; calendar: CalendarReader; defaultsPanel?: ReactNode;
  save(values: Record<string, ProjectFieldValue | null>): void; close(): void;
}) {
  const [changes, setChanges] = useState<Record<string, ProjectFieldValue | null>>({});
  const [confirmed, setConfirmed] = useState(false), [error, setError] = useState('');
  function update(id: string, value: ProjectFieldValue | null) {
    setChanges(previous => ({ ...previous, [id]: value }));
    setConfirmed(false);
    setError('');
  }
  function submit() {
    if (!confirmed || blocked) return;
    try {
      const values = Object.fromEntries(Object.entries(changes).map(([id, value]) => {
        const field = schema.fields.find(item => item.id === id && !item.archived);
        if (!field) throw Error('此字段已不可编辑。');
        return [id, fieldAssignment(field, value)];
      }));
      if (!Object.keys(values).length) throw Error('还没有修改字段。');
      setConfirmed(false);
      save(values);
    } catch (error) {
      setError(error instanceof Error ? error.message : '请核对输入。');
    }
  }
  return <form className="project-editor" aria-label="编辑任务字段" onSubmit={event => { event.preventDefault(); submit(); }}>
    <div className="project-editor-heading"><h3>编辑任务 #{cell.card.number} 的字段</h3><button className="text-link" type="button" onClick={close}>关闭编辑</button></div>
    <p className="project-hint">字段版本 {schema.revision}。只保存本次编辑过的字段。</p>
    <fieldset disabled={blocked}>
      {schema.fields.filter(field => !field.archived).map(field => <div className="project-value-row" key={field.id}>
        <label>{field.name}<small>{fieldTypeLabel(field.type)}{field.required ? ' · 必填' : ''}</small>
          {cell.requiredMissing?.includes(field.id) && !Object.hasOwn(changes, field.id) && <span className="project-missing-value">待填写</span>}</label>
        <div>
          <FieldValueControl field={field} assignment calendar={calendar}
            value={Object.hasOwn(changes, field.id) ? changes[field.id] ?? undefined : cell.values[field.id]}
            onChange={value => update(field.id, value)} />
          {field.type !== 'formula' && !field.required && <button type="button" className="text-link" onClick={() => update(field.id, null)}>清空{field.name}</button>}
        </div>
      </div>)}
      <label className="project-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我已核对这些字段值，确认保存</label>
      <button className="button primary" disabled={!confirmed || !Object.keys(changes).length}>保存任务字段</button>
      {!Object.keys(changes).length && defaultsPanel}
    </fieldset>
    {error && <p role="alert" className="inline-error">{error}</p>}
  </form>;
}
