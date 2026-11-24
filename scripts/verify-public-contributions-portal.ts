import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import { setSocialFixtureVisibility } from './verify-social-gate';

export async function verifyPublicContributionsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, root = origin + '/api/portal/v1', checks: string[] = [];
  const publicRepo = await service.create(owner, { name: 'contributions-public', description: '', visibility: 'campus' });
  const privateRepo = await service.create(owner, { name: 'contributions-private', description: '', visibility: 'private' });
  for (const repo of [publicRepo, privateRepo]) await service.setMember(owner, repo, member.user.login, 'write');
  const nativeRepo = (repo: typeof publicRepo) => `/repos/${repo.owner}/${repo.name}`;
  const native = async (suffix: string, method: string, body?: unknown, actor = owner) => (await adapter.request<any>('/api/v1' + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const oauth = await native('/user/applications/oauth2', 'POST', { name: 'Isolated public contributions', confidential_client: true, redirect_uris: [origin + '/auth/callback'] });
  const nativeIssue = () => native(nativeRepo(publicRepo) + '/issues', 'POST', { title: 'Not created by the portal' }, member);
  await nativeIssue();
  await native('/user/settings', 'PATCH', { hide_activity: false }, member);
  await native(nativeRepo(publicRepo) + '/branches', 'POST', { old_branch_name: 'main', new_branch_name: 'contribution-branch' });
  await native(nativeRepo(publicRepo) + '/contents/NOTE.txt', 'POST', { branch: 'contribution-branch', message: 'Fixture only', content: 'cHJpdmF0ZSBmaXh0dXJlCg==' });
  let upstreamFailure = false, incomplete = false, chartWrites = 0;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_PUBLIC_CONTRIBUTIONS_ENABLED: 'true', PUBLIC_CONTRIBUTIONS_READ_TOKEN: reader.accessToken, PUBLIC_CONTRIBUTIONS_DB_PATH: path.join(work, 'public-contributions.sqlite') }, staticRoot: false, fetch: async (url, init) => {
    const address = new URL(String(url)), authorization = new Headers(init?.headers).get('Authorization');
    if (authorization === `Bearer ${reader.accessToken}` && init?.method && init.method !== 'GET') chartWrites++;
    if (address.pathname.endsWith('/activities/feeds') && upstreamFailure) return new Response(null, { status: 500 });
    const response = await fetch(url, init);
    if (address.pathname.endsWith('/activities/feeds') && incomplete) { const headers = new Headers(response.headers); headers.delete('x-total-count'); return new Response(response.body, { status: response.status, headers }); }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (loginName: string, expectedId?: number) => {
    const page = await (await browser.newContext()).newPage();
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(response => response.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(loginName);
    await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(loginName)!);
    await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    if (await Promise.race([callback.then(() => false), consent.waitFor({ state: 'visible' }).then(() => true)])) await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(root + '/me')).json();
    assert.equal(me.user.login, loginName); if (expectedId) assert.equal(me.user.id, expectedId);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  let completed = false;
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const student = await login(member.user.login, member.user.id), admin = await login(owner.user.login, owner.user.id), stranger = await login('sandbox-scanner');
    const chart = async (viewer = student, status = 200) => {
      const response = await viewer.page.request.get(root + `/social/users/${member.user.login}/contributions`);
      assert.equal(response.status(), status, await response.text()); assert.equal(response.headers()['cache-control'], 'no-store, private');
      const body = await response.json();
      if (status === 200) { assert.equal(body.days.length, 30); assert.deepEqual(Object.keys(body).sort(), ['days', 'from', 'scope', 'through', 'timezone']); }
      else assert.equal(body.days, undefined);
      return body;
    };
    const create = async (repo = publicRepo, kind = 'issues', extra: object = {}) => {
      const response = await student.page.request.post(root + `/repos/${repo.id}/${kind}`, { headers: student.headers, data: { title: 'Portal fixture', ...extra } });
      assert.equal(response.status(), 200, await response.text()); return response.json();
    };
    const count = async (viewer = student) => (await chart(viewer)).days.reduce((total: number, row: { count: number | null }) => total + (row.count ?? 0), 0);
    const step = async (label: string, run: () => Promise<void>) => { await run(); checks.push(label); console.log('PASS public contributions OAuth: ' + label); };
    let issue: { number: number };
    await step('counts portal issue and PR identically across self, owner and outsider, excluding private and native activity', async () => {
      assert.equal(await count(), 0);
      issue = await create();
      await create(publicRepo, 'pulls', { base: 'main', head: 'contribution-branch' });
      await create(privateRepo);
      await nativeIssue();
      assert.equal(await count(), 2);
      assert.deepEqual(await chart(student), await chart(admin));
      assert.deepEqual(await chart(student), await chart(stranger));
    });
    await step('hidden activity never recorded; current hidden and private profile excluded for all viewers', async () => {
      await native('/user/settings', 'PATCH', { hide_activity: true }, member);
      await create();
      for (const viewer of [student, admin, stranger]) assert.equal(await count(viewer), 0);
      await native('/user/settings', 'PATCH', { hide_activity: false }, member);
      assert.equal(await count(), 2);
      for (const visibility of ['limited', 'private']) { await setSocialFixtureVisibility(student.page, adapter.config.giteaUrl, visibility); await chart(student, 404); await chart(stranger, 404); }
      await setSocialFixtureVisibility(student.page, adapter.config.giteaUrl, 'public');
      assert.equal(await count(), 2);
    });
    await step('target deletion and repository private round trip remove old contributions', async () => {
      await native(nativeRepo(publicRepo) + '/issues/' + issue.number, 'DELETE');
      assert.equal(await count(), 1);
      await native(nativeRepo(publicRepo), 'PATCH', { private: true }); assert.equal(await count(), 0);
      await native(nativeRepo(publicRepo), 'PATCH', { private: false }); assert.equal(await count(stranger), 0);
      await create(); assert.equal(await count(stranger), 1);
    });
    await step('missing coverage and native failure return unavailable without numerical results', async () => {
      incomplete = true; await chart(student, 503); incomplete = false;
      upstreamFailure = true; await chart(student, 503); upstreamFailure = false;
      assert.equal(await count(), 1); assert.equal(chartWrites, 0);
    });
    completed = true;
    return `Public contributions real OAuth: ${checks.length} groups`;
  } finally {
    await browser.close(); await app.close();
    writeFileSync(path.join(work, 'public-contributions-portal.json'), JSON.stringify({ completed, checks, nativeWritesByPublicReader: chartWrites, realOAuth: true }, null, 2));
  }
}
