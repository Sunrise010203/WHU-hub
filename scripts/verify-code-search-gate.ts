// Fresh fictional repositories only. Native object controls, not product acceptance.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';

export async function prepareCodeSearchFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity) {
  const repos: Repository[] = [];
  for (const suffix of ['alpha','beta','hidden']) repos.push(await service.create(owner, { name: 'code-search-'+suffix, description: 'Fictional search only', visibility: 'private' }));
  for (const repo of repos.slice(0,2)) await service.setMember(owner, repo, reader.user.login, 'read');
  const root = (i: number) => `/api/v1/repos/${repos[i].owner}/${repos[i].name}`;
  const get = async (i: number, suffix: string, actor = owner) => {
    const r = await fetch(adapter.config.giteaUrl+root(i)+suffix, { headers: { Authorization: 'Bearer '+actor.accessToken }, redirect:'manual', signal:AbortSignal.timeout(10000) });
    const text = await r.text(); return {status:r.status, data:text ? JSON.parse(text) : null};
  };
  const send = async (i: number, suffix: string, method='GET', body?: unknown) => (await adapter.request<any>(root(i)+suffix,owner,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})).data;
  const files = [
    {repo:0,path:'src/first.ts',bytes:Buffer.from('\ufeffconst needle = "代码";\r\n\r\nneedle needle\r\nlast')},
    {repo:0,path:'needle-path-only.txt',bytes:Buffer.from('no matching content\n')},
    {repo:0,path:'empty.txt',bytes:Buffer.alloc(0)},
    {repo:0,path:'binary.bin',bytes:Buffer.from([0,110,101,101,100,108,101])},
    {repo:1,path:'第二/文件.txt',bytes:Buffer.from('first\nneedle β\nNEEDLE\n')},
    {repo:2,path:'private.txt',bytes:Buffer.from('needle hidden private content\n')}
  ];
  for (const f of files) await send(f.repo,'/contents/'+f.path.split('/').map(encodeURIComponent).join('/'),'POST',{branch:'main',message:'Fixture code text',content:f.bytes.toString('base64')});
  const commits: string[] = [];for(let i=0;i<3;i++)commits.push((await send(i,'/branches/main')).commit.id);
  const first = await send(0,'/contents/src/first.ts?ref='+commits[0]);
  const advanced = await send(0,'/contents/src/first.ts','PUT',{branch:'main',sha:first.sha,message:'Fixture branch advance',content:Buffer.from('advanced text without match\n').toString('base64')});
  return {repos,root,get,send,files,commits,advanced:advanced.commit.sha as string};
}
export async function verifyCodeSearchGate(adapter:GiteaAdapter, service:GiteaCollaboration, owner:Identity, reader:Identity, work:string) {
  const checks:string[]=[],observations:Record<string,any>={};let completed=false;
  try {
    const f=await prepareCodeSearchFixture(adapter,service,owner,reader);observations.fixture={repositories:f.repos.map(r=>({id:r.id,owner:r.owner,name:r.name})),commits:f.commits,advanced:f.advanced};
    observations.snapshots=[];
    for(let i=0;i<2;i++) {
      const commit=await f.get(i,'/git/commits/'+f.commits[i],reader);assert.equal(commit.status,200);assert.equal(commit.data.sha,f.commits[i]);
      const tree=await f.get(i,'/git/trees/'+commit.data.commit.tree.sha+'?recursive=true&per_page=1000&page=1',reader);assert.equal(tree.status,200);assert.equal(tree.data.truncated,false);assert.equal(tree.data.total_count,tree.data.tree.length);
      const blobs=[];
      for(const file of f.files.filter(x=>x.repo===i)) {
        const entry=tree.data.tree.find((e:any)=>e.path===file.path);assert.equal(entry.mode,'100644');assert.equal(entry.size,file.bytes.length);
        const blob=await f.get(i,'/git/blobs/'+entry.sha,reader);assert.equal(blob.status,200);assert.equal(blob.data.encoding,'base64');assert.equal(blob.data.sha,entry.sha);assert.equal(blob.data.size,file.bytes.length);
        const bytes=Buffer.from(blob.data.content,'base64');assert.deepEqual(bytes,file.bytes);assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),entry.sha);blobs.push({path:file.path,...blob});
      }
      observations.snapshots.push({commit,tree,blobs});
    }
    checks.push('two real private fixed commit manifests and UTF8 BOM CRLF empty binary blobs verify exact size base64 Git SHA1 and ordinary-reader access');
    assert.notEqual(f.commits[0],f.advanced);const current=await f.get(0,'/contents/src/first.ts?ref='+f.advanced,reader);assert.equal(Buffer.from(current.data.content,'base64').toString(),'advanced text without match\n');
    observations.foreignCommit=await f.get(1,'/git/commits/'+f.commits[0],reader);assert.equal(observations.foreignCommit.status,404);
    const refs=await f.send(0,'/git/refs');await f.get(0,'/git/commits/'+f.commits[0],reader);assert.deepEqual(await f.send(0,'/git/refs'),refs);observations.refsPreserved=true;
    checks.push('old commit remains fixed after actual branch advance, foreign private repository commit404 and object reads preserve refs');
    await f.send(0,'','PATCH',{archived:true});observations.archived=await f.get(0,'/git/commits/'+f.commits[0],reader);assert.equal(observations.archived.status,200);await f.send(0,'','PATCH',{archived:false});
    observations.hidden=await f.get(2,'/git/commits/'+f.commits[2],reader);assert.equal(observations.hidden.status,404);await service.setMember(owner,f.repos[0],reader.user.login,null);observations.revoked=await f.get(0,'/git/blobs/'+observations.snapshots[0].blobs[0].data.sha,reader);assert.equal(observations.revoked.status,404);
    checks.push('archived fixed object read allowed while actual hidden repository and revoked private blob read deny404');completed=true;
    return `Code search native: ${checks.length} groups`;
  } finally {writeFileSync(path.join(work,'code-search-native.json'),JSON.stringify({completed,checks,observations,scope:'NATIVE_ONLY',productionEnabled:false},null,2));}
}
