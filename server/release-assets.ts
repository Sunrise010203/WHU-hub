import { createHash } from 'node:crypto';
import type { ReleaseAsset, ReleaseAssetDirectory } from '../shared/release-assets';
import type { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';
import { MetadataContext, type MetadataAccess } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { ReleaseContext } from './releases';

const bad=()=>new PortalError(502,'INVALID_RELEASE_ASSET_RESPONSE','代码服务未返回完整有效的附件数据。');
const changed=()=>new PortalError(409,'RELEASE_ASSETS_CHANGED','版本、附件或访问状态已变化，请重新读取。');
const limit=()=>new PortalError(413,'RELEASE_ASSET_LIMIT','附件目录或下载内容超过门户容量上限。');
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function actor(i:Identity){requireManagementGrant(i,'write:user');return hash([i.user.id,i.user.login,i.accessToken,[...i.oauthScopes!].sort()]);}
type Asset=ReleaseAsset&{uuid:string};
function asset(raw:any):Asset{
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||!Number.isSafeInteger(raw.id)||raw.id<=0||!Number.isSafeInteger(raw.size)||raw.size<0||typeof raw.uuid!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(raw.uuid)||typeof raw.name!=='string'||!raw.name||Buffer.byteLength(raw.name)>255||Buffer.from(raw.name).toString('utf8')!==raw.name||/[\\/\x00-\x1f\x7f-\x9f]/.test(raw.name)||['.','..'].includes(raw.name)||typeof raw.created_at!=='string'||raw.created_at.length>100||Buffer.from(raw.created_at).toString('utf8')!==raw.created_at||/[\x00-\x1f\x7f-\x9f]/.test(raw.created_at)||!Number.isFinite(Date.parse(raw.created_at)))throw bad();
  return{id:raw.id,name:raw.name,size:raw.size,createdAt:raw.created_at,uuid:raw.uuid};
}
const publicAsset=({uuid:_,...a}:Asset):ReleaseAsset=>a;
async function context(adapter:GiteaAdapter,id:number,releaseId:number,access:MetadataAccess){
  const initial=await access(id),identityKey=actor(initial.identity);
  const checked:MetadataAccess=async repoId=>{const v=await access(repoId);if(actor(v.identity)!==identityKey)throw new PortalError(401,'SESSION_EXPIRED','登录身份或授权已变化，请重新登录。');if(!v.repo.permissions.read)throw missing();if(v.repo.releasesEnabled===false)throw new PortalError(422,'RELEASE_UNIT_DISABLED','项目未开启版本发布单元。');if(v.repo.releasesEnabled!==true||typeof v.repo.archived!=='boolean')throw bad();return v;};
  const c=await MetadataContext.open(adapter,id,checked,()=>{},false),releases=await ReleaseContext.open(adapter,id,checked,()=>{}),root=c.root+'/releases/'+releaseId;
  const json=async(p:string)=>{const {identity}=await c.refresh(),r=await adapter.request<Uint8Array>(p,identity,{},'bytes'),bytes=Buffer.from(r.data),text=bytes.toString('utf8');if(r.status!==200||!Buffer.from(text).equals(bytes))throw bad();try{return JSON.parse(text);}catch{throw bad();}};
  const releaseFields=(r:any)=>[r.id,r.name,r.body,r.draft,r.prerelease,r.tag_name,r.author?.id,r.author?.login];
  const snapshot=async()=>{
    await c.refresh();const release=await releases.detail(releaseId),raw=await json(root);
    if(hash(releaseFields(raw))!==hash([release.id,release.name,release.body,release.draft,release.prerelease,release.tag.name,release.author.id,release.author.login]))throw changed();
    if(!Array.isArray(raw.assets))throw bad();if(raw.assets.length>100)throw limit();const embedded=raw.assets.map(asset);
    const data=await json(root+'/assets');if(!Array.isArray(data))throw bad();if(data.length>100)throw limit();const rows:Asset[]=data.map(asset);
    if(new Set(rows.map(r=>r.id)).size!==rows.length||new Set(rows.map(r=>r.uuid)).size!==rows.length)throw bad();
    const ordered=(a:Asset[])=>[...a].sort((x,y)=>x.id-y.id);if(hash(ordered(rows))!==hash(ordered(embedded)))throw changed();
    for(const row of rows)if(hash(asset(await json(root+'/assets/'+row.id)))!==hash(row))throw changed();
    if(hash(releaseFields(await json(root)))!==hash(releaseFields(raw)))throw changed();await c.refresh();return{release,assets:rows};
  };
  const read=async(a:Asset)=>{if(a.size>1048576)throw limit();const {identity}=await c.refresh(),r=await adapter.request<Uint8Array>('/attachments/'+a.uuid,identity,{headers:{'Accept-Encoding':'identity'}},'bytes'),data=Buffer.from(r.data),length=r.headers.get('content-length');if(data.length>1048576)throw limit();if(r.status!==200||r.headers.has('content-range')||r.headers.has('content-encoding')&&r.headers.get('content-encoding')!=='identity'||length!==null&&(!/^(0|[1-9][0-9]*)$/.test(length)||Number(length)!==data.length)||data.length!==a.size)throw bad();return data;};
  return{snapshot,read,finish:()=>c.refresh()};
}
export async function readReleaseAssets(adapter:GiteaAdapter,id:number,releaseId:number,access:MetadataAccess):Promise<ReleaseAssetDirectory>{
  const c=await context(adapter,id,releaseId,access),before=await c.snapshot(),after=await c.snapshot();if(hash(before)!==hash(after))throw changed();await c.finish();return{items:after.assets.map(publicAsset),complete:true,nonAtomic:true};
}
export async function downloadReleaseAsset(adapter:GiteaAdapter,id:number,releaseId:number,assetId:number,access:MetadataAccess){
  const c=await context(adapter,id,releaseId,access),before=await c.snapshot(),a=before.assets.find(a=>a.id===assetId);if(!a)throw missing();const first=await c.read(a),middle=await c.snapshot();if(hash(before)!==hash(middle))throw changed();const bytes=await c.read(a),after=await c.snapshot();if(!first.equals(bytes)||hash(before)!==hash(after))throw changed();await c.finish();return{asset:publicAsset(a),bytes,sha256:createHash('sha256').update(bytes).digest('hex')};
}
