import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { setSocialFixtureVisibility } from './verify-social-gate';

export async function prepareSocialListFixture(adapter: GiteaAdapter, owner: Identity, member: Identity, peers: Identity[]) {
  assert.equal(peers.length, 20);
  for (const peer of [owner, ...peers]) {
    assert.equal((await adapter.request(`/api/v1/user/following/${peer.user.login}`, member, { method: 'PUT' })).status, 204);
    assert.equal((await adapter.request(`/api/v1/user/following/${member.user.login}`, peer, { method: 'PUT' })).status, 204);
  }
}
export async function verifySocialListsGate(adapter: GiteaAdapter, owner: Identity, member: Identity, peers: Identity[], passwords: Map<string, string>, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const get = async (suffix: string, actor = member) => { const r = await fetch(adapter.config.giteaUrl + '/api/v1/' + suffix, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken } }); const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null, total: r.headers.get('x-total-count') }; };
  try {
    const spec = await adapter.request<any>('/swagger.v1.json', owner); observations.schema = Object.fromEntries(Object.entries(spec.data.paths).filter(([p]) => p === '/user/followers' || p === '/user/following'));
    await prepareSocialListFixture(adapter, owner, member, peers);
    for (const kind of ['following', 'followers']) {
      const pages = []; for (let page = 1; page <= 3; page++) pages.push(await get(`user/${kind}?page=${page}&limit=20`)); observations[kind] = pages;
      assert.deepEqual(pages.map(p => p.status), [200, 200, 200]); assert.deepEqual(pages.map(p => p.data.length), [20, 1, 0]); assert.deepEqual(pages.flatMap(p => p.data.map((u: any) => u.id)).sort((a: number,b: number) => a-b), [owner, ...peers].map(u => u.user.id).sort((a,b)=>a-b));
    }
    checks.push('own following/followers authenticated native windows are 20/1/0 and identity-specific');
    const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    try {
      const page = await browser.newPage(); await page.goto(adapter.config.giteaUrl + '/user/login'); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(owner.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(owner.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.waitForURL(u => !u.pathname.includes('/login'));
      observations.visibility = {};
      for (const visibility of ['limited', 'private', 'public']) {
        await setSocialFixtureVisibility(page, adapter.config.giteaUrl, visibility);
        const profile = await get('users/' + owner.user.login), ownProfile = await get('users/' + owner.user.login, owner), lists: Record<string, any> = {};
        for (const kind of ['following', 'followers']) lists[kind] = [await get(`user/${kind}?page=1&limit=20`), await get(`user/${kind}?page=2&limit=20`)];
        observations.visibility[visibility] = { profile, ownProfile, lists }; assert.equal(ownProfile.data.visibility, visibility); assert.equal(profile.status, 200); assert.equal(profile.data.visibility, visibility);
      }
    } finally { await browser.close(); }
    checks.push('limited/private/public detail and native relationship exposure observed independently');
    const unauth = await fetch(adapter.config.giteaUrl + '/api/v1/user/followers', { redirect: 'manual' }); observations.unauthenticated = unauth.status; assert.equal(unauth.status, 403);
    for (const kind of ['following', 'followers']) assert.equal((await get(`user/${kind}?page=1&limit=20`, owner)).data.length, 1);
    checks.push('anonymous denied and another actor cannot reuse the same own-window endpoint'); completed = true;
    return `Social lists native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'social-lists-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY', realProductOAuth: false }, null, 2)); }
}
