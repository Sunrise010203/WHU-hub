import assert from 'node:assert/strict';
import { projectPortfolioFixture } from './project-portfolio.test-fixture';
export const route='/api/portal/v1/projects/planning/preview',window={windowStart:'2028-02-27',windowEnd:'2028-03-05'};
export async function projectPlanningFixture(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={}) {
 const f=await projectPortfolioFixture(t,{WEB_PROJECTS_PLANNING_ENABLED:'true',...env}),targets=[await f.target(),await f.target(20,8)];
 for(const target of targets)for(const row of target.repositoryId===10?f.membership.rows.filter(r=>r.projects?.length):f.otherRows)await f.set(target.repositoryId,target.projectId,row.number,{[target.source.startFieldId]:'2028-03-01',[target.source.endFieldId]:'2028-03-03'});
 const rows=()=>new Map([...f.membership.rows,...f.otherRows].map(r=>[r.repository.id+':'+r.id,r])),state={edges:[['20:121','10:21'],['10:21','10:24'],['10:22','10:24']] as string[][],before:undefined as undefined|((p:string,q:URLSearchParams)=>void|Response|Promise<void|Response>)};
 f.portfolio.before=async(p,q)=>{const r=await state.before?.(p,q);if(r)return r;const m=p.match(/\/issues\/(\d+)\/(dependencies|blocks)$/);if(m){const repo=p.includes('/other/')?20:10,key=repo+':'+m[1],list=state.edges.filter(e=>e[m[2]==='dependencies'?1:0]===key).map(e=>rows().get(e[m[2]==='dependencies'?0:1]));return Response.json(list.slice((Number(q.get('page')||1)-1)*20,Number(q.get('page')||1)*20));}};
 const preview=(status=200,selected:any[]=targets,headers=f.headers)=>f.request('POST',route,{...window,targets:selected},headers).then(r=>{assert.equal(r.statusCode,status,r.body.slice(0,500));return r;});
 return{...f,targets,planning:state,rows,preview};
}
