import { createHash } from 'node:crypto';
import { validCodeSearchFolder, type CodeSearchResult, type CodeSearchTarget } from '../shared/code-search';
import { PortalError,type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { MetadataContext,type MetadataAccess } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { codeTextLines, type SnapshotIdentity } from './code-snapshot-index';
import type { CodeIndexWorker } from './code-snapshot-index-worker';

const invalid=()=>new PortalError(400,'INVALID_CODE_SEARCH','请提供有效的文本关键词和固定提交检索范围。');
const bad=()=>new PortalError(502,'INVALID_CODE_SEARCH_RESPONSE','代码服务未返回完整有效的固定提交、目录或文件。');
const limit=()=>new PortalError(413,'CODE_SEARCH_LIMIT','完整代码检索超过容量限制，不会截断或跳过大文件。');
const changed=()=>new PortalError(409,'CODE_SEARCH_CHANGED','固定提交目录或项目身份已变化，请重新读取。');
const session=()=>new PortalError(401,'SESSION_EXPIRED','登录身份或授权已变化，请重新登录。');
const sha=(v:unknown)=>{if(typeof v!=='string'||!/^[a-f0-9]{40}$/.test(v))throw bad();return v;};
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function actor(i:Identity) {
  requireManagementGrant(i,'write:user');
  if(!Number.isSafeInteger(i.user.id)||i.user.id<=0||typeof i.user.login!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(i.user.login)||typeof i.accessToken!=='string'||!i.accessToken)throw session();
  return hash([i.user.id,i.user.login,i.accessToken,[...i.oauthScopes!].sort()]);
}
export function codeSearchQuery(raw:unknown) {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw invalid();const v=raw as Record<string,unknown>;
  if(Object.keys(v).some(k=>!['q','targets','folder'].includes(k))||typeof v.q!=='string'||!v.q.trim()||Buffer.byteLength(v.q)>200||Buffer.from(v.q).toString('utf8')!==v.q||/[\x00-\x1f\x7f-\x9f]/.test(v.q)||typeof v.targets!=='string')throw invalid();
  const targets:CodeSearchTarget[]=[],rows=v.targets.split(',');if(!rows.length||rows.length>5)throw invalid();
  for(const row of rows){const m=row.match(/^([1-9]\d*):([a-f0-9]{40})$/);if(!m||!Number.isSafeInteger(Number(m[1]))||targets.some(t=>t.repositoryId===Number(m[1])))throw invalid();targets.push({repositoryId:Number(m[1]),commitSha:m[2]});}
  const folder = v.folder;
  if (folder !== undefined && (targets.length !== 1 || typeof folder !== 'string' || !validCodeSearchFolder(folder))) throw invalid();
  return {q:v.q,targets, ...(typeof folder === 'string' && { folder })};
}
type Entry={path:string;sha:string;mode:string;type:'tree'|'blob'|'commit';size?:number};
function manifest(raw:any,treeSha:string,maxEntries=999):Entry[] {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.sha!==treeSha||!Array.isArray(raw.tree))throw bad();
  if(raw.truncated!==false||!Number.isSafeInteger(raw.total_count)||raw.total_count!==raw.tree.length||raw.tree.length>maxEntries)throw limit();
  const result:Entry[]=raw.tree.map((e:any)=>{
    if(!e||typeof e!=='object'||Array.isArray(e)||!(e.type==='tree'?['040000','40000']:e.type==='blob'?['100644','100755','120000']:e.type==='commit'?['160000']:[]).includes(e.mode))throw bad();
    if(typeof e.path!=='string'||!e.path||Buffer.byteLength(e.path)>2048||Buffer.from(e.path).toString('utf8')!==e.path||/[\\\x00-\x1f\x7f-\x9f]/.test(e.path)||e.path.startsWith('/')||e.path.split('/').some((p:string)=>!p||p==='.'||p==='..'))throw bad();
    if(e.size!==undefined&&(!Number.isSafeInteger(e.size)||e.size<0)||e.type==='blob'&&e.size===undefined)throw bad();
    return {path:e.path,sha:sha(e.sha),mode:e.mode==='40000'?'040000':e.mode,type:e.type,...(e.size===undefined?{}:{size:e.size})};
  });
  const paths=new Map(result.map(e=>[e.path,e]));if(paths.size!==result.length)throw bad();
  for(const e of result){const parts=e.path.split('/');for(let i=1;i<parts.length;i++)if(paths.get(parts.slice(0,i).join('/'))?.type!=='tree')throw bad();}
  return result.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
function bytes(raw:any,e:Entry):Buffer {
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.sha!==e.sha||raw.encoding!=='base64'||typeof raw.content!=='string'||raw.size!==e.size)throw bad();
  const value=Buffer.from(raw.content,'base64');if(value.length>65536)throw limit();
  if(value.length!==e.size||value.toString('base64')!==raw.content||createHash('sha1').update('blob '+value.length+'\0').update(value).digest('hex')!==e.sha)throw bad();return value;
}
export async function searchCode(adapter:GiteaAdapter,query:ReturnType<typeof codeSearchQuery>,current:()=>Promise<Identity>,access:MetadataAccess,nativeCandidates=false,index?:CodeIndexWorker):Promise<CodeSearchResult> {
  const initial=await current(),key=actor(initial),contexts:MetadataContext[]=[],repoViews=new Map<number,CodeSearchResult['files'][number]['repository']>();
  const refresh=async()=>{if(actor(initial)!==key||actor(await current())!==key)throw session();};
  const authority=async(c:MetadataContext)=>{await refresh();const {identity,repo}=await c.refresh();if(actor(c.identity)!==key||actor(identity)!==key)throw session();if(typeof repo.archived!=='boolean')throw bad();return repo;};
  for(const target of query.targets){const c=await MetadataContext.open(adapter,target.repositoryId,access,()=>{},false),r=await authority(c);contexts.push(c);repoViews.set(c.id,{id:r.id,owner:r.owner,name:r.name});}
  const read=async(c:MetadataContext,suffix:string)=>{
    await authority(c);
    const r=await adapter.request<Uint8Array>(c.root+suffix,c.identity,{},'bytes').catch(error=>{
      if(error instanceof PortalError && error.upstreamStatus===413)throw limit();
      throw error;
    });
    await authority(c);
    if(r.status!==200||!(r.data instanceof Uint8Array))throw bad();if(r.data.length>1048576)throw limit();const value=Buffer.from(r.data),text=value.toString('utf8');if(!Buffer.from(text).equals(value))throw bad();try{return JSON.parse(text);}catch{throw bad();}
  };
  function appendMatches(result: CodeSearchResult, c: MetadataContext, commitSha: string, entry: Entry, value: Buffer) {
    const lines = codeTextLines(value);
    if (!lines) {
      result.binaryFiles++;
      return;
    }
    result.textFiles++;
    const matches = lines.flatMap((text,i) => text.includes(query.q) ? [{line:i+1,text}] : []);
    if (matches.length) result.files.push({ repository: repoViews.get(c.id)!, commitSha, blobSha: entry.sha, path: entry.path, matches });
    if (Buffer.byteLength(JSON.stringify(result)) > 262144) throw limit();
  }
  async function fixedTree(c: MetadataContext, commitSha: string) {
    const commit = await read(c, '/git/commits/' + commitSha);
    if (!commit || commit.sha !== commitSha) throw bad();
    return sha(commit.commit?.tree?.sha);
  }
  async function searchIndex(worker: CodeIndexWorker) {
    const result: CodeSearchResult = { targets:query.targets, files:[], coverage:'snapshot-index', scannedFiles:0,
      textFiles:0, binaryFiles:0, scannedBytes:0, excluded:{symlinks:0,submodules:0}, complete:true, nonAtomic:true };
    const scopes: Array<{context:MetadataContext; identity:SnapshotIdentity}> = [];
    for (const [position, context] of contexts.entries()) {
      const commitSha = query.targets[position].commitSha;
      const repo = await authority(context);
      const treeSha = await fixedTree(context, commitSha);
      scopes.push({context, identity:{repositoryId:context.id, ownerId:repo.ownerId!, commitSha, treeSha}});
    }
    for (const {context, identity} of scopes) {
      let indexed = await worker.lookup(identity, query.q);
      if (!indexed) {
        await worker.index(identity, async () => {
          const repo = await authority(context);
          const material = await adapter.readCodeSearchSnapshot(context.identity, repo, identity.commitSha);
          await authority(context);
          if (material.status !== 200 || !(material.data instanceof Uint8Array)) throw bad();
          return material.data;
        });
        indexed = await worker.lookup(identity, query.q);
        if (!indexed) throw changed();
      }
      const { snapshot, matches } = indexed;
      result.scannedFiles += snapshot.files;
      result.scannedBytes += snapshot.bytes;
      result.textFiles += snapshot.text_files;
      result.binaryFiles += snapshot.files - snapshot.text_files;
      result.excluded.symlinks += snapshot.symlinks;
      result.excluded.submodules += snapshot.submodules;
      const files = new Map<string, CodeSearchResult['files'][number]>();
      for (const match of matches) {
        let file = files.get(match.path);
        if (!file) {
          file = { repository:repoViews.get(context.id)!, commitSha:identity.commitSha, blobSha:match.blob_sha, path:match.path, matches:[] };
          files.set(match.path, file);
        }
        file.matches.push({line:match.line,text:match.text});
      }
      result.files.push(...files.values());
      if (Buffer.byteLength(JSON.stringify(result)) > 262144) throw limit();
    }
    for (const {context, identity} of scopes) if (await fixedTree(context, identity.commitSha) !== identity.treeSha) throw changed();
    for (const context of contexts) await authority(context);
    await refresh();
    return result;
  }
  if (index && !query.folder) {
    try { return await searchIndex(index); }
    catch (error) {
      if (!(error instanceof PortalError) || !(error.status === 413 || error.upstreamStatus === 413 ||
          error.code === 'CODE_INDEX_BUSY' || error.code === 'UPSTREAM_BUSY')) throw error;
      // A retained full snapshot is optional for requests outside the indexing budget.
    }
  }
  if (nativeCandidates) {
    const params = new URLSearchParams({ q: query.q, ...(query.folder && { folder: query.folder }) });
    const candidates = async (c: MetadataContext, commitSha: string): Promise<string[]> => {
      const response = await read(c, '/git/search-candidates/' + commitSha + '?' + params);
      if (!response || response.repository_id !== c.id || response.commit_sha !== commitSha ||
          response.folder !== (query.folder ?? '') || response.complete !== true ||
          !Array.isArray(response.paths) || response.paths.length > 160) throw bad();
      const paths: string[] = [];
      for (const path of response.paths) {
        if (typeof path !== 'string' || !path || Buffer.byteLength(path) > 2048 || Buffer.from(path).toString('utf8') !== path ||
            /[\\\x00-\x1f\x7f-\x9f]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..') ||
            (query.folder && !path.startsWith(query.folder + '/'))) throw bad();
        paths.push(path);
      }
      if (new Set(paths).size !== paths.length) throw bad();
      return paths.sort();
    };
    const result: CodeSearchResult = { targets:query.targets, ...(query.folder && {folder:query.folder}), files:[], coverage:'native-candidates',
      scannedFiles:0, textFiles:0, binaryFiles:0, scannedBytes:0, excluded:{symlinks:0,submodules:0}, complete:true, nonAtomic:true };
    const scopes = [];
    for (const [index, c] of contexts.entries()) {
      const commitSha = query.targets[index].commitSha;
      const paths = await candidates(c, commitSha);
      result.scannedFiles += paths.length;
      if (result.scannedFiles > 160) throw limit();
      scopes.push({ c, commitSha, paths });
    }
    for (const { c, commitSha, paths } of scopes) {
      for (const path of paths) {
        const raw = await read(c, '/contents/' + path.split('/').map(encodeURIComponent).join('/') + '?ref=' + commitSha);
        if (!raw || raw.path !== path || raw.type !== 'file' || !['100644', '100755'].includes(raw.mode) ||
            !Number.isSafeInteger(raw.size) || raw.size < 0) throw bad();
        const entry: Entry = { path, sha:sha(raw.sha), mode:raw.mode, type:'blob', size:raw.size };
        result.scannedBytes += raw.size;
        if (result.scannedBytes > 2097152) throw limit();
        appendMatches(result, c, commitSha, entry, bytes(raw, entry));
      }
      if (hash(paths) !== hash(await candidates(c, commitSha))) throw changed();
    }
    for (const c of contexts) await authority(c);
    await refresh();
    if (Buffer.byteLength(JSON.stringify(result)) > 262144) throw limit();
    return result;
  }
  const treePage = (c: MetadataContext, treeSha: string, recursive: boolean, page: number) =>
    read(c, '/git/trees/' + treeSha + '?recursive=' + recursive + '&per_page=1000&page=' + page);
  async function readDirectory(c: MetadataContext, treeSha: string, pageBudget: { remaining: number }) {
    const first = await treePage(c, treeSha, false, 1);
    if (first?.truncated !== true) return manifest(first, treeSha, 8000);
    if (first.sha !== treeSha || first.page !== 1 || !Array.isArray(first.tree) ||
        !Number.isSafeInteger(first.total_count) || first.tree.length < 1 || first.tree.length > 1000 ||
        first.total_count <= first.tree.length) throw bad();
    const pageSize = first.tree.length, pages = Math.ceil(first.total_count / pageSize);
    const extraPages = pages - 1;
    if (first.total_count > 8000 || extraPages > pageBudget.remaining) throw limit();
    pageBudget.remaining -= extraPages;
    const entries = [...first.tree];
    for (let page = 2; page <= pages; page++) {
      const next = await treePage(c, treeSha, false, page);
      if (next?.sha !== treeSha || next.page !== page || next.total_count !== first.total_count ||
          next.truncated !== (page < pages) || !Array.isArray(next.tree) ||
          next.tree.length !== Math.min(pageSize, first.total_count - entries.length)) throw changed();
      entries.push(...next.tree);
    }
    return manifest({ sha: treeSha, total_count: first.total_count, truncated: false, tree: entries }, treeSha, 8000);
  }
  async function catalog() {
    const result: Array<{ c: MetadataContext; commitSha: string; treeSha: string; trail: string[]; entries: Entry[] }> = [];
    const pageBudget = { remaining: 15 };
    for (let index = 0; index < contexts.length; index++) {
      const c = contexts[index], commitSha = query.targets[index].commitSha;
      let treeSha = await fixedTree(c, commitSha);
      const trail = [treeSha];
      if (query.folder) {
        for (const component of query.folder.split('/')) {
          const siblings = await readDirectory(c, treeSha, pageBudget);
          if (siblings.some(entry => entry.path.includes('/'))) throw bad();
          const directory = siblings.find(entry => entry.path === component && entry.type === 'tree');
          if (!directory) throw new PortalError(404, 'CODE_SEARCH_FOLDER_NOT_FOUND', '这个提交没有所选目录。');
          treeSha = directory.sha;
          if (trail.includes(treeSha)) throw bad();
          trail.push(treeSha);
        }
      }
      const entries = manifest(await treePage(c, treeSha, true, 1), treeSha);
      if (query.folder) for (const entry of entries) {
        entry.path = query.folder + '/' + entry.path;
        if (Buffer.byteLength(entry.path) > 2048) throw bad();
      }
      result.push({ c, commitSha, treeSha, trail, entries });
    }
    return result;
  }
  const first=await catalog(),regular=(e:Entry)=>e.type==='blob'&&e.mode!=='120000';
  const selected=first.flatMap(s=>s.entries.filter(regular).map(e=>({s,e}))),scannedBytes=selected.reduce((n,{e})=>n+e.size!,0);
  if(selected.length>100||selected.some(({e})=>e.size!>65536)||scannedBytes>1048576)throw limit();
  const result:CodeSearchResult={targets:query.targets,...(query.folder && {folder:query.folder}),files:[],scannedFiles:selected.length,textFiles:0,binaryFiles:0,scannedBytes,excluded:{symlinks:first.reduce((n,s)=>n+s.entries.filter(e=>e.mode==='120000').length,0),submodules:first.reduce((n,s)=>n+s.entries.filter(e=>e.type==='commit').length,0)},complete:true,nonAtomic:true};
  for(const {s,e} of selected){
    appendMatches(result,s.c,s.commitSha,e,bytes(await read(s.c,'/git/blobs/'+e.sha),e));
  }
  const last=await catalog(),digest=(rows:typeof first)=>hash(rows.map(({c,commitSha,treeSha,trail,entries})=>[c.id,commitSha,treeSha,trail,entries]));if(digest(first)!==digest(last))throw changed();
  for(const c of contexts)await authority(c);await refresh();if(Buffer.byteLength(JSON.stringify(result))>262144)throw limit();return result;
}
