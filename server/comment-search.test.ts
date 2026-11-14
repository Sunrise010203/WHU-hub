import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flag = 'WEB_COMMENT_SEARCH_ENABLED', flags = { [flag]: 'true' }, route = '/api/portal/v1/search/comments';
const stamp = '2026-11-14T08:00:00Z';
const comment = (id: number, name = 'target', number = 1, pull = false): any => ({ id, user: { id: 2, login: 'member', email: 'PRIVATE-EMAIL' }, body: 'needle <fake>plain text</fake>\r\n中文', created_at: stamp, updated_at: stamp, issue_url: pull ? '' : `http://127.0.0.1:3980/owner/${name}/issues/${number}`, pull_request_url: pull ? `http://127.0.0.1:3980/owner/${name}/pulls/${number}` : '', html_url: 'https://untrusted.invalid/do-not-follow', assets: [{ browser_download_url: 'https://untrusted.invalid/asset' }] });
const discussion = (id: number, repo: number, number: number, pull = false): any => ({ id, number, title: 'Discussion ' + number, state: 'open', pull_request: pull ? { merged: false } : null, repository: { id: repo, owner: 'owner', name: repo === 10 ? 'target' : 'other' }, body: 'PRIVATE-DESCRIPTION' });
export async function commentSearchFixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env), repos = new Map<number, any>([[10, f.repo], [11, { ...structuredClone(f.repo), id: 11, name: 'other' }]]), catalogs = new Map<number, any[]>([[10, [comment(1), comment(2, 'target', 2, true)]], [11, [comment(3, 'other')]]]), discussions = new Map<string, any>([['10:1', discussion(20, 10, 1)], ['10:2', discussion(21, 10, 2, true)], ['11:1', discussion(22, 11, 1)]]);
  const state = { resources: 0, hook: undefined as undefined | ((p: string, q: URLSearchParams, n: number) => Response | void | Promise<Response | void>) };
  f.state.hook = async (p, _m, search) => {
    const resource = p.includes('/issues/'), q = new URLSearchParams(search); if (resource) state.resources++; const override = await state.hook?.(p, q, state.resources); if (override) return override;
    const repo = p.match(/^\/api\/v1\/repositories\/(\d+)$/); if (repo) return repos.has(Number(repo[1])) ? Response.json(repos.get(Number(repo[1]))) : new Response(null, { status: 404 });
    const match = p.match(/^\/api\/v1\/repos\/owner\/(target|other)\/issues\/(.*)$/); if (!match) return;
    const id = match[1] === 'target' ? 10 : 11, suffix = match[2], rows = catalogs.get(id)!;
    if (suffix === 'comments') { const page = Number(q.get('page')); assert.equal(q.get('limit'), '20'); assert.deepEqual([...q.keys()].sort(), ['limit', 'page']); return Response.json(rows.slice((page-1)*20, page*20)); }
    if (suffix.startsWith('comments/')) { const r = rows.find(v => v.id === Number(suffix.slice(9))); return r ? Response.json(r) : new Response(null, { status: 404 }); }
    const value = discussions.get(id + ':' + suffix); return value ? Response.json(value) : new Response(null, { status: 404 });
  };
  const send = (q = '?q=needle&repos=10,11', method: 'GET' | 'HEAD' = 'GET', payload?: any, headers: any = f.headers) => f.app.inject({ url: route + q, method, headers, ...(payload === undefined ? {} : { payload }) });
  return { ...f, repos, catalogs, discussions, search: state, sendSearch: send };
}

test('comment search is independently default-off strict and enables none of the old search or write paths', async t => {
  const f = await commentSearchFixture(t, {}); assert.equal((await f.sendSearch()).statusCode, 503); assert.equal(f.search.resources, 0); await assert.rejects(createApp({ env: { MODE: 'demo', [flag]: 'yes' }, staticRoot: false }), /WEB_COMMENT_SEARCH_ENABLED/);
  const on = await commentSearchFixture(t); assert.equal((await on.app.inject({ url: '/api/portal/v1/search/issues?q=needle', headers: on.headers })).statusCode, 503); assert.equal((await on.app.inject({ url: '/api/portal/v1/search/pulls?q=needle', headers: on.headers })).statusCode, 503); assert.equal(on.writes().length, 0);
});

