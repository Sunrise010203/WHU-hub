import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Bookmark, ListFilter, Plus, RefreshCw, Table2 } from 'lucide-react';
import type { MeResponse, Repository } from '../shared/contracts';
import type { ProjectFieldSchema, ProjectCustomField, ProjectFieldCardResult, ProjectFieldValue } from '../shared/project-custom-fields';
import type { ProjectView, ProjectViewCard } from '../shared/project-view';
import type { SavedProjectView } from '../shared/project-saved-views';
import { API, ApiFailure, request } from './api';
import { useDisplayMode } from './DisplayMode';
import { useBoardRead } from './RepositoryProjects';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery, type WorkflowTarget } from './workflow-write';
import { ProjectFieldEditor, ProjectCellEditor } from './ProjectFieldEditor';
import { describeFormula } from './ProjectFormulaEditor';
import { ApplyProjectDefaults, ProjectFieldRulesEditor, type FieldRule } from './ProjectFieldRulesEditor';
import { ProjectBulkFieldsEditor, type BulkChange } from './ProjectBulkFieldsEditor';
import ProjectRoadmap from './ProjectRoadmap';
import ProjectBurndown from './ProjectBurndown';
import ProjectAutomationPanel from './ProjectAutomationPanel';
import { ProjectQueryEditor, SavedViewEditor, defaultProjectQuery } from './ProjectQueryEditor';
import { availableDefaults, checkedApplied, checkedCell, checkedQuery, checkedSaved, checkedSavedPage, checkedSchema, checkedView, fieldRuleMatches, fieldTypeLabel, positive, queryFromFilters, record, sameFieldValue, sameQuery, schemaChangeMatches, uuid, valueLabel, type FieldPayload } from './project-workspace-data';
import './project-workspace.css';

type FieldDraft={schema:ProjectFieldSchema;field?:ProjectCustomField;rules?:boolean};
type CellDraft={schema:ProjectFieldSchema;cell:ProjectFieldCardResult};
type BulkDraft={schema:ProjectFieldSchema;cards:ProjectViewCard[]};
type SavedDraft={saved?:SavedProjectView;query:Record<string,string>};
type Lifecycle={kind:'field'|'view';id:string;name:string;revision:number;archived:boolean;visibility?:'personal'|'shared'};
const denied=(e:unknown)=>e instanceof ApiFailure&&[401,403,404].includes(e.status);
const message=(e:unknown)=>e instanceof Error?e.message:'暂时无法读取，请稍后重试。';
const projectTabs = [['table','任务表格'],['fields','字段管理'],['saved','保存视图'],['roadmap','路线图'],['burndown','燃尽'],['automation','自动规则']] as const;

