import { createHash } from 'node:crypto';
import type { ReleaseAsset, ReleaseAssetDirectory, ReleaseAssetRenameManagement, ReleaseAssetUploadManagement, ReleaseAssetUploadResult, ReleaseAssetDeleteManagement, ReleaseAssetDeleteResult } from '../shared/release-assets';
import type { GiteaAdapter } from './gitea';
import { missing, PortalError, type Identity } from './domain';
import { MetadataContext, type MetadataAccess, type MetadataAudit } from './issue-metadata';
import { requireManagementGrant } from './management-auth';
import { ReleaseContext, releaseInput, releaseInvalid } from './releases';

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
async function context(adapter:GiteaAdapter,id:number,releaseId:number,access:MetadataAccess,write=false){
  const initial=await access(id),identityKey=actor(initial.identity);
  const checked:MetadataAccess=async repoId=>{const v=await access(repoId);if(actor(v.identity)!==identityKey)throw new PortalError(401,'SESSION_EXPIRED','登录身份或授权已变化，请重新登录。');if(!v.repo.permissions.read)throw missing();if(v.repo.releasesEnabled===false)throw new PortalError(422,'RELEASE_UNIT_DISABLED','项目未开启版本发布单元。');if(v.repo.releasesEnabled!==true||typeof v.repo.archived!=='boolean')throw bad();if(write){if(!v.repo.permissions.write)throw new PortalError(403,'INSUFFICIENT_PERMISSION','此操作需要项目写入权限。');if(v.repo.archived)throw new PortalError(409,'REPO_ARCHIVED','归档项目不允许修改版本附件。');}return v;};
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
  return{snapshot,read,root,identity:c.identity,identityKey,actorId:initial.identity.user.id,finish:()=>c.refresh()};
}
export async function readReleaseAssets(adapter:GiteaAdapter,id:number,releaseId:number,access:MetadataAccess):Promise<ReleaseAssetDirectory>{
  const c=await context(adapter,id,releaseId,access),before=await c.snapshot(),after=await c.snapshot();if(hash(before)!==hash(after))throw changed();await c.finish();return{items:after.assets.map(publicAsset),complete:true,nonAtomic:true};
}
export async function downloadReleaseAsset(adapter:GiteaAdapter,id:number,releaseId:number,assetId:number,access:MetadataAccess){
  const c=await context(adapter,id,releaseId,access),before=await c.snapshot(),a=before.assets.find(a=>a.id===assetId);if(!a)throw missing();const first=await c.read(a),middle=await c.snapshot();if(hash(before)!==hash(middle))throw changed();const bytes=await c.read(a),after=await c.snapshot();if(!first.equals(bytes)||hash(before)!==hash(after))throw changed();await c.finish();return{asset:publicAsset(a),bytes,sha256:createHash('sha256').update(bytes).digest('hex')};
}
export async function releaseAssetRenameManagement(adapter:GiteaAdapter,id:number,releaseId:number,assetId:number,access:MetadataAccess):Promise<ReleaseAssetRenameManagement>{
  const c=await context(adapter,id,releaseId,access,true),before=await c.snapshot(),after=await c.snapshot();if(hash(before)!==hash(after))throw changed();const a=after.assets.find(a=>a.id===assetId);if(!a)throw missing();await c.finish();return{asset:publicAsset(a),revision:hash([c.identityKey,after]),nonAtomic:true};
}
export async function renameReleaseAsset(adapter:GiteaAdapter,id:number,releaseId:number,assetId:number,access:MetadataAccess,audit:MetadataAudit,raw:unknown):Promise<ReleaseAssetRenameManagement>{
  const v=releaseInput(raw,['expectedRevision','confirm','nonAtomic','name']);if(typeof v.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(v.expectedRevision)||v.confirm!==true||v.nonAtomic!==true||typeof v.name!=='string'||!v.name||v.name!==v.name.trim()||Buffer.byteLength(v.name)>255||Buffer.from(v.name).toString('utf8')!==v.name||/[\\/\x00-\x1f\x7f-\x9f]/.test(v.name)||['.','..'].includes(v.name))throw releaseInvalid();
  const c=await context(adapter,id,releaseId,access,true),before=await c.snapshot();if(hash([c.identityKey,before])!==v.expectedRevision)throw changed();const old=before.assets.find(a=>a.id===assetId);if(!old)throw missing();if(old.name===v.name)throw new PortalError(409,'RELEASE_ASSET_NO_CHANGE','附件已使用此名称，没有派发操作。');if(before.assets.some(a=>a.id!==assetId&&a.name===v.name))throw new PortalError(409,'RELEASE_ASSET_NAME_CONFLICT','当前版本已有精确同名附件，请先核对。');
  const middle=await c.snapshot();if(hash(before)!==hash(middle))throw changed();await c.finish();
  try{
    const r=await adapter.request<any>(c.root+'/assets/'+assetId,c.identity,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:v.name})}),expected={...old,name:v.name};if(r.status!==201||hash(asset(r.data))!==hash(expected))throw bad();
    const after=await c.snapshot();if(hash(after)!==hash({...before,assets:before.assets.map(a=>a.id===assetId?expected:a)}))throw bad();await c.finish();audit('release_assets.renamed',id,c.actorId,`${releaseId}:${assetId}:non-atomic`);return{asset:publicAsset(expected),revision:hash([c.identityKey,after]),nonAtomic:true};
  }catch{throw new PortalError(503,'RELEASE_ASSET_WRITE_UNCERTAIN','附件可能已更名，请在仍获授权时只读人工核对，不要自动重发、反向更名或补偿。');}
}

