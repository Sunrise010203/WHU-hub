import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { prepareSocialListFixture } from './verify-social-lists-gate';
import { setSocialFixtureVisibility } from './verify-social-gate';

export async function verifyPublicSocialListsGate(adapter: GiteaAdapter, owner: Identity, member: Identity, peers: Identity[], passwords: Map<string, string>, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const get = async (login: string, kind: string, page: number) => { const r = await adapter.request<any[]>(`/api/v1/users/${login}/${kind}?page=${page}&limit=20`, owner); return { status: r.status, users: r.data.map(u => ({ id: u.id, login: u.login, visibility: u.visibility, type: u.type })) }; };
  try {
    await prepareSocialListFixture(adapter, owner, member, peers);
    for (const kind of ['following', 'followers']) { const pages = []; for (let n = 1; n <= 3; n++) pages.push(await get(member.user.login, kind, n)); observations[kind] = pages; assert.deepEqual(pages.map(p => p.users.length), [20, 1, 0]); assert.deepEqual(pages.flatMap(p => p.users.map(u => u.id)).sort((a, b) => a - b), [owner, ...peers].map(p => p.user.id).sort((a, b) => a - b)); }
    checks.push('other-user following and followers native windows are20/1/0 and include the public viewer');
    const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
    try {
      const page = await browser.newPage(); await page.goto(adapter.config.giteaUrl + '/user/login'); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(member.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(member.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.waitForURL(u => !u.pathname.includes('/login'));
      observations.sourcePrivacy = {};
      for (const visibility of ['limited', 'private', 'public']) {
        await setSocialFixtureVisibility(page, adapter.config.giteaUrl, visibility);
        const raw = await fetch(adapter.config.giteaUrl + `/api/v1/users/${member.user.login}/following?page=1&limit=20`, { redirect: 'manual', headers: { Authorization: 'Bearer ' + owner.accessToken } });
        observations.sourcePrivacy[visibility] = { status: raw.status, data: await raw.json() }; assert.equal((await adapter.request<any>('/api/v1/user', member)).data.visibility, visibility);
      }
    } finally { await browser.close(); }
    checks.push('limited private and public source list exposure recorded without assuming native privacy enforcement');
    await adapter.request('/api/v1/user/following/' + peers[0].user.login, member, { method: 'DELETE' }); assert.equal((await get(member.user.login, 'following', 1)).users.length, 20); assert.equal((await get(member.user.login, 'following', 2)).users.length, 0);
    await adapter.request('/api/v1/user/following/' + peers[0].user.login, member, { method: 'PUT' }); assert.equal((await get(member.user.login, 'following', 2)).users.length, 1);
    await adapter.request('/api/v1/user/following/' + member.user.login, peers[0], { method: 'DELETE' }); assert.equal((await get(member.user.login, 'followers', 2)).users.length, 0); await adapter.request('/api/v1/user/following/' + member.user.login, peers[0], { method: 'PUT' }); assert.equal((await get(member.user.login, 'followers', 2)).users.length, 1);
    observations.restored = true; checks.push('actual relation removals affect each other-user direction and fixture restores both'); completed = true;
    return `Public social lists native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'public-social-lists-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
