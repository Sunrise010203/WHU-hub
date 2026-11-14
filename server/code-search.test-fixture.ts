import { createHash } from 'node:crypto';
import { issueEditingFixture } from './issue-editing.test-fixture';
export const codeCommit='a'.repeat(40),codeTree='b'.repeat(40),secondCodeCommit='c'.repeat(40);
export const blobHash=(bytes:Buffer)=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
export async function codeSearchFixture(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={WEB_CODE_SEARCH_ENABLED:'true'}) {
  const f=await issueEditingFixture(t,env), files=new Map<string,Buffer>(),trees=new Map<number,any[]>(),commits=new Map([[10,codeCommit],[11,secondCodeCommit]]);
  const second={...structuredClone(f.repo),id:11,name:'second'};f.repo.permissions.push=false;
  const add=(id:number,path:string,body:string|Buffer,mode='100644')=>{const bytes=typeof body==='string'?Buffer.from(body):body,sha=blobHash(bytes);files.set(sha,bytes);trees.get(id)!.push({path,sha,mode,type:'blob',size:bytes.length});return sha;};
  trees.set(10,[{path:'src',sha:codeTree,mode:'040000',type:'tree'}]);trees.set(11,[]);
  add(10,'src/a.ts','\ufeffneedle 中文\r\n\r\nneedle needle\r\nlast');add(10,'needle-name.txt','no matching content\n');add(10,'empty.txt','');add(10,'binary.bin',Buffer.from([0,110,101,101,100,108,101]));add(11,'file.txt','needle β\nNEEDLE\n');
  const state={resourceReads:0,hook:undefined as undefined|((p:string,query:string)=>Response|void|Promise<Response|void>),denied:new Set<number>()};
  f.state.hook=async(p,m,q)=>{
    if(m!=='GET')return;
    const id=p==='/api/v1/repositories/11'?11:p.startsWith('/api/v1/repos/owner/second/')?11:10;
    if((p.startsWith('/api/v1/repos/')||p.startsWith('/api/v1/repositories/'))&&state.denied.has(id))return new Response(null,{status:404});
    if(p==='/api/v1/repositories/11')return Response.json(second);
    if(!p.includes('/git/'))return;
    state.resourceReads++;const overridden=await state.hook?.(p,q);if(overridden)return overridden;
    if(p.includes('/git/commits/'))return Response.json({sha:commits.get(id),commit:{tree:{sha:codeTree}}});
    if(p.includes('/git/trees/'))return Response.json({sha:codeTree,tree:trees.get(id),truncated:false,total_count:trees.get(id)!.length});
    if(p.includes('/git/blobs/')){const sha=p.split('/').pop()!,bytes=files.get(sha);if(!bytes)return new Response(null,{status:404});return Response.json({sha,encoding:'base64',size:bytes.length,content:bytes.toString('base64')});}
  };
  const query='q=needle&targets=10:'+codeCommit+',11:'+secondCodeCommit;
  const read=(q=query,method:'GET'|'HEAD'='GET')=>f.app.inject({method,url:'/api/portal/v1/search/code?'+q,headers:f.headers});
  return {...f,files,trees,commits,second,add,code:state,read,query};
}
