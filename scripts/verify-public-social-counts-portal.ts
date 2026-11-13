// Real OAuth and native fixture writes only; no product graph writes or new UI.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { prepareSocialListFixture } from './verify-social-lists-gate';
import { setSocialFixtureVisibility } from './verify-social-gate';

export async function verifyPublicSocialCountsPortal(adapter: GiteaAdapter, owner: Identity, member: Identity, peers: Identity[], passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], writes: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup';
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Public social count acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_LISTS_ENABLED: 'true', WEB_SOCIAL_PUBLIC_LISTS_ENABLED: 'true', WEB_SOCIAL_COUNTS_ENABLED:'true', WEB_SOCIAL_PUBLIC_COUNTS_ENABLED:'true', WEB_SOCIAL_WRITE_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'public-counts-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; if (p.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) writes.push(method + ' ' + p); return fetch(url, init);
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(25000); page.on('pageerror', e => errors.push(e.message));
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const route = (actor: Identity) => '/social/users/' + actor.user.login + '/counts';
  const get = async (s: Awaited<ReturnType<typeof login>>, suffix: string, status = 200) => { const r = await s.page.request.get(api + suffix); assert.equal(r.status(), status, (await r.text()).slice(0, 180)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const relation = async (actor: Identity, target: Identity, method: 'PUT' | 'DELETE') => { assert.equal((await adapter.request('/api/v1/user/following/' + target.user.login, actor, { method })).status, 204); };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS public social counts OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    await step('independent exact-four-scope OAuth actors count valid empty other-public-user collections',async()=>{
      for(const [session,source] of [[a,member],[b,owner]] as const){const r=await get(session,route(source));assert.equal(r.user.id,source.user.id);assert.equal(r.followingCount,0);assert.equal(r.followersCount,0);assert.deepEqual(r.coverage,{scope:'visible-public-users',complete:true});}
    });
    await prepareSocialListFixture(adapter,owner,member,peers);
    const nativeIds=async(kind:string)=>{const ids:number[]=[];for(let page=1;page<=3;page++)ids.push(...(await adapter.request<any[]>(`/api/v1/users/${member.user.login}/${kind}?page=${page}&limit=20`,owner)).data.map(u=>u.id));return ids.sort((a,b)=>a-b);};
    const before={following:await nativeIds('following'),followers:await nativeIds('followers')};
    const expectCounts=async(s:Awaited<ReturnType<typeof login>>,source:Identity,following:number,followers=following)=>{const r=await get(s,route(source));assert.equal(r.user.id,source.user.id);assert.equal(r.followingCount,following);assert.equal(r.followersCount,followers);assert.deepEqual(r.coverage,{scope:'visible-public-users',complete:true});assert.equal(r.nonAtomic,true);assert.doesNotMatch(JSON.stringify(r),/email|visibility|avatar|html_url|total|excluded|nativeCount|https?:/);assert.equal(Object.hasOwn(r,'users'),false);return r;};
    await step('full21 per direction includes public viewer and opposite actor sees1; canonical source identity and old counts shape preserved',async()=>{
      await expectCounts(a,member,21);await expectCounts(b,owner,1);const canonical=await get(a,route(member).replace(member.user.login,member.user.login.toUpperCase()));assert.equal(canonical.user.login,member.user.login);await get(b,route(member),404);const own=await get(b,'/social/counts');assert.equal(own.followingCount,21);assert.equal(Object.hasOwn(own,'user'),false);evidence.publicViewerCounted=true;evidence.completeCounts=[21,21];
    });
    await step('native limited private source still200 but portal404; private viewer is excluded without self exemption and public restore recounts',async()=>{
      for(const visibility of ['limited','private']){await setSocialFixtureVisibility(b.page,adapter.config.giteaUrl,visibility);assert.equal((await adapter.request<any[]>('/api/v1/users/'+member.user.login+'/following?page=1&limit=20',owner)).status,200);await get(a,route(member),404);await expectCounts(b,owner,0);}
      await setSocialFixtureVisibility(b.page,adapter.config.giteaUrl,'public');
      for(const visibility of ['limited','private']){await setSocialFixtureVisibility(a.page,adapter.config.giteaUrl,visibility);await get(b,route(owner),404);await expectCounts(a,member,20);}
      await setSocialFixtureVisibility(a.page,adapter.config.giteaUrl,'public');await expectCounts(a,member,21);await expectCounts(b,owner,1);evidence.sourceAndViewerPrivacyEnforced=true;evidence.nativePrivateSourceStill200=true;
    });
    await step('actual following and follower removal changes counts independently and explicit fixture restoration preserves native membership',async()=>{
      await relation(member,peers[0],'DELETE');await expectCounts(a,member,20,21);await relation(peers[0],member,'DELETE');await expectCounts(a,member,20);await relation(member,peers[0],'PUT');await relation(peers[0],member,'PUT');await expectCounts(a,member,21);for(const kind of ['following','followers'] as const)assert.deepEqual(await nativeIds(kind),before[kind]);evidence.membershipRestored=true;
    });
    await step('strict GET HEAD query body CSRF no-write and actual logout leave current other actor authorized with zero product API writes',async()=>{
      const path=route(member);for(const query of ['page=1','actor=1','limit=20','x=1&x=2'])await get(a,path+'?'+query,400);for(const method of ['GET','HEAD'])assert.equal((await a.page.request.fetch(api+path,{method,headers:{'Content-Type':'application/json'},data:'{}'})).status(),400);const head=await a.page.request.head(api+path);assert.equal(head.status(),200);assert.equal((await head.body()).length,0);assert.equal((await a.page.request.post(api+path,{headers:a.headers,data:{}})).status(),404);assert.equal((await a.page.request.post(api+path,{data:{}})).status(),403);assert.equal((await a.page.request.post(api+'/social/following/'+member.user.login,{headers:a.headers,data:{}})).status(),503);assert.equal((await a.page.request.post(origin+'/auth/logout',{headers:a.headers})).status(),200);await get(a,path,401);await expectCounts(b,owner,1);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    });
    completed = true; return `Public social counts real OAuth: ${checks.length} groups`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'public-social-counts-portal.json'), JSON.stringify({ completed, phase, checks, evidence, exactScopes: OAUTH_SCOPES, nativeApiWritesByProduct: writes, errors, newUi: false, realOAuth: true, mocked: false, seededBusinessRows: false, scope: 'REAL_FOUR_SCOPE_OAUTH_API_ONLY' }, null, 2)); }
}