test('real body matches span repositories and Issue/PR kinds with exact minimal projection and27 fixed GETs', async t => {
  const f = await commentSearchFixture(t), r = await f.sendSearch(); assert.equal(r.statusCode, 200, r.body); const v = r.json(); assert.equal(v.complete, true); assert.equal(v.nonAtomic, true); assert.equal(v.scannedComments, 3); assert.deepEqual(v.repositories, [10,11]); assert.deepEqual(v.comments.map((c: any) => c.id), [3,2,1]);
  const hit = v.comments[1]; assert.deepEqual(hit.repository, { id: 10, owner: 'owner', name: 'target' }); assert.deepEqual(hit.discussion, { id: 21, number: 2, kind: 'pulls', title: 'Discussion 2', state: 'open', merged: false }); assert.deepEqual(hit.author, { id: 2, login: 'member' }); assert.equal(hit.body, comment(2).body); assert.equal(hit.createdAt, '2026-11-14T08:00:00.000Z'); assert.equal(hit.updatedAt, '2026-11-14T08:00:00.000Z'); assert.doesNotMatch(r.body, /PRIVATE|email|html_url|issue_url|pull_request_url|assets|https?:/); assert.equal(f.search.resources, 27); assert.equal(f.writes().length, 0);
});

test('body-only case-sensitive literal matching never treats title description HTML or regex as native search syntax', async t => {
  const f = await commentSearchFixture(t); f.catalogs.get(10)![0].body = 'Exact A.*B <tag>'; f.catalogs.get(10)![1].body = 'No match'; f.catalogs.get(11)![0].body = 'No match'; f.discussions.get('10:2').title = 'needle'; f.discussions.get('11:1').body = 'needle';
  assert.deepEqual((await f.sendSearch('?q=needle&repos=10,11')).json().comments, []); assert.equal((await f.sendSearch('?q=A.*B&repos=10,11')).json().comments.length, 1); assert.equal((await f.sendSearch('?q=a.*b&repos=10,11')).json().comments.length, 0); assert.equal((await f.sendSearch('?q=%3Ctag%3E&repos=10,11')).json().comments[0].body, 'Exact A.*B <tag>');
});

test('kind state closed merged and UTC sorting are taken from current bound discussions not URL or title hints', async t => {
  const f = await commentSearchFixture(t); f.discussions.get('10:2').state = 'closed'; f.discussions.get('10:2').pull_request.merged = true; f.catalogs.get(10)![0].updated_at = '2026-11-14T18:00:01+08:00';
  const v = (await f.sendSearch()).json(); assert.deepEqual(v.comments.map((c: any) => c.id), [1,3,2]); assert.equal(v.comments[0].updatedAt, '2026-11-14T10:00:01.000Z'); assert.equal((await f.sendSearch('?q=needle&repos=10,11&kind=pulls&state=closed')).json().comments[0].discussion.merged, true); assert.deepEqual((await f.sendSearch('?q=needle&repos=10,11&kind=issues&state=closed')).json().comments, []);
});

test('query rejects empty duplicate controls bad Unicode unknown pagination invalid kind state or repository selections before resource reads', async t => {
  const f = await commentSearchFixture(t); for (const q of ['', '?q=&repos=10', '?q=x', '?q=x&repos=', '?q=x&repos=01', '?q=x&repos=0', '?q=x&repos=10,10', '?q=x&repos=10,11,12,13,14,15', '?q=x&repos=9007199254740992', '?q=x&q=y&repos=10', '?q=x&repos=10&kind=review', '?q=x&repos=10&state=merged', '?q=x&repos=10&page=1', '?q=x&repos=10&limit=1', '?q=%00&repos=10', '?q='+encodeURIComponent('中'.repeat(67))+'&repos=10']) assert.equal((await f.sendSearch(q)).statusCode, 400, q); assert.equal(f.search.resources, 0);
});

