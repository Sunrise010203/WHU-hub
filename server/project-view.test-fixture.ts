import { issueEditingFixture } from './issue-editing.test-fixture';

export const projectViewFlags={WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECTS_VIEW_ENABLED:'true'};
export const projectViewRoute='/projects/4/view';
export const viewLabel=(id:number)=>({id,name:id===7?'<b>需求</b>':'Label '+id,color:'ABCDEF'});
export const viewAssignee=(id:number)=>({id,login:'user-'+id,email:'PRIVATE-EMAIL',avatar_url:'PRIVATE-URL'});
export const viewMilestone=(id:number)=>({id,title:'Milestone '+id,state:id===9?'closed':'open',description:'PRIVATE-DESCRIPTION'});
export const viewCard=(id:number,labels:number[]=[],assignees:number[]|null=null,milestone:number|null=null,pull=false):any=>({
  id,number:id,title:'Task '+id,state:id===21?'closed':'open',updated_at:'2026-11-14T00:00:00Z',repository:{id:10,owner:'owner',name:'target'},pull_request:pull?{}:null,
  labels:labels.map(viewLabel),assignees:assignees===null?null:assignees.map(viewAssignee),assignee:assignees?.length?viewAssignee(assignees[0]):null,milestone:milestone===null?null:viewMilestone(milestone),body:'PRIVATE-BODY',user:{email:'PRIVATE-AUTHOR'},html_url:'PRIVATE-URL'
});
export async function projectViewFixture(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv=projectViewFlags){
  const f=await issueEditingFixture(t,env);f.repo.has_projects=true;f.repo.permissions.push=false;
  const data={project:{id:4,title:'Planning',description:'Board',repo_id:10,type:'repository',state:'open'},columns:[5,6,7].map(id=>({id,project_id:4,title:'Column '+id,color:'',default:id===5,sorting:id-5})),cards:new Map([[5,[viewCard(21,[7,8],[1,2],9),viewCard(22),viewCard(23,[8],[2],10)]],[6,[viewCard(24,[7],[1],10,true)]],[7,[]]]),before:undefined as undefined|((p:string,q:URLSearchParams)=>Response|void|Promise<Response|void>)};
  f.state.hook=async(p,_m,search)=>{const q=new URLSearchParams(search),r=await data.before?.(p,q);if(r)return r;if(f.state.denied)return;const page=Number(q.get('page')||1),slice=(rows:any[])=>Response.json(rows.slice((page-1)*20,page*20));if(p.endsWith('/projects/4'))return Response.json(data.project);if(p.endsWith('/projects/4/columns'))return slice(data.columns);const col=p.match(/\/columns\/(\d+)\/issues$/);if(col)return slice(data.cards.get(Number(col[1]))||[]);const item=p.match(/\/issues\/(\d+)$/);if(item){const row=[...data.cards.values()].flat().find(c=>c.number===Number(item[1]));if(row)return Response.json(row);}};
  return {...f,data,reads:()=>f.calls.filter(c=>c.path.includes('/projects/')||/\/issues\/\d+$/.test(c.path))};
}