export async function releaseAssetUploadManagement(adapter:GiteaAdapter,id:number,releaseId:number,access:MetadataAccess):Promise<ReleaseAssetUploadManagement>{
  const c=await context(adapter,id,releaseId,access,true),before=await c.snapshot(),after=await c.snapshot();if(hash(before)!==hash(after))throw changed();await c.finish();return{items:after.assets.map(publicAsset),complete:true,revision:hash([c.identityKey,after]),maxBytes:1048576,nonAtomic:true};
}

export async function releaseAssetDeleteManagement(adapter:GiteaAdapter,id:number,releaseId:number,assetId:number,access:MetadataAccess):Promise<ReleaseAssetDeleteManagement>{
  const c=await context(adapter,id,releaseId,access,true),before=await c.snapshot(),after=await c.snapshot();if(hash(before)!==hash(after))throw changed();const a=after.assets.find(a=>a.id===assetId);if(!a)throw missing();await c.finish();return{asset:publicAsset(a),revision:hash([c.identityKey,'delete',id,releaseId,assetId,after]),nonAtomic:true,irreversible:true};
}
export async function deleteReleaseAsset(adapter:GiteaAdapter,id:number,releaseId:number,assetId:number,access:MetadataAccess,audit:MetadataAudit,raw:unknown):Promise<ReleaseAssetDeleteResult>{
  const v=releaseInput(raw,['expectedRevision','confirm','nonAtomic','irreversible']);if(typeof v.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(v.expectedRevision)||v.confirm!==true||v.nonAtomic!==true||v.irreversible!==true)throw releaseInvalid();
  const c=await context(adapter,id,releaseId,access,true),before=await c.snapshot();if(hash([c.identityKey,'delete',id,releaseId,assetId,before])!==v.expectedRevision)throw changed();if(!before.assets.some(a=>a.id===assetId))throw missing();
  const middle=await c.snapshot();if(hash(before)!==hash(middle))throw changed();await c.finish();
  try{
    const r=await adapter.request<unknown>(c.root+'/assets/'+assetId,c.identity,{method:'DELETE'});if(r.status!==204||r.data!==null)throw bad();
    const after=await c.snapshot();if(hash(after)!==hash({...before,assets:before.assets.filter(a=>a.id!==assetId)}))throw bad();await c.finish();audit('release_assets.deleted',id,c.actorId,`${releaseId}:${assetId}:non-atomic`);return{deleted:true,releaseId,assetId,nonAtomic:true,irreversible:true};
  }catch{throw new PortalError(503,'RELEASE_ASSET_DELETE_UNCERTAIN','附件可能已删除，请在仍获授权时只读人工核对；不要自动重发、重新上传或补偿。');}
}
export async function uploadReleaseAsset(adapter:GiteaAdapter,id:number,releaseId:number,access:MetadataAccess,audit:MetadataAudit,raw:unknown):Promise<ReleaseAssetUploadResult>{
  const v=releaseInput(raw,['expectedRevision','confirm','nonAtomic','name','contentBase64']);if(typeof v.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(v.expectedRevision)||v.confirm!==true||v.nonAtomic!==true||typeof v.name!=='string'||!v.name||v.name!==v.name.trim()||Buffer.byteLength(v.name)>255||Buffer.from(v.name).toString('utf8')!==v.name||/[\\/\x00-\x1f\x7f-\x9f]/.test(v.name)||['.','..'].includes(v.name)||typeof v.contentBase64!=='string')throw releaseInvalid();
  if(v.contentBase64.length>1398104)throw limit();const bytes=Buffer.from(v.contentBase64,'base64');if(bytes.length>1048576)throw limit();if(bytes.toString('base64')!==v.contentBase64)throw releaseInvalid();
  const c=await context(adapter,id,releaseId,access,true),before=await c.snapshot();if(hash([c.identityKey,before])!==v.expectedRevision)throw changed();if(before.assets.length>=100)throw limit();if(before.assets.some(a=>a.name===v.name))throw new PortalError(409,'RELEASE_ASSET_NAME_CONFLICT','当前版本已有精确同名附件，请先核对。');
  const middle=await c.snapshot();if(hash(before)!==hash(middle))throw changed();await c.finish();const form=new FormData();form.append('attachment',new Blob([bytes],{type:'application/octet-stream'}),'portal-upload.bin');
  try{
    const r=await adapter.request<any>(c.root+'/assets?name='+encodeURIComponent(v.name),c.identity,{method:'POST',body:form});if(r.status!==201)throw bad();const created=asset(r.data);if(created.name!==v.name||created.size!==bytes.length||before.assets.some(a=>a.id===created.id||a.uuid===created.uuid))throw bad();
    const after=await c.snapshot();if(after.assets.length!==before.assets.length+1||hash(after.release)!==hash(before.release)||hash(after.assets.filter(a=>a.id!==created.id))!==hash(before.assets)||hash(after.assets.find(a=>a.id===created.id))!==hash(created))throw bad();
    const first=await c.read(created),between=await c.snapshot();if(!first.equals(bytes)||hash(between)!==hash(after))throw bad();const second=await c.read(created),last=await c.snapshot();if(!second.equals(bytes)||hash(last)!==hash(after))throw bad();await c.finish();audit('release_assets.uploaded',id,c.actorId,`${releaseId}:${created.id}:non-atomic`);return{asset:publicAsset(created),sha256:createHash('sha256').update(bytes).digest('hex'),revision:hash([c.identityKey,last]),nonAtomic:true};
  }catch{throw new PortalError(503,'RELEASE_ASSET_UPLOAD_UNCERTAIN','附件可能已上传，请在仍获授权时只读人工核对，不要自动重发、按同名认领或删除补偿。');}
}