test('complete pagination requires actual empty pages even after a short page and counts nonmatching comments', async t => {
  const f = await commentSearchFixture(t); f.catalogs.set(10, Array.from({ length: 21 }, (_,i) => ({ ...comment(i+10), body: i === 20 ? 'needle tail' : 'other' }))); f.catalogs.set(11, []);
  const pages: number[] = []; f.search.hook = (p,q) => { if (p.endsWith('/target/issues/comments')) pages.push(Number(q.get('page'))); }; const r = await f.sendSearch(); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().comments.length, 1); assert.equal(r.json().scannedComments, 21); assert.deepEqual(pages, [1,2,3,1,2,3,1,2,3]);
});

test('all selected repositories require current read and requested units even for zero comments or zero matches; archive reads allowed', async t => {
  for (const kind of ['missing', 'read', 'issue', 'pull', 'unknown']) { const f = await commentSearchFixture(t); f.catalogs.set(10, []); f.catalogs.set(11, []); const r = f.repos.get(11); if (kind === 'missing') f.repos.delete(11); if (kind === 'read') r.permissions.pull = false; if (kind === 'issue') r.has_issues = false; if (kind === 'pull') r.has_pull_requests = false; if (kind === 'unknown') delete r.has_issues; const response = await f.sendSearch(); assert.equal(response.statusCode, ['missing','read'].includes(kind) ? 404 : kind === 'unknown' ? 502 : 422, kind+response.body); }
  const f = await commentSearchFixture(t); f.repo.archived = true; f.repo.has_pull_requests = false; f.catalogs.set(10, [comment(1)]); assert.equal((await f.sendSearch('?q=needle&repos=10&kind=issues')).statusCode, 200);
});

test('empty source and zero body matches are complete only after three full catalog observations with final authority checks', async t => {
  const f = await commentSearchFixture(t); f.catalogs.set(10, []); f.catalogs.set(11, []); const r = await f.sendSearch(); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { comments: [], repositories: [10,11], scannedComments: 0, complete: true, nonAtomic: true }); assert.equal(f.search.resources, 6);
  let n = 0; f.search.hook = p => { if (p.endsWith('/other/issues/comments') && ++n === 3) f.repos.delete(10); }; assert.equal((await f.sendSearch()).statusCode, 404);
});

test('oversized catalog per-page collection and output fail whole with413, never truncated matches', async t => {
  const f = await commentSearchFixture(t); f.catalogs.set(10, Array.from({ length: 101 }, (_,i) => comment(i+10))); assert.equal((await f.sendSearch()).statusCode, 413); assert.equal(f.writes().length, 0);
  const g = await commentSearchFixture(t); g.search.hook = p => p.endsWith('/issues/comments') ? Response.json(Array.from({ length: 21 }, (_,i) => comment(i+10))) : undefined; assert.equal((await g.sendSearch()).statusCode, 502);
  const b = await commentSearchFixture(t); b.catalogs.get(10)![0].body = '中'.repeat(10923); assert.equal((await b.sendSearch()).statusCode, 413);
  const o = await commentSearchFixture(t); o.catalogs.set(10, Array.from({ length: 9 }, (_,i) => ({ ...comment(i+10), body: 'needle'+'x'.repeat(32760) }))); o.catalogs.set(11, []); assert.equal((await o.sendSearch()).statusCode, 413);
});

