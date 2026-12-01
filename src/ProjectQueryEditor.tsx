import { useState } from 'react';
import type { ProjectCustomField, ProjectFieldValue } from '../shared/project-custom-fields';
import type { ProjectColumnMetadata } from '../shared/projects';
import type { SavedProjectView } from '../shared/project-saved-views';
import { CompactSelect } from './CompactSelect';
import { FieldValueControl } from './ProjectFieldEditor';
import { checkedQuery, fieldDate, fieldText, fieldValue } from './project-workspace-data';
import type { CalendarReader } from './ProjectIterationEditor';

export const defaultProjectQuery = { kind:'all',state:'all',sort:'native' };
const dateConditions = [['active_on','包含指定日期'],['starts_before','起始早于'],['starts_on_or_after','起始不早于']];
export function ProjectQueryEditor({query,change,fields,columns=[],disabled=false,calendar}:{query:Record<string,string>;change(q:Record<string,string>):void;fields:ProjectCustomField[];columns?:ProjectColumnMetadata[];disabled?:boolean;calendar?:CalendarReader}){
  const active=fields.filter(f=>!f.archived),[fieldId,setFieldId]=useState(''),[op,setOp]=useState('eq'),[value,setValue]=useState<ProjectFieldValue>(),[error,setError]=useState('');
  const field=active.find(f=>f.id===fieldId),set=(key:string,value:string)=>{const next={...query};if(value)next[key]=value;else delete next[key];change(next);};
  const retained=Object.keys(query).filter(k=>!['kind','state','sort','q','columnId','customWhere','customSort','includeUnassigned','placement'].includes(k));
  const placement = query.includeUnassigned === 'true' ? query.placement || 'all' : 'columns';
  function changePlacement(next: string) {
    const updated = { ...query };
    delete updated.placement;
    delete updated.includeUnassigned;
    if (next !== 'columns') updated.includeUnassigned = 'true';
    if (next === 'unassigned' || next === 'placed') updated.placement = next;
    if (next === 'unassigned') delete updated.columnId;
    change(updated);
  }
  const operations=field?.type==='text'?[['eq','等于'],['contains','包含'],['empty','未填写']]:field?.type==='number'||field?.type==='date'||field?.type==='formula'?[['eq','等于'],['gte','大于或等于'],['lte','小于或等于'],['empty','未填写']]:field?.type==='multi_select'?[['eq','完全相同'],['has_any','包含任一'],['has_all','包含全部'],['empty','未填写']]:field?.type==='iteration'||field?.type==='recurring_iteration'?[['eq','属于指定迭代'],...dateConditions,['empty','未填写']]:[['eq','等于'],['empty','未填写']];
  const dateCondition = dateConditions.some(([key]) => key === op);
  function addCondition() {
    if (!field) return;
    try {
      let input: unknown = value;
      if (op !== 'empty' && (field.type === 'number' || field.type === 'formula')) {
        if (typeof input !== 'string' || !input.trim()) throw Error('数字条件不能为空。');
        input = Number(input);
      }
      set('customWhere', JSON.stringify({ fieldId: field.id, op,
        ...(op === 'empty' ? {} : { value: dateCondition ? fieldDate(input) : fieldValue(field, input) }) }));
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '条件无效。');
    }
  }
  return <fieldset className="project-query" disabled={disabled}><legend>筛选条件</legend><div className="project-query-grid"><label>任务类型<CompactSelect label="筛选任务类型" value={query.kind||'all'} onChange={v=>set('kind',v)} options={[{value:'all',label:'全部类型'},{value:'issue',label:'问题 Issue'},{value:'pull',label:'修改审核 PR'}]}/></label><label>任务状态<CompactSelect label="筛选任务状态" value={query.state||'all'} onChange={v=>set('state',v)} options={[{value:'all',label:'全部状态'},{value:'open',label:'进行中'},{value:'closed',label:'已关闭'}]}/></label><label>标题包含<input aria-label="筛选标题包含" value={query.q||''} onChange={e=>set('q',e.target.value)}/></label><label>任务列<CompactSelect label="筛选任务列" value={query.columnId||''} disabled={placement==='unassigned'} onChange={v=>set('columnId',v)} options={[{value:'',label:'全部列'},...(query.columnId&&!columns.some(c=>String(c.id)===query.columnId)?[{value:query.columnId,label:`列 #${query.columnId}（待核对）`}]:[]),...columns.map(c=>({value:String(c.id),label:c.title||`列 #${c.id}`}))]}/></label><label>基础排序<CompactSelect label="任务基础排序" value={query.sort||'native'} onChange={v=>set('sort',v)} options={[{value:'native',label:'原生顺序'},{value:'updated-desc',label:'最近更新'},{value:'updated-asc',label:'最早更新'},{value:'title-asc',label:'标题升序'},{value:'title-desc',label:'标题降序'}]}/></label><label>字段排序<CompactSelect label="任务字段排序" value={query.customSort||''} onChange={v=>set('customSort',v)} options={[{value:'',label:'使用基础排序'},...(query.customSort&&!active.some(f=>query.customSort.startsWith(f.id+':'))?[{value:query.customSort,label:'保留已有字段排序'}]:[]),...active.flatMap(f=>[{value:f.id+':asc',label:f.name+' · 升序'},{value:f.id+':desc',label:f.name+' · 降序'}])]}/></label></div>
    <div className="project-query-scope">
      <label>任务范围<CompactSelect label="筛选任务范围" value={placement} onChange={changePlacement}
        options={[{ value: 'columns', label: '仅列内任务' }, { value: 'all', label: '全部成员任务（含未分配）' },
          { value: 'unassigned', label: '仅未分配到列' },
          ...(placement === 'placed' ? [{ value: 'placed', label: '完整成员中已分配到列' }] : [])]} /></label>
    </div>
    {query.customWhere ? <div className="project-retained-query"><strong>已保留字段条件</strong><pre>{query.customWhere}</pre>
      <button className="text-link" type="button" onClick={()=>set('customWhere','')}>清除字段条件</button></div>
      : active.length > 0 && <details className="project-condition-builder">
        <summary>添加字段条件</summary><div className="project-query-grid">
          <label>条件字段<CompactSelect label="条件字段" value={fieldId}
            onChange={next => { setFieldId(next); setValue(undefined); setOp('eq'); setError(''); }}
            options={[{value:'',label:'选择字段'},...active.map(f=>({value:f.id,label:f.name}))]} /></label>
          {field && <>
            <label>匹配方式<CompactSelect label="字段匹配方式" value={op}
              onChange={next => { setOp(next); setValue(undefined); setError(''); }} options={operations.map(([value,label])=>({value,label}))} /></label>
            {dateCondition ? <label>条件日期<input type="date" value={typeof value === 'string' ? value : ''} onChange={event => setValue(event.target.value)} /></label>
              : op !== 'empty' && <div className="project-query-value"><span>条件值</span>
                <FieldValueControl key={field.id} field={field} value={value} calendar={calendar} onChange={next => setValue(next ?? undefined)} /></div>}
            <button className="button secondary small" type="button" onClick={addCondition}>添加此条件</button>
          </>}
        </div>{error&&<p role="alert" className="inline-error">{error}</p>}</details>}
    {retained.length>0&&<details className="project-retained-query"><summary>已保留其他条件（{retained.length} 项）</summary><p className="project-hint">这些已有条件会原样保留；不会因为当前编辑器未展开而丢失。</p><pre>{JSON.stringify(Object.fromEntries(retained.map(k=>[k,query[k]])),null,2)}</pre></details>}
    <button className="text-link" type="button" onClick={()=>change({...defaultProjectQuery})}>清空全部筛选</button>
  </fieldset>;
}
export function SavedViewEditor({saved,query,fields,columns,sharedAllowed,blocked,save,close,calendar}:{saved?:SavedProjectView;query:Record<string,string>;fields:ProjectCustomField[];columns:ProjectColumnMetadata[];sharedAllowed:boolean;blocked:boolean;calendar?:CalendarReader;save(payload:{name:string;visibility:'personal'|'shared';query:Record<string,string>}):void;close():void}){
  const [name,setName]=useState(saved?.name||''),[visibility,setVisibility]=useState<'personal'|'shared'>(saved?.visibility||'personal'),[draft,setDraft]=useState(()=>({...query})),[confirm,setConfirm]=useState(false),[error,setError]=useState('');
  return <form className="project-editor" aria-label={saved?'编辑保存视图':'保存新视图'} onSubmit={e=>{e.preventDefault();if(!confirm||blocked)return;try{const payload={name:fieldText(name),visibility,query:checkedQuery(draft)};setConfirm(false);save(payload);}catch(e){setError(e instanceof Error?e.message:'请核对定义。');}}}><div className="project-editor-heading"><h3>{saved?'编辑保存视图':'保存新视图'}</h3><button type="button" className="text-link" onClick={close}>关闭编辑</button></div><fieldset disabled={blocked}><label>视图名称<input aria-label="视图名称" value={name} onChange={e=>{setName(e.target.value);setConfirm(false);}} required/></label><label>可见范围<CompactSelect label="视图可见范围" disabled={!!saved} value={visibility} onChange={v=>{setVisibility(v as typeof visibility);setConfirm(false);}} options={[{value:'personal',label:'仅自己'},{value:'shared',label:'当前仓库共享',disabled:!sharedAllowed}]}/></label>{saved&&<p className="project-hint">定义版本 {saved.revision}。可见范围与创建者不能在编辑时更换。</p>}<ProjectQueryEditor query={draft} change={q=>{setDraft(q);setConfirm(false);}} fields={fields} columns={columns} disabled={blocked} calendar={calendar}/><p className="project-hint">只保存查询定义。之后应用时重新读取当前任务，不保存本次卡片结果。</p><label className="project-check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>我已核对名称、范围与全部条件，确认保存</label><button className="button primary" disabled={!confirm}>保存视图定义</button></fieldset>{error&&<p role="alert" className="inline-error">{error}</p>}</form>;
}
