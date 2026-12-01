import { expect, type Page } from '@playwright/test';
import type { ProjectCustomField, ProjectFieldValue } from '../../shared/project-custom-fields';
import type { SavedProjectView } from '../../shared/project-saved-views';
import { expectSignedIn } from './ui-helpers';

export const uid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export async function projectWorkspaceFixture(page:Page,{writer=true,archived=false,real=true}={}){
  page.on('dialog',dialog=>dialog.accept());
  await page.goto('/');await page.getByRole('button',{name:'进入示例工作台',exact:true}).click();await expectSignedIn(page);
  const me=await(await page.request.get('/api/portal/v1/me')).json();
  if(real)await page.route('**/api/portal/v1/me',async r=>r.fulfill({json:{...await(await r.fetch()).json(),mode:'gitea'}}));
  await page.route('**/api/portal/v1/repos/1',async r=>r.fulfill({json:{...await(await r.fetch()).json(),archived,projectsEnabled:true,permissions:{read:true,write:writer,admin:writer}}}));
  const fields:ProjectCustomField[]=[{id:uid(1),name:'备注',type:'text',archived:false},{id:uid(2),name:'工时',type:'number',archived:false},{id:uid(3),name:'截止日期',type:'date',archived:false},{id:uid(4),name:'优先级',type:'single_select',archived:false,options:[{id:uid(41),name:'普通',archived:false},{id:uid(42),name:'历史紧急',archived:true}]},{id:uid(5),name:'范围',type:'multi_select',archived:false,options:[{id:uid(51),name:'地图',archived:false},{id:uid(52),name:'历史文档',archived:true},{id:uid(53),name:'测试',archived:false}]}];
  const project={id:5,title:'校园地图协作',description:'按真实任务组织字段与筛选条件。',state:'open'};
  const cards=[{id:501,number:17,title:'补充信部地图节点',state:'open',kind:'issue',updatedAt:'2026-11-15T00:00:00Z',columnId:9,labels:[],assignees:[],milestone:null},{id:502,number:23,title:'调整地图结构',state:'open',kind:'pull',updatedAt:'2026-11-15T00:00:00Z',columnId:3,labels:[],assignees:[],milestone:null},{id:503,number:31,title:'未入列的校园文档',state:'open',kind:'issue',updatedAt:'2026-11-15T00:00:00Z',columnId:null,labels:[],assignees:[],milestone:null}];
  const state={revision:7,fields,cards,values:{17:{[uid(1)]:'历史备注',[uid(2)]:42,[uid(3)]:'2026-11-20',[uid(4)]:uid(42),[uid(5)]:[uid(51),uid(52)]},23:{[uid(1)]:'PR 字段'},31:{}} as Record<number,Record<string,ProjectFieldValue>>,views:[] as SavedProjectView[],reads:[] as string[],writes:[] as {path:string;body:any}[],failCode:'',failStatus:409,uncertain:false,viewError:'',schemaError:'',applyError:'',cellMismatch:false,nextId:100};
  const canonical=(q:Record<string,string>):Record<string,string>=>{const result:Record<string,string>={kind:'all',state:'all',sort:'native',...q};if(result.q!==undefined){result.q=result.q.trim();if(!result.q)delete result.q;}return result;};
  const filters=(query:Record<string,string>)=>{const q=canonical(query);return {kind:q.kind,state:q.state,sort:q.sort,q:q.q||'',columnId:q.columnId?Number(q.columnId):null,...(q.customWhere?{customWhere:JSON.parse(q.customWhere)}:{}),...(q.customSort?{customSort:{fieldId:q.customSort.split(':')[0],direction:q.customSort.split(':')[1]}}:{}),...(q.where?{where:JSON.parse(q.where)}:{}),...(q.combinedWhere?{combinedWhere:JSON.parse(q.combinedWhere)}:{}),...(q.includeUnassigned==='true'?{includeUnassigned:true}:{}),...(q.placement?{placement:q.placement}:{})};};
  const schema=()=>({revision:state.revision,fields:structuredClone(state.fields)});
  const activeValues=(number:number)=>Object.fromEntries(Object.entries(state.values[number]||{}).filter(([id])=>state.fields.some(f=>f.id===id&&!f.archived)));
  const columns=[{id:9,title:'待处理',color:'#3178c6',default:true,sorting:5},{id:3,title:'修改审核',color:'',default:false,sorting:-1}];
  const view=(q:Record<string,string>)=>{const f=filters(q),members=state.cards.filter(c=>f.includeUnassigned||c.columnId!==null),selected=members.filter(c=>(f.kind==='all'||c.kind===f.kind)&&(f.state==='all'||c.state===f.state)&&c.title.includes(f.q)&&(f.columnId===null||c.columnId===f.columnId)&&(f.placement===undefined||(f.placement==='unassigned'?c.columnId===null:c.columnId!==null)));return {project,columns,cards:selected.map(c=>({...c,customValues:activeValues(c.number)})),filters:f,coverage:{scope:f.includeUnassigned?'project-members':'placed-cards',totalCards:members.length,matchedCards:selected.length},customFields:{...schema(),fields:state.fields.filter(f=>!f.archived)},complete:true,nonAtomic:true};};
  const makeSaved=(n:number,name:string,visibility:'personal'|'shared'='personal',query:Record<string,string>={}):SavedProjectView=>({schemaVersion:1,id:uid(n),repoId:1,projectId:5,creator:{id:me.user.id,login:me.user.login},visibility,name,query:canonical(query),filters:filters(query) as SavedProjectView['filters'],revision:1,archived:false,createdAt:'2026-11-15T03:00:00Z',updatedAt:'2026-11-15T03:00:00Z'});
  state.views.push(makeSaved(71,'我的进行中任务','personal',{state:'open'}),makeSaved(72,'团队地图工作','shared',{kind:'issue'}));
  await page.route(/\/api\/portal\/v1\/repos\/1\/projects\/5(?:\/|\?|$)/,async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/portal/v1/repos/1/projects/5',''),post=req.method()==='POST';
    const error=(code:string,status=503)=>route.fulfill({status,json:{error:{code,message:'测试夹具：'+code}}});
    if(!post){state.reads.push(path+url.search);if(path==='/custom-fields')return state.schemaError?error(state.schemaError):route.fulfill({json:schema()});
      if(path==='/view')return state.viewError?error(state.viewError,state.viewError==='FORBIDDEN'?403:503):route.fulfill({json:view(Object.fromEntries(url.searchParams))});
      const cell=path.match(/^\/custom-fields\/cards\/(\d+)$/);if(cell){const number=Number(cell[1]),card=state.cards.find(c=>c.number===number)!;return route.fulfill({json:{revision:state.revision,card:{id:state.cellMismatch?999:card.id,number,kind:card.kind},values:activeValues(number)}});}
      if(path==='/saved-views'){const page=Number(url.searchParams.get('page')||1),items=state.views.filter(v=>v.archived===(url.searchParams.get('archived')==='true'));return route.fulfill({json:{items:items.slice((page-1)*20,page*20),page,hasMore:items.length>page*20}});}
      const saved=path.match(/^\/saved-views\/([^/]+)(\/apply)?$/);if(saved){const found=state.views.find(v=>v.id===saved[1]);if(!found)return error('NOT_FOUND',404);if(saved[2]&&state.applyError)return error(state.applyError);return route.fulfill({json:saved[2]?{savedView:found,view:view(found.query)}:found});}
      if(path==='')return route.fulfill({json:{project,columns:columns.map(c=>({...c,cards:state.cards.filter(card=>card.columnId===c.id)})),complete:true,nonAtomic:true}});
      return error('NOT_FOUND',404);
    }
    expect(req.headers()['x-csrf-token']).toBeTruthy();expect(url.search).toBe('');const body=req.postDataJSON();state.writes.push({path,body});
    if(state.failCode&&!state.uncertain)return error(state.failCode,state.failStatus);
    let result:any;
    if(path==='/custom-fields'){const f:ProjectCustomField={id:uid(++state.nextId),name:body.name,type:body.type,archived:false};if(body.options)f.options=body.options.map((name:string)=>({id:uid(++state.nextId),name,archived:false}));state.fields.push(f);state.revision++;result=schema();}
    else if (path === '/custom-fields/bulk-values') {
      const cards = body.changes.map(({ number, values }: { number: number; values: Record<string, ProjectFieldValue | null> }) => {
        const item = state.cards.find(card => card.number === number)!;
        for (const [id, value] of Object.entries(values)) {
          if (value === null) delete state.values[number][id]; else state.values[number][id] = value;
        }
        return { card: { id: item.id, number, kind: item.kind }, values: activeValues(number) };
      });
      result = { revision: ++state.revision, cards, atomic: 'local-field-document', nonAtomic: true };
    }
    else if(path.startsWith('/custom-fields/cards/')){const number=Number(path.split('/').at(-1));for(const [id,value]of Object.entries(body.values)){if(value===null)delete state.values[number][id];else state.values[number][id]=value as ProjectFieldValue;}state.revision++;const card=state.cards.find(c=>c.number===number)!;result={revision:state.revision,card:{id:card.id,number,kind:card.kind},values:activeValues(number)};}
    else if(path.startsWith('/custom-fields/')){const [, ,id,action]=path.split('/'),f=state.fields.find(f=>f.id===id)!;if(action==='update'){f.name=body.name;if(body.options)f.options=body.options.map((o:any)=>({...o,id:o.id||uid(++state.nextId)}));}else f.archived=action==='archive';state.revision++;result=schema();}
    else if(path==='/saved-views'){result=makeSaved(++state.nextId,body.name,body.visibility,body.query);state.views.unshift(result);}
    else {const [, ,id,action]=path.split('/'),v=state.views.find(v=>v.id===id)!;if(action==='update'){v.name=body.name;v.query=canonical(body.query);v.filters=filters(body.query) as SavedProjectView['filters'];}else v.archived=action==='archive';v.revision++;result=v;}
    return state.failCode?error(state.failCode,state.failStatus):route.fulfill({json:result});
  });
  return {state,schema,view,makeSaved,me};
}
