import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifySubscriptions(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, password: string, work: string) {
  const checks: string[] = []; let completed = false; const ids: Record<string, number> = {};
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  try {
    const reader = await context.newPage(); await reader.goto(portal + '/auth/login');
    await reader.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(member.user.login);
    await reader.getByLabel(/^(密码|Password)$/).fill(password); await reader.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const authorize = reader.getByRole('button', { name: /授权|Authorize/ }); await Promise.race([reader.waitForURL(portal + '/'), authorize.waitFor()]); if (new URL(reader.url()).origin !== portal) await authorize.click(); await reader.waitForURL(portal + '/');
    const ownerMe = await (await page.request.get(portal + '/api/portal/v1/me')).json(), memberMe = await (await reader.request.get(portal + '/api/portal/v1/me')).json(); assert.equal(memberMe.user.id, member.user.id);
    const repo = await service.create(owner, { name: 'isolated-oauth-subscriptions', description: 'Disposable personal subscriptions', visibility: 'private' });
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, url = `${portal}/api/portal/v1/repos/${repo.id}`;
    await service.setMember(owner, repo, member.user.login, 'read'); assert.equal((await adapter.repo(member, repo.id)).permissions.write, false);
    const issue = await service.open(owner, repo, 'issues', { title: 'Subscription OAuth fixture', body: 'PRIVATE-SUBSCRIPTION-BODY' }), p = `/issues/${issue.number}/subscription`;
    ids.repoId = repo.id; ids.number = issue.number;
    const call = async (actor: Page, method: string, suffix: string, data?: unknown, status = 200) => {
      const me = actor === page ? ownerMe : memberMe;
      const r = await actor.request.fetch(url + suffix, { method, headers: { Origin: portal, 'X-CSRF-Token': me.csrfToken }, ...(data === undefined ? {} : { data }) });
      assert.equal(r.status(), status, `${method} ${suffix}: ${await r.text()}`); return r.json();
    };
    const ownerWatch = await call(page, 'GET', '/subscription'), ownerIssue = await call(page, 'GET', p);
    await call(reader, 'DELETE', '/subscription'); assert.deepEqual(await call(reader, 'GET', '/subscription'), { state: 'none' });
    for (let i = 0; i < 2; i++) assert.deepEqual(await call(reader, 'PUT', '/subscription', { state: 'watching' }), { state: 'watching' });
    assert.deepEqual(await call(reader, 'GET', '/subscription'), { state: 'watching' });
    for (let i = 0; i < 2; i++) assert.deepEqual(await call(reader, 'DELETE', '/subscription'), { state: 'none' });
    assert.deepEqual(await call(page, 'GET', '/subscription'), ownerWatch);
    checks.push('three Watch endpoints with true OAuth read-only member, exact none404 decoding, repeat operations and owner isolation');
    assert.deepEqual(await call(reader, 'GET', p), { subscribed: false });
    for (let i = 0; i < 2; i++) assert.deepEqual(await call(reader, 'PUT', p), { subscribed: true });
    assert.deepEqual(await call(reader, 'GET', p), { subscribed: true });
    for (let i = 0; i < 2; i++) assert.deepEqual(await call(reader, 'DELETE', p), { subscribed: false });
    assert.deepEqual(await call(page, 'GET', p), ownerIssue);
    checks.push('three Issue subscription endpoints with first201/repeat200 native writes, verified readbacks and owner isolation');
    await call(reader, 'PUT', '/subscription', { state: 'ignored' }, 400);
    await call(reader, 'PUT', '/subscription', { state: 'watching', userId: owner.user.id }, 400);
    await call(reader, 'GET', p + '?userId=' + owner.user.id, undefined, 400);
    await call(reader, 'GET', '/subscription', { userId: owner.user.id }, 400);
    await call(reader, 'PUT', p, { login: owner.user.login }, 400);
    const noCsrf = await reader.request.put(url + '/subscription', { headers: { Origin: portal }, data: { state: 'watching' } }); assert.equal(noCsrf.status(), 403);
    const anon = await browser.newContext(); try { assert.equal((await anon.request.get(url + '/subscription')).status(), 401); } finally { await anon.close(); }
    const foreign = await service.create(owner, { name: 'isolated-oauth-subscriptions-foreign', description: '', visibility: 'private' });
    assert.equal((await reader.request.get(`${portal}/api/portal/v1/repos/${foreign.id}/subscription`)).status(), 404);
    checks.push('anonymous, CSRF, other-user fields, ignored state, unknown query and foreign repository are rejected');
    await adapter.request(root + '/branches', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ new_branch_name: 'subscriptions-pr', old_branch_name: 'main' }) });
    await adapter.request(root + '/contents/subscription-fixture.txt', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branch: 'subscriptions-pr', content: Buffer.from('Synthetic non-executable fixture').toString('base64'), message: 'Fixture' }) });
    const pull = await service.open(owner, repo, 'pulls', { title: 'Subscription PR alias', body: '', head: 'subscriptions-pr', base: 'main' }); ids.pullNumber = pull.number;
    for (const method of ['GET', 'PUT', 'DELETE']) await call(reader, method, `/issues/${pull.number}/subscription`, undefined, 404);
    checks.push('real native PR aliases are refused on all three Issue subscription routes');
    await adapter.request(root, owner, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: true }) });
    await call(reader, 'PUT', '/subscription', { state: 'watching' }); await call(reader, 'DELETE', '/subscription'); await call(reader, 'PUT', p); await call(reader, 'DELETE', p);
    const after = (await adapter.request<any>(root + `/issues/${issue.number}`, owner)).data; for (const key of ['title', 'body', 'state'] as const) assert.equal(after[key], issue[key]);
    assert.deepEqual(await call(page, 'GET', '/subscription'), ownerWatch); assert.deepEqual(await call(page, 'GET', p), ownerIssue);
    checks.push('archived repository personal changes succeed without changing Issue content or owner preferences');
    const legacy = await call(reader, 'GET', `/issues/${issue.number}`);
    for (const key of ['number', 'title', 'body', 'state', 'author'] as const) assert.deepEqual(legacy[key], issue[key]);
    await reader.goto(`${portal}/repo/${repo.id}/issues/${issue.number}`);
    await reader.getByRole('heading', { name: `${issue.title} #${issue.number}`, exact: true }).waitFor();
    await reader.locator('.collab-card').getByText(issue.body, { exact: true }).waitFor();
    await reader.screenshot({ path: path.join(work, 'oauth-subscriptions-a-workspace.png'), fullPage: true });
    checks.push('A merged workspace still renders the ordinary Issue for a read-only OAuth member after archived personal preference writes');
    await service.setMember(owner, repo, member.user.login, null);
    for (const suffix of ['/subscription', p]) for (const method of ['GET', 'PUT', 'DELETE']) {
      const result = await call(reader, method, suffix, method === 'PUT' && suffix === '/subscription' ? { state: 'watching' } : undefined, 404);
      assert.ok(!JSON.stringify(result).includes('PRIVATE-SUBSCRIPTION-BODY'));
    }
    checks.push('revoked OAuth identity is denied every next subscription operation, including Watch GET instead of fake none');
    completed = true; return `B two-state subscriptions: ${checks.length} real OAuth groups covering six endpoints`;
  } finally { await context.close(); writeFileSync(path.join(work, 'portal-subscriptions-v2-report.json'), JSON.stringify({ completed, realOAuth: true, realGitea: true, checks, ids, endpointCount: 6, productionEnabled: false, frontendImplemented: false, modelOrRunnerUsed: false }, null, 2)); }
}
