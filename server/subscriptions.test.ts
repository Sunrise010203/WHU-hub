import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { SubscriptionContext, subscriptionFlag } from './subscriptions';

const origin = 'http://127.0.0.1:4180', root = '/api/portal/v1/repos/10';
async function fixture(t: { after(fn: () => Promise<void>): void }, enabled = true) {
  const repo: any = { id: 10, owner: { id: 1, login: 'owner' }, name: 'target', private: true, archived: false, permissions: { pull: true, push: false, admin: false } };
  const state = { watching: false, subscribed: false, denied: false, actor: { id: 2, login: 'reader', full_name: 'Reader' }, hook: undefined as undefined | ((p: string, m: string) => Promise<Response | undefined> | Response | undefined) };
  const calls: Array<{ path: string; method: string; body: unknown }> = [];
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), p = u.pathname, m = init?.method || 'GET';
    calls.push({ path: p, method: m, body: init?.body }); const override = await state.hook?.(p, m); if (override) return override;
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'fake-subscription-token', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    if (p === '/api/v1/user') return Response.json(state.actor);
    if (state.denied) return Response.json({ message: 'not found', url: 'http://127.0.0.1:3980/api/swagger' }, { status: 404 });
    if (p === '/api/v1/repositories/10') return Response.json(repo);
    if (p === '/api/v1/repos/owner/target/subscription') {
      if (m === 'PUT') state.watching = true;
      if (m === 'DELETE') { state.watching = false; return new Response(null, { status: 204 }); }
      return state.watching ? Response.json({ subscribed: true, ignored: false, url: 'PRIVATE-URL' }) : Response.json({ message: 'not found', url: 'http://127.0.0.1:3980/api/swagger' }, { status: 404 });
    }
    if (p.endsWith('/issues/1')) return Response.json({ id: 20, number: 1, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
    if (p.endsWith('/issues/2')) return Response.json({ id: 21, number: 2, pull_request: { url: 'PRIVATE-PR' } });
    if (p.endsWith('/issues/1/subscriptions/check')) return Response.json({ subscribed: state.subscribed, ignored: !state.subscribed, url: 'PRIVATE-URL' });
    if (p.endsWith('/issues/1/subscriptions/reader')) { const prior = state.subscribed; state.subscribed = m === 'PUT'; return new Response(null, { status: prior === state.subscribed ? 200 : 201 }); }
    return new Response(null, { status: 404 });
  };
  const config = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'fake', ...(enabled ? { WEB_SUBSCRIPTIONS_ENABLED: 'true' } : {}) };
  const app = await createApp({ env: config, fetch: fetcher, staticRoot: false }); t.after(() => app.close());
  const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), oauthState = new URL(String(start.headers.location)).searchParams.get('state');
  const logged = await app.inject({ url: '/auth/callback?code=fake&state=' + oauthState, headers: { cookie: cookieOf(start) } }); assert.equal(logged.statusCode, 302);
  const cookie = cookieOf(logged), me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  const headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
  const send = (method: any, suffix: string, payload?: any) => app.inject({ method, url: root + suffix, headers, ...(payload === undefined ? {} : { payload }) });
  const writes = () => calls.filter(c => c.path.startsWith('/api/v1/repos/') && c.method !== 'GET');
  return { app, repo, state, calls, headers, send, writes, fetcher };
}
const mutations: Array<[string, string, any?]> = [['PUT', '/subscription', { state: 'watching' }], ['DELETE', '/subscription'], ['PUT', '/issues/1/subscription'], ['DELETE', '/issues/1/subscription']];