export default function ProjectWorkspace({me,repo,projectId}:{me:MeResponse;repo:Repository;projectId:number}){
  const {mode}=useDisplayMode(),base=`/repos/${repo.id}/projects/${projectId}`;
  const [routeQuery] = useSearchParams();
  const [tab,setTab]=useState<(typeof projectTabs)[number][0]>(() => routeQuery.has('schedule') && me.collaborationFeatures?.projectSchedulingConfigs ? 'roadmap' : 'table'),[query,setQuery]=useState<Record<string,string>>({...defaultProjectQuery});
  const [page,setPage]=useState(1),[archived,setArchived]=useState(false),[table,setTable]=useState<{view:ProjectView;name?:string}>();
  const [fieldDraft,setFieldDraft]=useState<FieldDraft>(),[cellDraft,setCellDraft]=useState<CellDraft>(),[savedDraft,setSavedDraft]=useState<SavedDraft>(),[lifecycle,setLifecycle]=useState<Lifecycle>();
  const [bulkDraft, setBulkDraft] = useState<BulkDraft>();
  const [confirmLifecycle,setConfirmLifecycle]=useState(false),[needsReload,setNeedsReload]=useState(false),[notice,setNotice]=useState(''),[readError,setReadError]=useState<unknown>(),[accessLost,setAccessLost]=useState(false),[reading,setReading]=useState(false),[candidate,setCandidate]=useState('');
  const requestRef=useRef<AbortController|null>(null),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;requestRef.current?.abort();};},[]);
  const enabled=me.mode==='gitea'&&repo.projectsEnabled!==false;
  const schema=useBoardRead(me,base+'/custom-fields',checkedSchema,enabled);
  const saved=useBoardRead(me,base+`/saved-views?page=${page}&archived=${archived}`,v=>checkedSavedPage(v,repo.id,projectId,page,archived,me.user!),enabled&&tab==='saved');
  const write=useWorkflowWrite(me,repo.id,`project-workspace:${encodeURIComponent(me.giteaUrl)}:${encodeURIComponent(me.user!.login)}:${encodeURIComponent(repo.owner+'/'+repo.name)}:${projectId}`);
  const canWrite=enabled&&repo.permissions.write&&!repo.archived,locked=write.busy||!!write.pending||reading;
  const automation = me.collaborationFeatures?.projectAutomation;
  const canConfigureAutomation = canWrite && !!automation && (!automation.boards ||
    automation.boards.some(board => board.repositoryId === repo.id && board.projectId === projectId));
  const hasEditor=!!(fieldDraft||cellDraft||savedDraft||lifecycle||bulkDraft),blocked=accessLost||denied(schema.error)||denied(saved.error)||denied(write.failure);
  useWorkflowLeaveGuard(hasEditor,write.busy);
  useEffect(()=>{if(write.failure instanceof ApiFailure&&write.failure.status===409&&!/UNCERTAIN|PROJECT_REQUIRED_VALUES_MISSING|PROJECT_FORMULA_VALUE_INVALID/.test(write.failure.code||''))setNeedsReload(true);if(denied(write.failure)){setAccessLost(true);setTable(undefined);}},[write.failure]);
  useEffect(()=>{if(denied(schema.error)||denied(saved.error)){setAccessLost(true);setTable(undefined);}},[schema.error,saved.error]);
  function closeEditors(){setFieldDraft(undefined);setCellDraft(undefined);setBulkDraft(undefined);setSavedDraft(undefined);setLifecycle(undefined);setConfirmLifecycle(false);setNeedsReload(false);}
  function discard(){if(write.busy||reading)return false;if(hasEditor&&!window.confirm('关闭本页编辑并放弃未提交输入？'))return false;closeEditors();return true;}
  function select(next:typeof tab){if(next===tab)return;if(!discard())return;setTab(next);setNotice('');}
  async function read<T>(path:string,validate:(v:unknown)=>T):Promise<T|undefined>{
    requestRef.current?.abort();const controller=new AbortController();requestRef.current=controller;setReading(true);setReadError(undefined);setNotice('');
    try{const data=validate(await request<unknown>(API+path,controller.signal,{cache:'no-store'}));if(controller.signal.aborted||!alive.current)return;return data;}
    catch(e){if(!controller.signal.aborted&&alive.current){setReadError(e);if(denied(e)){setAccessLost(true);setTable(undefined);}}}
    finally{if(requestRef.current===controller&&alive.current){setReading(false);requestRef.current=null;}}
  }
  async function loadTable(){if(locked)return;setTable(undefined);const sent=checkedQuery(query),result=await read(base+'/view?'+new URLSearchParams(sent),v=>{const result=checkedView(v,projectId);if(!sameQuery(sent,queryFromFilters(result.filters)))throw Error('返回条件与本次查询不一致，未展示任务。');return result;});if(result)setTable({view:result});}
  async function applyView(item:SavedProjectView){if(!discard()||locked)return;setTable(undefined);const result=await read(base+`/saved-views/${item.id}/apply`,v=>checkedApplied(v,repo.id,projectId,item.id,me.user!));if(result){setQuery({...result.savedView.query});setTable({view:result.view,name:result.savedView.name});setTab('table');}}
  async function editField(field?:ProjectCustomField,action?:'archive'|'restore'|'rules'){
    if(locked||!canWrite||!discard())return;const latest=await read(base+'/custom-fields',checkedSchema);if(!latest)return;schema.refresh();
    const current=field?latest.fields.find(f=>f.id===field.id):undefined;if(field&&!current){setReadError(Error('原字段已不可见，请重新读取。'));return;}
    if(action==='rules'){
      if(!current||current.archived||current.type==='formula'){setReadError(Error('此字段当前不能配置规则。'));return;}
      setFieldDraft({schema:latest,field:current,rules:true});
    }else if(action&&current)setLifecycle({kind:'field',id:current.id,name:current.name,revision:latest.revision,archived:current.archived});else setFieldDraft({schema:latest,field:current});
  }
  async function editCell(card:ProjectViewCard){
    if(locked||!canWrite||!discard())return;
    const result=await read(base+'/custom-fields',checkedSchema);if(!result)return;
    const cell=await read(base+`/custom-fields/cards/${card.number}`,v=>checkedCell(v,result,card.number,card));
    if(cell){schema.refresh();setCellDraft({schema:result,cell});}
  }
  async function editBulk() {
    const view = table?.view;
    if (locked || !canWrite || !view?.cards.length || !view.customFields || !discard()) return;
    const latest = await read(base + '/custom-fields', checkedSchema);
    if (!latest) return;
    if (latest.revision !== view.customFields.revision) {
      setReadError(Error('字段定义已变化，请重新读取任务表格后再做批量修改。'));
      setTable(undefined);
      return;
    }
    setBulkDraft({ schema: latest, cards: view.cards });
  }
  const manageView=(item:SavedProjectView)=>!repo.archived&&(item.visibility==='shared'?repo.permissions.write:item.creator.id===me.user!.id&&item.creator.login===me.user!.login);
  async function editSaved(item:SavedProjectView,action?:'archive'|'restore'){
    if(locked||!manageView(item)||!discard())return;const current=await read(base+`/saved-views/${item.id}`,v=>checkedSaved(v,repo.id,projectId,item.id,me.user!));if(!current)return;
    if(action)setLifecycle({kind:'view',id:current.id,name:current.name,revision:current.revision,archived:current.archived,visibility:current.visibility});else if(!current.archived)setSavedDraft({saved:current,query:{...current.query}});
  }
  async function submit<T>(path:string,body:unknown,target:WorkflowTarget,validate:(v:T)=>boolean,label:string){
    if(locked||needsReload||repo.archived)return;setTable(undefined);const result=await write.run<T>(path,body,{...target,projectId},validate);
    if(result&&alive.current){closeEditors();schema.refresh();saved.refresh();setNotice(label+'已确认保存。需要查看任务时，请重新读取。');}
  }
  async function saveField(payload:FieldPayload){const draft=fieldDraft;if(!draft||!canWrite)return;await submit(base+'/custom-fields'+(draft.field?`/${draft.field.id}/update`:''),payload,{operation:draft.field?'update-field':'create-field',name:payload.name,fieldId:draft.field?.id,revision:payload.revision},v=>{return schemaChangeMatches(draft.schema,checkedSchema(v),draft.field?.id,payload);},'字段定义');}
  async function saveRule(rule: FieldRule) {
    const draft = fieldDraft, field = draft?.field;
    if (!draft?.rules || !field || !canWrite) return;
    const body = { revision: draft.schema.revision, ...(rule.kind === 'required' ? { required: rule.required } : { defaultValue: rule.defaultValue }) };
    await submit(base + `/custom-fields/${field.id}/${rule.kind}`, body,
      { operation: rule.kind + '-field', name: field.name, fieldId: field.id, revision: body.revision },
      value => fieldRuleMatches(draft.schema, checkedSchema(value), field.id, rule), '字段规则');
  }
  async function saveCell(values:Record<string,ProjectFieldValue|null>){const d=cellDraft;if(!d||!canWrite)return;await submit(base+`/custom-fields/cards/${d.cell.card.number}`,{revision:d.schema.revision,values},{operation:'update-cell',number:d.cell.card.number,cardId:d.cell.card.id,cardKind:d.cell.card.kind,name:`任务 #${d.cell.card.number}`,revision:d.schema.revision},v=>{const s={...d.schema,revision:d.schema.revision+1},next=checkedCell(v,s,d.cell.card.number,d.cell.card);return Object.entries(values).every(([id,value])=>value===null?!Object.hasOwn(next.values,id):JSON.stringify(next.values[id])===JSON.stringify(value));},'任务字段');}
  async function fillDefaults() {
    const draft = cellDraft;
    if (!draft || !canWrite || !availableDefaults(draft.schema, draft.cell.values).length) return;
    const { schema, cell } = draft, { card, values } = cell;
    const nextSchema = { ...schema, revision: schema.revision + 1 };
    await submit(base + `/custom-fields/cards/${card.number}/initialize-defaults`, { revision: schema.revision },
      { operation: 'update-cell', number: card.number, cardId: card.id, cardKind: card.kind, name: `任务 #${card.number}`, revision: schema.revision },
      value => {
        const after = checkedCell(value, nextSchema, card.number, card);
        return schema.fields.filter(field => !field.archived && field.type !== 'formula').every(field =>
          sameFieldValue(after.values[field.id], values[field.id] ?? field.defaultValue));
      }, '任务默认值');
  }
  async function saveBulk(changes: BulkChange[]) {
    const draft = bulkDraft;
    if (!draft || !canWrite || !changes.length || changes.length > 20) return;
    const { schema, cards } = draft;
    const body = { revision: schema.revision, confirm: true, changes: changes.map(({ card, values }) => ({ number: card.number, values })) };
    await submit(base + '/custom-fields/bulk-values', body,
      { operation: 'bulk-field-values', name: `${changes.length} 项任务的批量字段`, revision: schema.revision,
        bulkFieldCards: changes.map(change => change.card) },
      raw => {
        const value = record(raw), revision = schema.revision + 1;
        if (value.revision !== revision || value.atomic !== 'local-field-document' || value.nonAtomic !== true ||
            !Array.isArray(value.cards) || value.cards.length !== changes.length) return false;
        return changes.every(({ card, values }, index) => {
          const previous = cards.find(item => item.id === card.id && item.number === card.number && item.kind === card.kind);
          if (!previous) return false;
          const result = checkedCell({ ...record((value.cards as unknown[])[index]), revision }, { ...schema, revision }, card.number, card);
          return schema.fields.filter(field => !field.archived && field.type !== 'formula').every(field =>
            sameFieldValue(result.values[field.id], Object.hasOwn(values, field.id) ? values[field.id] ?? undefined : previous.customValues?.[field.id]));
        });
      }, '批量任务字段');
  }
  async function saveSaved(payload:{name:string;visibility:'personal'|'shared';query:Record<string,string>}){const d=savedDraft;if(!d||payload.visibility==='shared'&&!canWrite)return;const old=d.saved;await submit(base+'/saved-views'+(old?`/${old.id}/update`:''),{name:payload.name,query:payload.query,...(old?{revision:old.revision}:{visibility:payload.visibility})},{operation:old?'update-view':'create-view',name:payload.name,viewId:old?.id,revision:old?.revision,visibility:payload.visibility},v=>{const result=checkedSaved(v,repo.id,projectId,old?.id,me.user!);return result.name===payload.name&&!result.archived&&result.visibility===payload.visibility&&result.revision===(old?old.revision+1:1)&&sameQuery(payload.query,result.query)&&(old?result.creator.id===old.creator.id&&result.creator.login===old.creator.login:result.creator.id===me.user!.id&&result.creator.login===me.user!.login);},'视图定义');}
  async function saveLifecycle(){const d=lifecycle;if(!d||!confirmLifecycle)return;setConfirmLifecycle(false);const action=d.archived?'restore':'archive';if(d.kind==='field'){if(!canWrite)return;await submit(base+`/custom-fields/${d.id}/${action}`,{revision:d.revision},{operation:action+'-field',name:d.name,fieldId:d.id,revision:d.revision},v=>{const s=checkedSchema(v);return s.revision===d.revision+1&&s.fields.find(f=>f.id===d.id)?.archived===!d.archived;},d.archived?'恢复字段':'归档字段');}else await submit(base+`/saved-views/${d.id}/${action}`,{revision:d.revision},{operation:action+'-view',name:d.name,viewId:d.id,revision:d.revision,visibility:d.visibility},v=>{const s=checkedSaved(v,repo.id,projectId,d.id,me.user!);return s.revision===d.revision+1&&s.archived===!d.archived&&s.visibility===d.visibility;},d.archived?'恢复视图':'归档视图');}
  async function reconcile(target:WorkflowTarget):Promise<string>{
    if(target.projectId!==projectId)throw Error('待核对目标与当前看板不同，请返回原目标。');
    if (target.operation === 'bulk-field-values') {
      const targets = target.bulkFieldCards;
      if (!Array.isArray(targets) || !targets.length || targets.length > 20 || new Set(targets.map(card => card.number)).size !== targets.length ||
          !targets.every(card => positive(card.id) && positive(card.number) && (card.kind === 'issue' || card.kind === 'pull')))
        throw Error('待核对的任务清单无效。');
      const schemaPath = API + base + '/custom-fields', options: RequestInit = { cache: 'no-store' };
      const latest = checkedSchema(await request(schemaPath, undefined, options)), lines: string[] = [];
      for (const card of targets) {
        const cell = checkedCell(await request(schemaPath + '/cards/' + card.number, undefined, options), latest, card.number, card);
        const values = latest.fields.filter(field => !field.archived).map(field => field.name + '＝' + valueLabel(field, cell.values[field.id]));
        lines.push(`任务 #${card.number}　${values.join('，')}`);
      }
      if (checkedSchema(await request(schemaPath, undefined, options)).revision !== latest.revision) throw Error('核对期间字段版本再次变化，请重新核对。');
      return `当前版本 ${latest.revision}，原版本 ${target.revision}。请核对每项任务的当前值。\n${lines.join('\n')}`;
    }
    if(target.operation==='update-cell'&&positive(target.number)&&positive(target.cardId)&&(target.cardKind==='issue'||target.cardKind==='pull')){const latest=checkedSchema(await request(API+base+'/custom-fields',undefined,{cache:'no-store'}));const cell=checkedCell(await request(API+base+`/custom-fields/cards/${target.number}`,undefined,{cache:'no-store'}),latest,target.number,{id:target.cardId,kind:target.cardKind});return `任务 #${cell.card.number} 当前字段版本 ${cell.revision}，原版本 ${target.revision}。当前值：`+latest.fields.filter(f=>!f.archived).map(f=>f.name+'='+valueLabel(f,cell.values[f.id])).join('；')+'。请与原操作逐项核对，版本前进本身不证明是本次写入。';}
    if(target.operation.endsWith('-field')){const latest=checkedSchema(await request(API+base+'/custom-fields',undefined,{cache:'no-store'})),id=target.fieldId||candidate.trim();if(!uuid(id))throw Error('创建没有回执 ID。请先在字段管理中核对完整定义，并输入该字段 ID；不能仅按名称判断。');const f=latest.fields.find(f=>f.id===id);if(!f||target.name&&f.name!==target.name)throw Error('未找到匹配的原字段，保持待核对。');return `字段 ID ${f.id}，名称 ${f.name}，当前版本 ${latest.revision}（原 ${target.revision}），${f.archived?'已归档':'活动'}。定义：${JSON.stringify(f)}。请核对原目标，不将其他人的版本变化当成本次成功。`;}
    const id=target.viewId||candidate.trim();if(!uuid(id))throw Error('创建没有回执 ID。请在保存视图各页核对创建者、时间、范围和全部条件，并输入视图 ID；第一页没有找到不等于未创建。');
    const current=checkedSaved(await request(API+base+`/saved-views/${id}`,undefined,{cache:'no-store'}),repo.id,projectId,id,me.user!);
    if(target.visibility&&current.visibility!==target.visibility||target.operation==='create-view'&&(current.creator.id!==me.user!.id||current.creator.login!==me.user!.login||current.name!==target.name))throw Error('定义与原创建者、范围或名称不匹配，保持待核对。');
    return `视图 ID ${current.id}；创建者 ${current.creator.login} (#${current.creator.id})；范围 ${current.visibility}；创建于 ${current.createdAt}；版本 ${current.revision}；${current.archived?'已归档':'活动'}；条件 ${JSON.stringify(current.query)}。请逐项核对，不只按名称判断。`;
  }
  const schemaData=schema.data,fields=schemaData?.fields||[],tableFields=table?.view.customFields?.fields.filter(f=>!f.archived)||[];
  const calendar = (revision: number) => ({ base, revision, session: me.user!.id + ':' + me.user!.login + ':' + me.csrfToken });
  const formStale=needsReload||!!((fieldDraft||cellDraft||bulkDraft)&&schemaData&&schemaData.revision!==(fieldDraft?.schema.revision??cellDraft?.schema.revision??bulkDraft?.schema.revision));
  if(!enabled)return <section className="project-workspace"><h2>字段与视图</h2><p className="board-state">{me.mode==='demo'?'示例环境不模拟真实字段与保存视图。':'此项目尚未开放任务看板。'}<Link to={`/repo/${repo.id}/projects`}>返回任务看板</Link></p></section>;
  return <section className="project-workspace" aria-label="字段与视图工作区"><Link className="board-back" to={`/repo/${repo.id}/projects/${projectId}`}><ArrowLeft size={14}/>返回列看板</Link><div className="board-heading"><div><h2><Table2 size={21}/>{mode==='professional'?'字段与视图 · Projects':'字段与视图'}</h2><p>任务表格、自定义字段与可重复应用的筛选条件。</p></div></div>
    <div className="project-tabs" role="group" aria-label="字段与视图页面">{projectTabs.filter(([value]) => value !== 'automation' || canConfigureAutomation).map(([value,label])=><button type="button" key={value} aria-pressed={tab===value} onClick={()=>select(value)} disabled={write.busy||reading}>{label}</button>)}</div>
    {blocked?<div className="board-state" role="alert"><h3>当前内容不可访问</h3><p>登录或访问权限已变化，旧字段、查询与任务不再展示。请重新进入原项目核对。</p><a href="/auth/login" className="button secondary">重新登录</a></div>:<>
      {notice&&<p className="project-receipt" role="status">{notice}</p>}{write.error&&<p role="alert" className="inline-error">{write.error}</p>}{readError&&<p role="alert" className="inline-error">{message(readError)}</p>}
      {reading&&<p role="status">正在读取，请稍候…</p>}
      {tab==='roadmap'&&(schema.loading?<p role="status">正在读取日期字段…</p>:schema.error
        ? <p role="alert" className="inline-error">{message(schema.error)}</p>
        : <ProjectRoadmap me={me} repo={repo} projectId={projectId} schema={schemaData} filters={query} configure={()=>select('fields')} />)}
      {tab==='burndown'&&<ProjectBurndown me={me} repo={repo} projectId={projectId} schema={schemaData} />}
      {tab==='automation' && canConfigureAutomation &&
        <ProjectAutomationPanel me={me} repo={repo} projectId={projectId} schema={schemaData} refreshFields={schema.refresh} />}
      {write.pending&&!write.busy&&<label className="project-recovery-id">创建没有回执时填写已核对的定义 ID<input aria-label="核对定义 ID" value={candidate} onChange={e=>setCandidate(e.target.value)} placeholder="从字段或视图定义中复制 UUID"/></label>}
      <WorkflowRecovery noun="Projects 操作" write={write} read={async target=>{try{return await reconcile(target);}catch(e){if(denied(e)){setAccessLost(true);setTable(undefined);}throw e;}}} after={()=>{closeEditors();schema.refresh();saved.refresh();setTable(undefined);}}/>
      {formStale&&<p className="project-conflict" role="alert">字段或定义版本已变化，输入已保留。请关闭编辑、重新读取最新定义，再选择原目标核对；不会自动换用新版本重发。</p>}
      {fieldDraft&&(fieldDraft.rules&&fieldDraft.field
        ? <ProjectFieldRulesEditor key={fieldDraft.field.id+'-'+fieldDraft.schema.revision} schema={fieldDraft.schema} field={fieldDraft.field}
          calendar={calendar(fieldDraft.schema.revision)} blocked={locked||formStale||!canWrite} save={saveRule} close={()=>{if(discard())schema.refresh();}} />
        : <ProjectFieldEditor key={'field-'+(fieldDraft.field?.id||'create')+'-'+fieldDraft.schema.revision} schema={fieldDraft.schema} field={fieldDraft.field}
          blocked={locked||formStale||!canWrite} save={saveField} close={()=>{if(discard())schema.refresh();}}/>)}
      {cellDraft&&<ProjectCellEditor key={'cell-'+cellDraft.cell.card.number+'-'+cellDraft.schema.revision} schema={cellDraft.schema}
        cell={cellDraft.cell} calendar={calendar(cellDraft.schema.revision)} blocked={locked||formStale||!canWrite} save={saveCell} close={()=>discard()}
        defaultsPanel={<ApplyProjectDefaults schema={cellDraft.schema} values={cellDraft.cell.values} blocked={locked||formStale||!canWrite} apply={fillDefaults} />} />}
      {bulkDraft&&<ProjectBulkFieldsEditor key={'bulk-'+bulkDraft.schema.revision} schema={bulkDraft.schema} cards={bulkDraft.cards}
        calendar={calendar(bulkDraft.schema.revision)} blocked={locked||formStale||!canWrite} save={saveBulk} close={()=>discard()} />}
      {savedDraft&&<SavedViewEditor key={savedDraft.saved?.id||'new-view'} saved={savedDraft.saved} query={savedDraft.query} fields={fields} columns={table?.view.columns||[]} sharedAllowed={canWrite} calendar={schemaData && calendar(schemaData.revision)} blocked={locked||needsReload||!!repo.archived} save={saveSaved} close={()=>discard()}/>}
      {lifecycle&&<section className="project-editor" aria-label="确认归档或恢复"><h3>{lifecycle.archived?'恢复':'归档'}{lifecycle.kind==='field'?'字段':'视图'}：{lifecycle.name}</h3><p>版本 {lifecycle.revision}。{lifecycle.kind==='field'?'归档保留历史值，恢复后可继续读取。':'归档后不再应用，恢复保留原条件。'}</p><label className="project-check"><input type="checkbox" checked={confirmLifecycle} disabled={locked||needsReload} onChange={e=>setConfirmLifecycle(e.target.checked)}/>我已核对原目标与当前状态</label><button type="button" className="button primary" disabled={!confirmLifecycle||locked||needsReload} onClick={saveLifecycle}>确认{lifecycle.archived?'恢复':'归档'}</button><button type="button" className="button secondary" disabled={write.busy} onClick={()=>discard()}>取消</button></section>}
      {tab==='table'&&<>{!hasEditor&&<><ProjectQueryEditor query={query} change={q=>{setQuery(q);setTable(undefined);}} fields={fields} columns={table?.view.columns||[]} calendar={schemaData && calendar(schemaData.revision)} disabled={locked||hasEditor}/><div className="project-toolbar"><button className="button primary" type="button" disabled={locked||hasEditor} onClick={loadTable}><ListFilter size={15}/>读取任务表格</button><button className="button secondary" type="button" disabled={locked||hasEditor||!!repo.archived} onClick={()=>setSavedDraft({query:{...query}})}><Bookmark size={15}/>保存当前条件</button>{canWrite&&!!table?.view.cards.length&&tableFields.some(field=>field.type!=='formula')&&<button className="button secondary" type="button" disabled={locked} onClick={editBulk}>批量编辑字段</button>}</div></>}{table?<><p className="project-hint">{table.name?`正在应用「${table.name}」 · `:''}匹配 {table.view.coverage.matchedCards} / {table.view.coverage.totalCards} 个任务 · {table.view.coverage.scope==='project-members'?'当前 Project 成员范围':'仅列内任务，不包含未分配任务'} · 非实时</p><div className="project-table-scroll" role="region" aria-label="任务字段表格，可左右滚动" tabIndex={0}><table className="project-task-table"><thead><tr><th scope="col">任务</th><th scope="col">状态／任务列</th>{tableFields.map(f=><th scope="col" key={f.id}>{f.name}</th>)}{canWrite&&<th scope="col">操作</th>}</tr></thead><tbody>{table.view.cards.map(card=><tr key={card.id}><th scope="row"><Link to={`/repo/${repo.id}/${card.kind==='issue'?'issues':'pulls'}/${card.number}`}>{card.kind==='issue'?(mode==='professional'?'Issue':'问题'):(mode==='professional'?'PR':'修改审核')} #{card.number} · {card.title}</Link><small>{card.labels.map(l=>l.name).join('、')||'无标签'}{card.assignees.length?' · '+card.assignees.map(a=>a.login).join('、'):''}</small></th><td>{card.state==='open'?'进行中':'已关闭'}<small>{card.columnId===null?'未分配到列':table.view.columns.find(c=>c.id===card.columnId)?.title||`列 #${card.columnId}`}</small></td>{tableFields.map(f=><td key={f.id}>{valueLabel(f,card.customValues?.[f.id])}</td>)}{canWrite&&<td><button className="text-link" type="button" disabled={locked||hasEditor||!table.view.customFields} onClick={()=>editCell(card)}>编辑任务 #{card.number} 字段</button></td>}</tr>)}</tbody></table></div>{!table.view.cards.length&&<p className="board-state">没有匹配的任务；本次条件未被放宽。</p>}</>:!reading&&<p className="project-empty-note">选择条件后读取任务；不会自动轮询或使用上次结果。</p>}</>}
      {tab==='fields'&&<>
        <div className="project-toolbar">
          <button type="button" className="button secondary" disabled={write.busy||reading} onClick={()=>schema.refresh()}><RefreshCw size={14}/>重新读取字段定义</button>
          {canWrite&&<button type="button" className="button primary" disabled={locked||hasEditor} onClick={()=>editField()}><Plus size={14}/>新增字段</button>}
        </div>
        {schema.loading?<p role="status">正在读取字段定义…</p>:schema.error?<p role="alert">{message(schema.error)}</p>:schemaData&&<>
          <p className="project-hint">定义版本 {schemaData.revision} · {fields.length}/20 个字段（含归档）</p>
          <ul className="project-definition-list">{fields.map(f=><li key={f.id}>
            <div>
              <strong>{f.name}</strong><span>{fieldTypeLabel(f.type)} · {f.archived?'已归档':'活动'}{f.required?' · 必填':''}</span>
              {f.defaultValue!==undefined&&<p>默认值　{valueLabel(f,f.defaultValue)}</p>}
              {f.options&&<p>{f.options.map(o=>o.name+(o.archived?'（已归档）':'')).join(' / ')}</p>}
              {f.iterations&&<p>{f.iterations.length} 期 · {f.iterations.filter(period=>period.archived).length} 期已归档</p>}
              {f.recurrence&&<p>{f.recurrence.startDate} 起，每期 {f.recurrence.durationDays} 天 · 间隔 {f.recurrence.gapDays} 天</p>}
              {f.formula !== undefined && <p><code>{describeFormula(f.formula, fields)}</code></p>}
              <details><summary>定义 ID</summary><code>{f.id}</code></details>
            </div>
            {canWrite&&<div className="project-row-actions">
              {!f.archived&&<button type="button" className="text-link" disabled={locked||hasEditor} onClick={()=>editField(f)}>编辑字段 {f.name}</button>}
              {!f.archived&&f.type!=='formula'&&<button type="button" className="text-link" disabled={locked||hasEditor} onClick={()=>editField(f,'rules')}>规则 {f.name}</button>}
              <button className="text-link" type="button" disabled={locked||hasEditor} onClick={()=>editField(f,f.archived?'restore':'archive')}>{f.archived?'恢复':'归档'}字段 {f.name}</button>
            </div>}
          </li>)}</ul>
          {!fields.length&&<p className="board-state">此看板尚无自定义字段。</p>}
        </>}
      </>}
      {tab==='saved'&&<><div className="project-toolbar"><button className="button secondary" type="button" disabled={write.busy||reading} onClick={()=>saved.refresh()}><RefreshCw size={14}/>刷新保存视图</button><label className="project-check"><input type="checkbox" checked={archived} disabled={write.busy||reading||hasEditor} onChange={e=>{setArchived(e.target.checked);setPage(1);}}/>查看归档视图</label>{!repo.archived&&<button type="button" className="button primary" disabled={locked||hasEditor} onClick={()=>setSavedDraft({query:{...query}})}>保存新视图</button>}</div>{saved.loading?<p role="status">正在读取保存视图…</p>:saved.error?<p role="alert">{message(saved.error)}</p>:saved.data&&<><ul className="project-definition-list">{saved.data.items.map(v=><li key={v.id}><div><strong>{v.name}</strong><span>{v.visibility==='personal'?'仅自己':'当前仓库共享'} · {v.creator.login} · 版本 {v.revision}</span><details><summary>完整定义与核对信息</summary><p>ID：{v.id}</p><p>创建于 {v.createdAt}</p><pre>{JSON.stringify(v.query,null,2)}</pre></details></div><div className="project-row-actions">{!v.archived&&<button className="button secondary small" type="button" disabled={locked||hasEditor} onClick={()=>applyView(v)}>应用视图 {v.name}</button>}{manageView(v)&&<>{!v.archived&&<button type="button" className="text-link" disabled={locked||hasEditor} onClick={()=>editSaved(v)}>编辑视图 {v.name}</button>}<button type="button" className="text-link" disabled={locked||hasEditor} onClick={()=>editSaved(v,v.archived?'restore':'archive')}>{v.archived?'恢复':'归档'}视图 {v.name}</button></>}</div></li>)}</ul>{!saved.data.items.length&&<p className="board-state">本页没有{archived?'归档':'活动'}保存视图。</p>}<div className="pagination"><button className="button secondary" type="button" disabled={page===1||write.busy||reading||hasEditor} onClick={()=>setPage(p=>p-1)}>上一页视图</button><span>第 {page} 页 · 本页 {saved.data.items.length} 项</span><button type="button" className="button secondary" disabled={!saved.data.hasMore||page>=10000||write.busy||reading||hasEditor} onClick={()=>setPage(p=>p+1)}>下一页视图</button></div><p className="project-hint">每页最多 20 项，页内数量不代表全部。归档不会释放保存数量配额。</p></>}</>}
    </>}
  </section>;
}
