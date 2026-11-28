import { createHash } from 'node:crypto';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import { parseTemplateCandidate } from './issue-template-candidate';
import type { Identity } from './domain';

export const projectionFlags = { WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_SOURCES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_PRESENTATION_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true', WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED: 'true' };
const objectSha = (kind: string, bytes: Buffer) => createHash('sha1').update(`${kind} ${bytes.length}\0`).update(bytes).digest('hex');
function snapshot(files: Record<string, string | Buffer>, modes: Record<string, string> = {}) {
  const entries: any[] = [], blobs = new Map<string, any>(), dirs = new Set(['']);
  for (const [path, source] of Object.entries(files)) {
    const bytes = Buffer.from(source), hash = objectSha('blob', bytes);
    entries.push({ path, type: modes[path] === '160000' ? 'commit' : 'blob', mode: modes[path] || '100644', sha: hash, size: bytes.length });
    blobs.set(hash, { sha: hash, encoding: 'base64', content: bytes.toString('base64'), size: bytes.length });
    const parts = path.split('/'); for (let n = 1; n < parts.length; n++) dirs.add(parts.slice(0, n).join('/'));
  }
  let root = '';
  for (const dir of [...dirs].sort((a, b) => b.split('/').length - a.split('/').length || b.length - a.length)) {
    const children = entries.filter(e => e.path.slice(0, e.path.lastIndexOf('/') + 1) === (dir ? dir + '/' : ''));
    children.sort((a, b) => Buffer.compare(Buffer.from(a.path.split('/').pop() + (a.type === 'tree' ? '/' : '')), Buffer.from(b.path.split('/').pop() + (b.type === 'tree' ? '/' : ''))));
    const hash = objectSha('tree', Buffer.concat(children.map(e => Buffer.concat([Buffer.from(e.mode.replace(/^0/, '') + ' ' + e.path.split('/').pop() + '\0'), Buffer.from(e.sha, 'hex')]))));
    if (dir) entries.push({ path: dir, type: 'tree', mode: '040000', sha: hash, size: 0 }); else root = hash;
  }
  return { entries, blobs, root };
}

export async function projectionFixture(t: { after(fn: () => Promise<void>): void }, enabled = true) {
 const f = await issueEditingFixture(t, { ...projectionFlags, WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED: String(enabled) }); f.repo.default_branch = 'main';
 const identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-editing-token', oauthScopes: [...OAUTH_SCOPES] };
 const files: Record<string,string> = { 'ISSUE_TEMPLATE.md': 'Plain legacy body', '.gitea/ISSUE_TEMPLATE.md': 'Second plain body', 'ISSUE_TEMPLATE.yaml': 'broken: [', '.gitea/ISSUE_TEMPLATE/bug.md': 'Directory body', '.gitea/ISSUE_TEMPLATE/notes.txt': 'Ignored source' };
 const row = (file_name:string,content:string):any => ({ file_name, name: file_name.split('/').pop(), about: content.slice(0,80), title:'',labels:null,assignees:null,ref:'refs/heads/',content,body:null });
 const state = { head: 'a'.repeat(40), parent: '9'.repeat(40), projections: new Map<string,any>(), projectionCalls:0, parseCalls:0, postIssues:0, lastIssue: undefined as any, hook: undefined as undefined | ((p:string,body:any)=>Response|void), afterProjection: undefined as undefined | (()=>void), afterParse: undefined as undefined | (()=>void) };
 const nativeRows = () => Object.keys(files).filter(p=>p.endsWith('/bug.md')).map(p=>row(p,files[p]));
 f.state.hook = async (p,method) => {
  const request=f.calls[f.calls.length-1], custom=state.hook?.(p,request.body); if(custom)return custom;
  const tree=snapshot(files);
  if(p.endsWith('/branches/main'))return Response.json({name:'main',commit:{id:state.head}});
  if(p.includes('/git/commits/'))return Response.json({sha:state.head,commit:{tree:{sha:tree.root}},parents:[{sha:state.parent}]});
  if(p.includes('/git/trees/'))return Response.json({sha:tree.root,tree:tree.entries,truncated:false,total_count:tree.entries.length});
  if(p.includes('/git/blobs/'))return Response.json(tree.blobs.get(p.split('/').pop()!));
  if(p.includes('/contents/')){const path=decodeURIComponent(p.split('/contents/')[1]),source=files[path];if(source!==undefined)return Response.json({path,type:'file',encoding:'base64',content:Buffer.from(source).toString('base64'),size:Buffer.byteLength(source),sha:objectSha('blob',Buffer.from(source))});}
  if(p.endsWith('/issue_templates'))return Response.json(nativeRows());
  if(p.endsWith('/issue_templates/projection')) {
   state.projectionCalls++;const body=request.body;
   const rows=body.paths.map((name:string)=>({file_name:name,blob_sha:objectSha('blob',Buffer.from(files[name])),status:name.endsWith('.txt')?'ignored':name.endsWith('.yaml')?'invalid':'valid',template:name.endsWith('.txt')||name.endsWith('.yaml')?null:row(name,files[name]),...state.projections.get(name)}));
   const result={contract:'template-projection-v1',default_branch:'main',commit_sha:state.head,rows};state.afterProjection?.();return Response.json(result);
  }
  if(p.endsWith('/issue_templates/parse')) {
   state.parseCalls++;const {file_name,source}=request.body;let template:any;
   if(file_name.endsWith('.md')&&!source.startsWith('---\n'))template=row(file_name,source);
   else if(state.projections.get(file_name)?.template)template=state.projections.get(file_name).template;
   else { const value=parseTemplateCandidate(file_name,source,true); if(value.kind!=='template')throw Error('Fixture only parses templates');const v=value.template;template={file_name,name:v.name,about:v.about,title:v.title,labels:v.labels.length?v.labels:null,assignees:v.assignees.length?v.assignees:null,ref:v.ref,content:v.content,body:null}; }
   state.afterParse?.();return Response.json({file_name,blob_sha:'',status:'valid',template});
  }
  if(method==='POST'&&p.endsWith('/issues')){state.postIssues++;state.lastIssue={id:44,number:3,title:request.body.title,body:request.body.body,state:'open',pull_request:null,is_locked:false,user:{id:2,login:'member'},repository:{id:10,owner:'owner',name:'target'},labels:[],assignee:null,assignees:null,milestone:null,ref:'',assets:[],projects:null};return Response.json(state.lastIssue,{status:201});}
  if(p.includes('/issues/')&&p.endsWith('/3'))return Response.json(state.lastIssue);
 };
 const adapter=new GiteaAdapter({giteaUrl:'http://localhost',clientId:'',clientSecret:'',portalOrigin:'http://localhost:4180'},f.fetcher);
 const c=await MetadataContext.open(adapter,10,async id=>({identity,repo:await adapter.repo(identity,id)}),()=>{},false,{templateProjection:enabled});
 return {...f,c,identity,files,projection:state,row,snapshot:()=>snapshot(files)};
}