test('native catalog/detail body bytes schema IDs authors timestamps and duplicate membership are strict', async t => {
  for (const mutate of [(r: any) => { r.id = 0; }, (r: any) => { r.user.id = -1; }, (r: any) => { r.user.login = '../user'; }, (r: any) => { r.body = '\u0000'; }, (r: any) => { r.body = '\ud800'; }, (r: any) => { r.updated_at = '2026-02-31T00:00:00Z'; }, (r: any) => { r.created_at = null; }]) { const f = await commentSearchFixture(t); mutate(f.catalogs.get(10)![0]); assert.equal((await f.sendSearch()).statusCode, 502); }
  const f = await commentSearchFixture(t); f.catalogs.get(10)![1] = structuredClone(f.catalogs.get(10)![0]); assert.equal((await f.sendSearch()).statusCode, 502);
  for (const [response, status] of [[() => new Response('{'), 502], [() => new Response(new Uint8Array([0xff])), 502], [() => Response.json({}), 502], [() => new Response(null, { status: 204 }), 502], [() => new Response(' '.repeat(1048577)), 413]] as const) { const g = await commentSearchFixture(t); g.search.hook = p => p.includes('/issues/') ? response() : undefined; assert.equal((await g.sendSearch()).statusCode, status); }
});

test('untrusted or foreign URL bindings are rejected and never fetched, including both-kind ambiguous empty and wrong native bases', async t => {
  for (const mutate of [(r: any) => { r.issue_url = 'https://untrusted.invalid/owner/target/issues/1'; }, (r: any) => { r.issue_url = 'http://127.0.0.1:3980/owner/other/issues/1'; }, (r: any) => { r.issue_url += '?x=1'; }, (r: any) => { r.issue_url = ''; }, (r: any) => { r.pull_request_url = 'http://127.0.0.1:3980/owner/target/pulls/1'; }, (r: any) => { r.issue_url = 'http://127.0.0.1:3980/owner/target/issues/01'; }]) { const f = await commentSearchFixture(t); mutate(f.catalogs.get(10)![0]); const r = await f.sendSearch(); assert.equal(r.statusCode, 502, r.body); assert.ok(f.calls.every(c => !c.path.includes('untrusted'))); }
});

test('current comment detail must preserve captured body author kind discussion and timestamps before returning matches', async t => {
  for (const key of ['body','author','kind','date','id']) { const f = await commentSearchFixture(t); f.search.hook = p => { if (p.endsWith('/comments/1')) { const r = structuredClone(f.catalogs.get(10)![0]); if (key === 'body') r.body = 'PRIVATE-CHANGED'; if (key === 'author') r.user.id = 9; if (key === 'kind') { r.issue_url='';r.pull_request_url='http://127.0.0.1:3980/owner/target/pulls/1'; } if (key === 'date') r.updated_at = '2026-11-14T09:00:00Z'; if (key === 'id') r.id = 90; return Response.json(r); } }; assert.equal((await f.sendSearch()).statusCode, 409, key); }
});

test('current alias validates repository number kind state merged and required title instead of trusting comment URLs alone', async t => {
  for (const key of ['repo','number','kind','merged','state','title','mixedSameNumber','duplicateDiscussionId']) { const f = await commentSearchFixture(t), v = f.discussions.get('10:2'); if (key==='mixedSameNumber') f.catalogs.get(10)![1].pull_request_url='http://127.0.0.1:3980/owner/target/pulls/1'; if (key==='duplicateDiscussionId') f.discussions.get('11:1').id=20; if (key==='repo') v.repository.id=11; if (key==='number') v.number=3; if (key==='kind') v.pull_request=null; if (key==='merged') v.pull_request.merged='true'; if (key==='state') v.state='unknown'; if (key==='title') v.title='\ud800'; assert.equal((await f.sendSearch()).statusCode, 502, key); }
});

for (const at of [1, 4, 12, 18, 24, 27]) test('late resource observation'+at+' revoked repository discards all matches without partial output', async t => {
  const f = await commentSearchFixture(t); f.search.hook = (_p,_q,n) => { if (n === at) f.repos.delete(10); }; const r = await f.sendSearch(); assert.equal(r.statusCode, 404, r.body); assert.doesNotMatch(r.body, /plain text|comments/); assert.equal(f.writes().length, 0);
});