test('subscription flag defaults off and rejects ambiguous values', () => {
  assert.equal(subscriptionFlag({}), false); assert.equal(subscriptionFlag({ WEB_SUBSCRIPTIONS_ENABLED: 'true' }), true);
  for (const v of ['TRUE', '', '1', 'yes']) assert.throws(() => subscriptionFlag({ WEB_SUBSCRIPTIONS_ENABLED: v }));
});
test('all six endpoints allow read-only self preferences and only return declared state', async t => {
  const f = await fixture(t);
  assert.deepEqual((await f.send('GET', '/subscription')).json(), { state: 'none' });
  assert.deepEqual((await f.send('PUT', '/subscription', { state: 'watching' })).json(), { state: 'watching' });
  assert.deepEqual((await f.send('DELETE', '/subscription')).json(), { state: 'none' });
  assert.deepEqual((await f.send('GET', '/issues/1/subscription')).json(), { subscribed: false });
  assert.deepEqual((await f.send('PUT', '/issues/1/subscription')).json(), { subscribed: true });
  assert.deepEqual((await f.send('DELETE', '/issues/1/subscription')).json(), { subscribed: false });
  assert.ok(f.writes().every(c => c.body === undefined)); assert.ok(f.writes().some(c => c.path.endsWith('/reader')));
});
test('repeated operations verify native200/201 without duplicate writes per request', async t => {
  const f = await fixture(t); for (let i = 0; i < 2; i++) for (const [m, p, b] of mutations) assert.equal((await f.send(m, p, b)).statusCode, 200);
  assert.equal(f.writes().length, 8);
});
test('archived read-only repositories still permit all personal preference changes', async t => {
  const f = await fixture(t); f.repo.archived = true;
  for (const [m, p, b] of mutations) assert.equal((await f.send(m, p, b)).statusCode, 200);
});
test('default-off module never makes native subscription calls', async t => {
  const f = await fixture(t, false); for (const p of ['/subscription', '/issues/1/subscription']) assert.equal((await f.send('GET', p)).statusCode, 503);
  assert.ok(!f.calls.some(c => c.path.includes('/subscription')));
});
test('all routes reject anonymous access and writes require CSRF/origin', async t => {
  const f = await fixture(t); assert.equal((await f.app.inject(root + '/subscription')).statusCode, 401);
  for (const [method, p, payload] of mutations) assert.equal((await f.app.inject({ method: method as any, url: root + p, headers: { cookie: f.headers.cookie, origin }, ...(payload === undefined ? {} : { payload }) })).statusCode, 403);
  assert.equal(f.writes().length, 0);
});
test('strict input rejects ignored, other users, query parameters, bodies and noncanonical IDs', async t => {
  const f = await fixture(t);
  for (const body of [{ state: 'ignored' }, { state: 'none' }, { state: 'watching', userId: 1 }, { state: 'watching', login: 'owner' }, [], null, {}]) assert.equal((await f.send('PUT', '/subscription', body)).statusCode, 400);
  for (const p of ['/subscription?page=1', '/subscription?x=1&x=2', '/issues/01/subscription', '/issues/0/subscription', '/issues/9007199254740992/subscription']) assert.equal((await f.send('GET', p)).statusCode, 400);
  for (const [m,p] of mutations.filter(v => v[0] === 'DELETE' || v[1].startsWith('/issues'))) assert.equal((await f.send(m,p,{})).statusCode,400);
  assert.equal(f.writes().length, 0);
});
test('all Issue subscription routes reject PR aliases before subscription reads or writes', async t => {
  const f = await fixture(t); for (const method of ['GET', 'PUT', 'DELETE']) assert.equal((await f.send(method, '/issues/2/subscription')).statusCode, 404);
  assert.equal(f.writes().length, 0); assert.ok(!f.calls.some(c => c.path.includes('/issues/2/subscriptions')));
});
test('raw403 cannot become none and ordinary adapter404 behavior stays unchanged', async t => {
  const f = await fixture(t); f.state.hook = p => p.endsWith('/subscription') ? Response.json({ message: 'not found', url: 'http://127.0.0.1:3980/api/swagger' }, { status:403 }) : undefined;
  assert.equal((await f.send('GET','/subscription')).statusCode,404);
  const adapter = new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'',clientSecret:'',portalOrigin:origin},f.fetcher);
  f.state.hook = undefined; await assert.rejects(adapter.request('/api/v1/repos/owner/target/subscription',{user:{id:2,login:'reader',name:'Reader'},accessToken:'fake-subscription-token'}));
});
test('unrecognized native404 bodies never turn into an empty preference', async t => {
  const f = await fixture(t); for (const body of [null, {}, { message: 'different', url:'http://127.0.0.1:3980/api/swagger' }, {message:'not found',url:'https://foreign.invalid'}, {message:'not found',url:'http://127.0.0.1:3980/api/swagger', private:'secret'}]) {
    f.state.hook = p => p.endsWith('/subscription') ? Response.json(body,{status:404}) : undefined;
    const r = await f.send('GET','/subscription'); assert.ok(r.statusCode>=400); assert.ok(!r.body.includes('secret'));
  }
});
for (const issue of [false,true]) test(`malformed or advanced native ${issue?'Issue':'Watch'} state fails closed`, async t => {
  const f=await fixture(t); const suffix=issue?'/subscriptions/check':'/subscription';
  for (const body of [null,[],{}, {subscribed:'true',ignored:false}, {subscribed:true,ignored:true}, {subscribed:false,ignored:false}]) { f.state.hook=p=>p.endsWith(suffix)?Response.json(body):undefined; assert.ok((await f.send('GET',issue?'/issues/1/subscription':'/subscription')).statusCode>=400); }
  f.state.hook=p=>p.endsWith(suffix)?Response.json({subscribed:false,ignored:true}):undefined;
  const r=await f.send('GET',issue?'/issues/1/subscription':'/subscription'); assert.equal(r.statusCode,issue?200:422);
});
test('revoked repositories never produce none or permit personal writes', async t => {
  const f=await fixture(t); f.state.denied=true;
  assert.equal((await f.send('GET','/subscription')).statusCode,404); for(const [m,p,b] of mutations) assert.equal((await f.send(m,p,b)).statusCode,404); assert.equal(f.writes().length,0);
});
test('revocation between absent404 and final authorization suppresses none', async t => {
  const f=await fixture(t); f.state.hook=p=>{ if(p.endsWith('/subscription')) f.state.denied=true; return undefined; };
  assert.equal((await f.send('GET','/subscription')).statusCode,404);
});
for (const change of ['actor','namespace','ownerId','visibility']) test(`${change} changes during a read do not disclose stored state`, async t=>{
  const f=await fixture(t); f.state.hook=p=>{ if(p.endsWith('/subscription')) { if(change==='actor') f.state.actor.id=3; if(change==='namespace') f.repo.name='changed'; if(change==='ownerId') f.repo.owner.id=9; if(change==='visibility') f.repo.private=false; } return undefined; };
  const r=await f.send('GET','/subscription'); assert.ok([401,409].includes(r.statusCode),r.body);
});
for(const mode of ['timeout','wrong-status','wrong-readback','final-revocation']) test(`single ${mode} write outcome is uncertain with no retry`,async t=>{
  const f=await fixture(t); f.state.hook=(p,m)=>{ if(p.endsWith('/subscription')&&m==='PUT') { if(mode==='timeout') throw Error('PRIVATE-UPSTREAM'); if(mode==='wrong-status') return new Response(null,{status:202}); if(mode==='wrong-readback') return Response.json({subscribed:true,ignored:false}); if(mode==='final-revocation') { f.state.watching=true; f.state.denied=true; return Response.json({subscribed:true,ignored:false}); } } return undefined; };
  const r=await f.send('PUT','/subscription',{state:'watching'}); assert.equal(r.statusCode,409,r.body); assert.equal(r.json().error.code,'SUBSCRIPTION_WRITE_UNCERTAIN'); assert.ok(!r.body.includes('PRIVATE')); assert.equal(f.writes().length,1);
});
test('logout before a write stops it; logout after a write gives uncertainty',async t=>{
  for(const after of [false,true]) { const f=await fixture(t); let done=false; f.state.hook=async(p,m)=>{ if(!done&&((!after&&p.endsWith('/issues/1'))||(after&&m==='PUT'&&p.endsWith('/subscription')))) {done=true; await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});} return undefined; };
    const r=await f.send('PUT',after?'/subscription':'/issues/1/subscription',after?{state:'watching'}:undefined); assert.equal(r.statusCode,after?409:401,r.body); assert.equal(f.writes().length,after?1:0);
  }
});
test('4KiB request and4MiB streamed native response limits are enforced',async t=>{
  const f=await fixture(t); assert.equal((await f.send('PUT','/subscription',{state:'watching',padding:'x'.repeat(5000)})).statusCode,413);
  f.state.hook=p=>p.endsWith('/subscription')?new Response('x'.repeat(4*1024*1024+1)):undefined; assert.equal((await f.send('GET','/subscription')).statusCode,413); assert.equal(f.writes().length,0);
});
test('private audit failure after verified native mutation is uncertain',async t=>{
  const f=await fixture(t), adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'',clientSecret:'',portalOrigin:origin},f.fetcher), identity={user:{id:2,login:'reader',name:'Reader'},accessToken:'fake-subscription-token'};
  const c=await SubscriptionContext.open(adapter,10,async()=>({identity,repo:await adapter.repo(identity,10)}),()=>{throw Error('PRIVATE-AUDIT');});
  await assert.rejects(c.change(undefined,true),(e:any)=>e.code==='SUBSCRIPTION_WRITE_UNCERTAIN'); assert.equal(f.writes().length,1);
});
test('demo rejects subscription features even when explicitly enabled',async t=>{
  const app=await createApp({env:{MODE:'demo',NODE_ENV:'test',PORTAL_ORIGIN:origin,WEB_SUBSCRIPTIONS_ENABLED:'true'},staticRoot:false}); t.after(()=>app.close());
  const a=await app.inject('/api/portal/v1/me'), cookie=String(a.headers['set-cookie']).split(';')[0];
  const login=await app.inject({method:'POST',url:'/auth/demo',headers:{cookie,origin,'x-csrf-token':a.json().csrfToken},payload:{login:'lin'}});
  assert.equal(login.statusCode,200,login.body);
  const logged=String(login.headers['set-cookie']).split(';')[0]; assert.equal((await app.inject({url:root+'/subscription',headers:{cookie:logged}})).statusCode,422);
});
test('namespace change during Issue validation prevents every native mutation',async t=>{
  const f=await fixture(t); f.state.hook=p=>{if(p.endsWith('/issues/1')) f.repo.name='changed'; return undefined;};
  assert.equal((await f.send('PUT','/issues/1/subscription')).statusCode,409); assert.equal(f.writes().length,0);
});
test('native request refusal is not automatically retried or fabricated as success',async t=>{
  const f=await fixture(t); for(const status of [401,403,404,422,429]) {f.state.hook=(p,m)=>m==='PUT'&&p.endsWith('/subscription')?Response.json({message:'PRIVATE-ERROR'},{status}):undefined;
    const before=f.writes().length,r=await f.send('PUT','/subscription',{state:'watching'}); assert.equal(r.statusCode,status===403?404:status===429?503:status); assert.equal(f.writes().length,before+1); assert.ok(!r.body.includes('PRIVATE-ERROR'));
  }
});
test('missing or failed Issue checks are not converted into subscribed false',async t=>{
  const f=await fixture(t); for(const status of [404,500]) {f.state.hook=p=>p.endsWith('/subscriptions/check')?new Response(null,{status}):undefined; const r=await f.send('GET','/issues/1/subscription'); assert.equal(r.statusCode,status===404?404:502); assert.ok(!r.body.includes('"subscribed":false'));}
});
test('Issue mutation unexpected statuses, body or readback are uncertain and never retried',async t=>{
  for(const mode of ['status','body','readback','timeout']) {const f=await fixture(t); f.state.hook=(p,m)=>{if(p.endsWith('/subscriptions/reader')&&m==='PUT') {if(mode==='timeout') throw Error('PRIVATE'); if(mode==='status') return new Response(null,{status:204}); if(mode==='body') return Response.json({private:'PRIVATE'},{status:201}); return new Response(null,{status:201});} return undefined;};
    const r=await f.send('PUT','/issues/1/subscription'); assert.equal(r.statusCode,409); assert.equal(r.json().error.code,'SUBSCRIPTION_WRITE_UNCERTAIN'); assert.equal(f.writes().length,1); assert.ok(!r.body.includes('PRIVATE'));
  }
});
test('successful private audit records only actor/resource IDs and actions',async t=>{
  const f=await fixture(t), adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'',clientSecret:'',portalOrigin:origin},f.fetcher), identity={user:{id:2,login:'reader',name:'Reader'},accessToken:'fake-subscription-token'}, events:unknown[][]=[];
  const c=await SubscriptionContext.open(adapter,10,async()=>({identity,repo:await adapter.repo(identity,10)}),(...args)=>{events.push(args);});
  await c.change(1,true); assert.deepEqual(events,[['issue_subscription.subscribe',10,2,'1']]);
});
test('unknown native context identity or archive flags fail before writes',async t=>{
  for(const mode of ['owner','archive','id']) { const f=await fixture(t); if(mode==='owner') delete f.repo.owner.id; if(mode==='archive') delete f.repo.archived; if(mode==='id') f.repo.id=99; assert.ok((await f.send('PUT','/subscription',{state:'watching'})).statusCode>=400); assert.equal(f.writes().length,0); }
});
test('GET bodies ignored by Fastify parsing are still explicitly rejected',async t=>{
  const f=await fixture(t); for(const p of ['/subscription','/issues/1/subscription']) {
    const r=await f.app.inject({method:'GET',url:root+p,headers:f.headers,payload:{userId:1}}); assert.equal(r.statusCode,400,r.body);
  }
  assert.ok(!f.calls.some(c=>c.path.includes('/subscription')));
});
