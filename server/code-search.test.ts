import test from 'node:test';
import assert from 'node:assert/strict';
import { codeSearchFixture,codeCommit,codeTree,blobHash } from './code-search.test-fixture';

test('code search scans current authorized fixed snapshots across repositories and returns real matching lines not filename hits',async t=>{
 const f=await codeSearchFixture(t),r=await f.read();assert.equal(r.statusCode,200,r.body);const v=r.json();assert.equal(r.headers['cache-control'],'no-store, private');assert.equal(v.complete,true);assert.equal(v.nonAtomic,true);
 assert.deepEqual(v.files.map((x:any)=>[x.repository.id,x.path,x.matches]),[[10,'src/a.ts',[{line:1,text:'\ufeffneedle 中文'},{line:3,text:'needle needle'}]],[11,'file.txt',[{line:1,text:'needle β'}]]]);
 assert.equal(v.scannedFiles,5);assert.equal(v.textFiles,4);assert.equal(v.binaryFiles,1);assert.deepEqual(v.excluded,{symlinks:0,submodules:0});assert.equal(v.files[0].commitSha,codeCommit);assert.equal(v.files[0].blobSha,blobHash(f.files.get(v.files[0].blobSha)!));assert.equal(f.writes().length,0);
 assert.ok(!f.calls.some(c=>/branches|contents|search/.test(c.path)));
});
test('code search exact literal preserves spaces case regex punctuation BOM blank lines and final-newline numbering',async t=>{
 const f=await codeSearchFixture(t);f.add(11,'literal.txt',' \n.* needle \nNEEDLE\nneedle\rstandalone\r\n');
 for(const [q,path,line] of [['.*','literal.txt',2],[' needle ','literal.txt',2],['NEEDLE','file.txt',2],['中文','src/a.ts',1]] as const){const r=await f.read('q='+encodeURIComponent(q)+'&targets=10:'+codeCommit+',11:'+'c'.repeat(40));assert.equal(r.statusCode,200,r.body);assert.ok(r.json().files.some((v:any)=>v.path===path&&v.matches.some((m:any)=>m.line===line)));}
});
test('code search zero matches still validates every selected fixed file and never performs writes',async t=>{const f=await codeSearchFixture(t),r=await f.read(f.query.replace('q=needle','q=absent'));assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().files,[]);assert.ok(f.calls.some(c=>c.path.includes('/git/blobs/')));assert.equal(f.writes().length,0);});
test('code search HEAD performs same complete verification but returns no body',async t=>{const f=await codeSearchFixture(t),r=await f.read(f.query,'HEAD');assert.equal(r.statusCode,200,r.body);assert.equal(r.body,'');assert.equal(r.headers['cache-control'],'no-store, private');assert.ok(f.code.resourceReads>=9);});
test('code search is independently default disabled and rejects invalid startup flags',async t=>{const f=await codeSearchFixture(t,{});assert.equal((await f.read()).statusCode,503);await assert.rejects(codeSearchFixture(t,{WEB_CODE_SEARCH_ENABLED:'yes'}),/WEB_CODE_SEARCH_ENABLED/);});
test('code search requires login and rejects extra duplicate mutable or ambiguous inputs before resource reads',async t=>{
 const f=await codeSearchFixture(t);assert.equal((await f.app.inject('/api/portal/v1/search/code?'+f.query)).statusCode,401);
 for(const q of ['','q=&targets=10:'+codeCommit,'q=%20&targets=10:'+codeCommit,'q=x&q=y&targets=10:'+codeCommit,'q=x&targets=10:main','q=x&targets=01:'+codeCommit,'q=x&targets=0:'+codeCommit,'q=x&targets=10:'+codeCommit+',10:'+codeCommit,'q=x&targets=10:'+codeCommit+'&targets=11:'+codeCommit,'q=x&targets=10:'+codeCommit+'&page=1','q=%00&targets=10:'+codeCommit,'q=%7F&targets=10:'+codeCommit,'q='+('a'.repeat(201))+'&targets=10:'+codeCommit,'q=x&targets=10:'+'A'.repeat(40),'q=x&targets='+[1,2,3,4,5,6].map(n=>n+':'+codeCommit).join(',')]){const r=await f.read(q);assert.equal(r.statusCode,400,q+': '+r.body);}assert.equal(f.code.resourceReads,0);
});
test('code search rejects GET body or transfer metadata and unsupported methods',async t=>{const f=await codeSearchFixture(t);for(const headers of [{'content-type':'application/json'},{'content-type':'application/json','transfer-encoding':'chunked'}]){const r=await f.app.inject({method:'GET',url:'/api/portal/v1/search/code?'+f.query,headers:{...f.headers,...headers},payload:'{}'});assert.equal(r.statusCode,400,r.body);}assert.equal((await f.app.inject({method:'POST',url:'/api/portal/v1/search/code',headers:f.headers,payload:{}})).statusCode,404);assert.equal(f.code.resourceReads,0);});
test('code search opens all selected repositories before reading any private Git object',async t=>{const f=await codeSearchFixture(t);f.code.denied.add(11);const r=await f.read();assert.equal(r.statusCode,404);assert.equal(f.code.resourceReads,0);assert.ok(!r.body.includes('needle 中文'));});
test('code search read member can search archived repositories without enabling writes or old search',async t=>{const f=await codeSearchFixture(t);f.repo.archived=true;const r=await f.read();assert.equal(r.statusCode,200,r.body);assert.equal((await f.app.inject({url:'/api/portal/v1/search/comments?q=x&repos=10',headers:f.headers})).statusCode,503);assert.equal(f.writes().length,0);});
for(const mode of ['commit','tree-sha','tree-root','truncated','count','missing-completeness','size','path','duplicate','parent','parent-file','mode','sha'])test('code search rejects incomplete or malformed fixed manifest '+mode,async t=>{
 const f=await codeSearchFixture(t);f.code.hook=(p)=>{
 if(p.includes('/git/commits/')&&mode==='commit')return Response.json({sha:'d'.repeat(40),commit:{tree:{sha:codeTree}}});if(p.includes('/git/commits/')&&mode==='tree-sha')return Response.json({sha:codeCommit,commit:{tree:{sha:'bad'}}});
 if(p.includes('/git/trees/')){const tree=structuredClone(f.trees.get(10)!);if(mode==='size')tree[1].size=-1;if(mode==='path')tree[1].path='../secret';if(mode==='duplicate')tree.push(tree[1]);if(mode==='parent')tree.shift();if(mode==='parent-file')tree[0]={...tree[1],path:'src'};if(mode==='mode')tree[1].mode='100600';if(mode==='sha')tree[1].sha='not-sha';const v:any={sha:mode==='tree-root'?'d'.repeat(40):codeTree,tree,truncated:mode==='truncated',total_count:mode==='count'?999:tree.length};if(mode==='missing-completeness')delete v.truncated;return Response.json(v);}
 };const r=await f.read();assert.ok([413,422,502].includes(r.statusCode),mode+': '+r.body);assert.equal(r.json().files,undefined);assert.ok(!f.calls.some(c=>c.path.includes('/git/blobs/')));
});
for(const mode of ['sha','size','encoding','base64','hash','utf8-json','oversized-json'])test('code search rejects corrupt or oversized native blob '+mode,async t=>{
 const f=await codeSearchFixture(t);f.code.hook=p=>{if(!p.includes('/git/blobs/'))return;const sha=p.split('/').pop()!,bytes=f.files.get(sha)!;if(mode==='utf8-json')return new Response(Buffer.from([0xff]),{headers:{'Content-Type':'application/json'}});const v={sha:mode==='sha'?'d'.repeat(40):sha,size:mode==='size'?bytes.length+1:bytes.length,encoding:mode==='encoding'?'utf8':'base64',content:mode==='base64'?'!!!':mode==='hash'?Buffer.from('other').toString('base64'):bytes.toString('base64'),...(mode==='oversized-json'?{extra:'x'.repeat(1048576)}:{})};return Response.json(v);};const r=await f.read();assert.ok([413,502].includes(r.statusCode),mode+': '+r.body);assert.equal(r.json().files,undefined);
});
test('code search does not follow symlinks submodules or decode binary and reports explicit coverage',async t=>{
 const f=await codeSearchFixture(t);f.trees.get(10)!.push({path:'link',sha:'d'.repeat(40),mode:'120000',type:'blob',size:99},{path:'module',sha:'e'.repeat(40),mode:'160000',type:'commit'});f.add(11,'invalid.bin',Buffer.from([0xff,110]));f.add(11,'control.bin','needle\x01');const r=await f.read();assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().excluded,{symlinks:1,submodules:1});assert.equal(r.json().binaryFiles,3);assert.ok(!f.calls.some(c=>/git\/blobs\/[de]{40}/.test(c.path)));
});
for(const mode of ['file','total','files','tree','result'])test('code search bounds entire search without partial or truncated results '+mode,async t=>{
 const f=await codeSearchFixture(t);
 if(mode==='file')f.add(11,'large.txt','x'.repeat(65537));if(mode==='total')for(let i=0;i<17;i++)f.add(11,'large-'+i,'x'.repeat(65536));if(mode==='files')for(let i=0;i<100;i++)f.add(11,'small-'+i,'x');if(mode==='tree')for(let i=0;i<1000;i++)f.trees.get(11)!.push({path:'dir-'+i,sha:codeTree,mode:'040000',type:'tree'});if(mode==='result')for(let i=0;i<5;i++)f.add(11,'hit-'+i,'needle'+'x'.repeat(60000));
 const r=await f.read();assert.equal(r.statusCode,413,r.body);assert.equal(r.json().files,undefined);if(mode!=='result')assert.ok(!f.calls.some(c=>c.path.includes('/git/blobs/')));
});
for(const mode of ['revoke-first','revoke-second','logout','rename','actor'])test('code search discards all matches on actual authority changes during last repository read '+mode,async t=>{
 const f=await codeSearchFixture(t);f.code.hook=async p=>{if(p.includes('/second/git/blobs/')){f.code.hook=undefined;if(mode==='revoke-first')f.code.denied.add(10);if(mode==='revoke-second')f.code.denied.add(11);if(mode==='rename')f.repo.name='changed';if(mode==='actor')f.state.actor=9;if(mode==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};const r=await f.read();assert.equal(r.statusCode,mode.startsWith('revoke')?404:mode==='rename'?409:401,r.body);assert.equal(r.json().files,undefined);assert.ok(!r.body.includes('needle 中文'));
});
for(const status of [302,429,500,404])test('code search native failure '+status+' has no cached fallback retry or partial success',async t=>{const f=await codeSearchFixture(t);f.code.hook=p=>p.includes('/second/git/blobs/')?new Response(null,{status,headers:status===302?{location:'https://invalid.example/'}:{}}):undefined;const r=await f.read();assert.equal(r.statusCode,status===302?502:status===429?503:status===404?404:502,r.body);assert.equal(r.json().files,undefined);assert.equal(f.calls.filter(c=>c.path.includes('/second/git/blobs/')).length,1);f.code.hook=undefined;assert.equal((await f.read()).statusCode,200);});
test('code search native prototype property type is a bad manifest not an internal error',async t=>{const f=await codeSearchFixture(t);f.trees.get(10)![1].type='__proto__';const r=await f.read();assert.equal(r.statusCode,502,r.body);assert.equal(r.json().files,undefined);});
test('code search full final response budget includes binary counters incremented after the last text match',async t=>{
 const f=await codeSearchFixture(t);f.trees.set(10,[]);f.trees.set(11,[]);for(let i=0;i<4;i++)f.add(10,'hit-'+i,'needle'+'x'.repeat((i===3?60000:65536)-6));for(let i=0;i<10;i++)f.add(10,'zzz-binary-'+i,Buffer.from([0]));
 const first=await f.read();assert.equal(first.statusCode,200,first.body);const delta=262145-Buffer.byteLength(first.body);assert.ok(delta>0&&60000+delta<=65536);f.trees.get(10)!.splice(3,1);f.add(10,'hit-3','needle'+'x'.repeat(60000+delta-6));const r=await f.read();assert.equal(r.statusCode,413,'whole final JSON must not exceed256KiB');assert.equal(r.json().files,undefined);
});
test('code search second complete manifest must agree even when fixed SHA is reused with different metadata',async t=>{const f=await codeSearchFixture(t);let trees=0;f.code.hook=p=>{if(p.includes('/target/git/trees/')&&++trees===2){const rows=structuredClone(f.trees.get(10)!);rows[1].mode='100755';return Response.json({sha:codeTree,tree:rows,truncated:false,total_count:rows.length});}};const r=await f.read();assert.equal(r.statusCode,409,r.body);assert.equal(r.json().files,undefined);});

test('fixed-directory code search limits reads to the selected subtree in a repository over the whole-search budget', async t => {
  const f = await codeSearchFixture(t), subTree = 'e'.repeat(40);
  const root = f.trees.get(10)!;
  root[0].sha = subTree;
  for (let index = 0; index < 105; index++) f.add(10, 'outside-' + index + '.txt', 'needle outside');
  const search = 'q=needle&targets=10:' + codeCommit;
  assert.equal((await f.read(search)).statusCode, 413);
  let parents = 0, selected = 0;
  f.code.hook = (path, query) => {
    const treeSha = path.split('/').at(-1)!;
    const recursive = new URLSearchParams(query).get('recursive');
    if (path.includes('/git/trees/') && treeSha === codeTree && recursive === 'false') {
      parents++;
      const tree = root.filter(entry => !entry.path.includes('/'));
      return Response.json({ sha: codeTree, tree, truncated: false, total_count: tree.length });
    }
    if (path.includes('/git/trees/') && treeSha === subTree && recursive === 'true') {
      selected++;
      return Response.json({ sha: subTree, tree: [{ ...root[1], path: 'a.ts' }], truncated: false, total_count: 1 });
    }
  };
  const response = await f.read(search + '&folder=src');
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().folder, 'src');
  assert.equal(response.json().scannedFiles, 1);
  assert.deepEqual(response.json().files.map((file: { path: string }) => file.path), ['src/a.ts']);
  assert.equal(parents, 2);
  assert.equal(selected, 2);
  assert.ok(!response.body.includes('needle outside'));
  const missing = await f.read(search + '&folder=outside-0.txt');
  assert.equal(missing.json().error.code, 'CODE_SEARCH_FOLDER_NOT_FOUND');
});

test('code search validates the folder scope before reading native objects', async t => {
  const f = await codeSearchFixture(t), search = 'q=needle&targets=10:' + codeCommit;
  for (const path of ['', '/src', 'src/', '../src', 'src//other', 'src\\other', 'src/./other', 'x/'.repeat(16) + 'y']) {
    assert.equal((await f.read(search + '&folder=' + encodeURIComponent(path))).statusCode, 400, path);
  }
  assert.equal((await f.read(f.query + '&folder=src')).statusCode, 400);
  assert.equal((await f.read(search + '&folder=src&folder=other')).statusCode, 400);
  assert.equal(f.code.resourceReads, 0);
});

for (const fault of ['none', 'different count', 'repeated page', 'duplicate path', 'missing entry']) {
  test('fixed-directory search validates paged ancestors: ' + fault, async t => {
    const f = await codeSearchFixture(t);
    const [source, file] = f.trees.get(10)!;
    const subtree = 'e'.repeat(40);
    const children = Array.from({ length: 1000 }, (_, index) => ({ ...file, path: 'outside-' + index }));
    const pages: number[] = [];
    f.code.hook = (path, query) => {
      const params = new URLSearchParams(query);
      if (path.endsWith('/git/trees/' + subtree)) {
        return Response.json({ sha: subtree, tree: [{ ...file, path: 'a.ts' }], truncated: false, total_count: 1 });
      }
      if (!path.endsWith('/git/trees/' + codeTree) || params.get('recursive') !== 'false') return;
      const page = Number(params.get('page'));
      pages.push(page);
      if (page === 1) {
        return Response.json({ sha: codeTree, page, total_count: 1001, truncated: true, tree: children });
      }
      return Response.json({
        sha: codeTree,
        page: fault === 'repeated page' ? 1 : page,
        total_count: fault === 'different count' ? 1002 : 1001,
        truncated: false,
        tree: fault === 'missing entry' ? [] : [fault === 'duplicate path' ? children[0] : { ...source, sha: subtree }],
      });
    };
    const result = await f.read('q=needle&targets=10:' + codeCommit + '&folder=src');
    if (fault === 'none') {
      assert.equal(result.statusCode, 200, result.body);
      assert.deepEqual(pages, [1, 2, 1, 2]);
      assert.equal(result.json().scannedFiles, 1);
      assert.deepEqual(result.json().files.map((match: { path: string }) => match.path), ['src/a.ts']);
    } else {
      assert.equal(result.statusCode, fault === 'duplicate path' ? 502 : 409, result.body);
      assert.deepEqual(pages, [1, 2]);
      assert.ok(!f.calls.some(call => call.path.includes('/git/blobs/')));
    }
  });
}