test('second or third catalog body/addition changes and late discussion changes invalidate even nonmatching source data', async t => {
  for (const round of [2,3]) { const f = await commentSearchFixture(t); let n=0; f.search.hook = p => { if (p.endsWith('/target/issues/comments') && ++n === round*2-1) f.catalogs.get(10)![0].body = 'PRIVATE-CHANGED'; }; const r = await f.sendSearch(); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /PRIVATE/); }
  const f = await commentSearchFixture(t); let n=0; f.search.hook = p => { if (p.endsWith('/issues/1') && ++n === 5) f.discussions.get('10:1').title = 'PRIVATE-CHANGED'; }; assert.equal((await f.sendSearch()).statusCode, 409);
});

test('HTTP HEAD no-store body query logout and unsupported Demo are enforced without product writes', async t => {
  const f = await commentSearchFixture(t), h = await f.sendSearch(undefined,'HEAD'); assert.equal(h.statusCode, 200); assert.equal(h.body,''); assert.equal(h.headers['cache-control'],'no-store, private'); for (const m of ['GET','HEAD'] as const) assert.equal((await f.sendSearch(undefined,m,{})).statusCode,400); await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers}); assert.equal((await f.sendSearch()).statusCode,401); assert.equal(f.writes().length,0);
  const demo = await createApp({env:{MODE:'demo',...flags},staticRoot:false});t.after(()=>demo.close());const anon=await demo.inject('/api/portal/v1/me');const logged=await demo.inject({method:'POST',url:'/auth/demo',headers:{origin:'http://127.0.0.1:4180',cookie:String(anon.headers['set-cookie']).split(';')[0],'x-csrf-token':anon.json().csrfToken},payload:{login:'lin'}});assert.equal((await demo.inject({url:route+'?q=needle&repos=1',headers:{cookie:String(logged.headers['set-cookie']).split(';')[0]}})).statusCode,422);
});


test('native non200 redirects rate limits unavailable details and network errors never become empty or partial search success', async t => {
  for (const [status, expected] of [[403,404],[404,404],[302,502],[429,503],[500,502]]) { const f=await commentSearchFixture(t); f.search.hook=p=>p.endsWith('/comments/1')?new Response(null,{status}):undefined;const r=await f.sendSearch();assert.equal(r.statusCode,expected,r.body);assert.doesNotMatch(r.body,/plain text/); }
  const f=await commentSearchFixture(t);f.search.hook=p=>{if(p.endsWith('/comments/1'))throw Error('PRIVATE-ERROR');};const r=await f.sendSearch();assert.equal(r.statusCode,502);assert.doesNotMatch(r.body,/PRIVATE/);
});

test('combined capacity includes all repositories and harmless nonmatching kinds; exactly100 comments still need their empty terminal page', async t => {
  const f=await commentSearchFixture(t);f.catalogs.set(10,Array.from({length:100},(_,i)=>({...comment(i+10),body:'other'})));f.catalogs.set(11,[]);const r=await f.sendSearch();assert.equal(r.statusCode,200,r.body);assert.equal(r.json().scannedComments,100);assert.deepEqual(r.json().comments,[]);
  f.catalogs.set(11,[comment(200,'other')]);assert.equal((await f.sendSearch()).statusCode,413);
});

test('late issue unit visibility owner archive or session changes invalidate all private search content', async t => {
  for (const [kind,status] of [['unit',422],['visibility',409],['owner',409],['archive',409],['actor',401],['logout',401]] as const) { const f=await commentSearchFixture(t);f.search.hook=async(_p,_q,n)=>{if(n!==27)return;if(kind==='unit')f.repo.has_issues=false;if(kind==='visibility')f.repo.private=false;if(kind==='owner')f.repo.owner.id=90;if(kind==='archive')f.repo.archived=true;if(kind==='actor')f.state.actor=3;if(kind==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});};const r=await f.sendSearch();assert.equal(r.statusCode,status,kind+r.body);assert.doesNotMatch(r.body,/plain text/); }
});
