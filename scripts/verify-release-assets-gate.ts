import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export const releaseAssetBytes = Buffer.from([0,255,195,40,13,10,1,2,3,128]);
export async function prepareReleaseAssets(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity){
  const repo=await service.create(owner,{name:'release-assets',description:'',visibility:'private'}),foreign=await service.create(owner,{name:'release-assets-foreign',description:'',visibility:'private'});
  await service.setMember(owner,repo,member.user.login,'read');const root=`/api/v1/repos/${repo.owner}/${repo.name}`;
  const send=async(suffix:string,method='GET',body?:unknown)=>(await adapter.request<any>(root+suffix,owner,{method,...(body===undefined?{}:body instanceof FormData?{body}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})).data;
  const releases:any[]=[],assets:any[]=[];
  for(const [i,draft]of [false,true,false].entries()){await send('/tags','POST',{tag_name:'asset-v'+i,target:'main'});const r=await send('/releases','POST',{tag_name:'asset-v'+i,name:'Fictional release '+i,body:'PRIVATE-BODY',draft,prerelease:false});releases.push(r);const form=new FormData();form.append('attachment',new Blob([releaseAssetBytes]),i===0?'包 - fixture.bin':'fixture'+i+'.bin');assets.push(await send('/releases/'+r.id+'/assets','POST',form));}
  const publishedAssets=[assets[0]];for(let n=1;n<=20;n++){const form=new FormData();form.append('attachment',new Blob([releaseAssetBytes]),'sample'+n+'.bin');publishedAssets.push(await send('/releases/'+releases[0].id+'/assets','POST',form));}
  return{repo,foreign,root,send,releases,assets,publishedAssets};
}
export async function verifyReleaseAssetsGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
  const checks:string[]=[],observations:Record<string,any>={};let completed=false;
  const raw=async(p:string,actor:Identity|null=member,accept='application/json')=>{const r=await fetch(adapter.config.giteaUrl+p,{headers:{Accept:accept,...(actor?{Authorization:'Bearer '+actor.accessToken}:{})},redirect:'manual',signal:AbortSignal.timeout(10000)}),bytes=Buffer.from(await r.arrayBuffer());return{status:r.status,type:r.headers.get('content-type'),length:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),bytes};};
  const record=(r:Awaited<ReturnType<typeof raw>>)=>({...r,bytes:undefined});
  try{
    const f=await prepareReleaseAssets(adapter,service,owner,member),before=await f.send('/git/refs'),asset=f.assets[0];observations.assets=f.assets;
    const schema=(await adapter.request<any>('/swagger.v1.json',owner)).data;observations.schema=schema.paths['/repos/{owner}/{repo}/releases/{id}/assets/{attachment_id}'];observations.listSchema=schema.paths['/repos/{owner}/{repo}/releases/{id}/assets'];
    observations.list=await f.send('/releases/'+f.releases[0].id+'/assets');assert.equal(observations.list.length,21);observations.pages=[];for(let page=1;page<=3;page++)observations.pages.push(await f.send('/releases/'+f.releases[0].id+'/assets?page='+page+'&limit=20'));assert.deepEqual(observations.pages.map((r:any[])=>r.length),[21,21,21]);observations.nativeListUnpaginated=true;observations.embeddedAssets=(await f.send('/releases/'+f.releases[0].id)).assets;assert.equal(observations.embeddedAssets.length,21);
    const p=f.root+'/releases/'+f.releases[0].id+'/assets/'+asset.id;
    const metadata=await raw(p);assert.equal(metadata.status,200);assert.equal(JSON.parse(metadata.bytes.toString()).id,asset.id);
    observations.apiBytes=record(await raw(p,member,'application/octet-stream'));
    const url=new URL(asset.browser_download_url);assert.equal(url.origin,new URL(adapter.config.giteaUrl).origin);const download=url.pathname+url.search,r=await raw(download,member,'application/octet-stream');observations.downloadPath=download;observations.download=record(r);assert.equal(r.status,200);assert.deepEqual(r.bytes,releaseAssetBytes);checks.push('read member lists real attached metadata and downloads exact non-UTF8 bytes on a fixed native attachment path');
    observations.wrongRelease=record(await raw(f.root+'/releases/'+f.releases[2].id+'/assets/'+asset.id));observations.wrongRepo=record(await raw(`/api/v1/repos/${f.foreign.owner}/${f.foreign.name}/releases/${f.releases[0].id}/assets/${asset.id}`));assert.equal(observations.wrongRelease.status,404);assert.equal(observations.wrongRepo.status,404);checks.push('foreign Release and repository attachment bindings are rejected');
    observations.draftMetadata=record(await raw(f.root+'/releases/'+f.releases[1].id+'/assets/'+f.assets[1].id));observations.draftBytes=record(await raw(new URL(f.assets[1].browser_download_url).pathname,member,'application/octet-stream'));observations.anonymous=record(await raw(download,null,'application/octet-stream'));
    await f.send('','PATCH',{archived:true});observations.archived=record(await raw(download,member,'application/octet-stream'));await f.send('','PATCH',{archived:false});await f.send('','PATCH',{has_releases:false});observations.disabled=record(await raw(p));await f.send('','PATCH',{has_releases:true});checks.push('draft anonymous archive and disabled-unit behavior recorded without treating native URL possession as authorization');
    await service.setMember(owner,f.repo,member.user.login,null);observations.revokedMetadata=record(await raw(p));observations.revokedBytes=record(await raw(download,member,'application/octet-stream'));assert.equal(observations.revokedMetadata.status,404);assert.equal(observations.revokedBytes.status,404);assert.deepEqual(await f.send('/git/refs'),before);observations.refsPreserved=true;checks.push('actual private revocation hides both metadata and bytes; refs preserved');completed=true;return 'Release assets native: '+checks.length+' groups';
  }finally{writeFileSync(path.join(work,'release-assets-native.json'),JSON.stringify({completed,checks,observations,scope:'NATIVE_ONLY',productImplemented:false},null,2));}
}
