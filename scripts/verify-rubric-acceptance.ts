import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyRubricAcceptance(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1';
  const evidence: Record<string, unknown> = {}, checks: string[] = [];
  const realRequests: { route: string; method: string; status: number }[] = [];
  const repo = await service.create(owner, { name: 'rubric-disposable', description: 'Isolated rubric acceptance fixture', visibility: 'private' });
  const nativeRoot = `/api/v1/repos/${repo.owner}/${repo.name}`, pageRoot = `/repo/${repo.id}`, apiRoot = `/repos/${repo.id}`;
  const native = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(nativeRoot + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const appData = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Rubric isolated acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: {
    MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl,
    GITEA_CLIENT_ID: appData.client_id, GITEA_CLIENT_SECRET: appData.client_secret,
    WEB_REFS_ENABLED: 'true', WEB_REF_MANAGEMENT_ENABLED: 'true',
    WEB_RELEASES_ENABLED: 'true', WEB_RELEASE_PUBLISH_ENABLED: 'true', WEB_NOTIFICATIONS_ENABLED: 'true',
    SECURITY_DB_PATH: path.join(work, 'rubric-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'rubric-campus.sqlite'),
    AGENT_ENABLED: 'false'
  } });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage();
    const redirect = await page.request.get(origin + '/auth/login', { maxRedirects: 0 });
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(redirect.headers().location);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login);
    await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);
    await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302);
    await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json();
    assert.equal(me.user.id, actor.user.id);
    return { page, me, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const remote = adapter.config.giteaUrl + '/' + repo.owner + '/' + repo.name + '.git';
  const git = (actor: Identity, args: string[], cwd = work) => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env,
    GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: '', GIT_CONFIG_KEY_1: 'http.extraHeader',
    GIT_CONFIG_VALUE_1: 'Authorization: Basic ' + Buffer.from(actor.user.login + ':' + passwords.get(actor.user.login)).toString('base64'),
    GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never'
  } });
  const pass = (name: string) => { checks.push(name); console.log('PASS rubric: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    await service.setMember(owner, repo, reader.user.login, 'read');
    const previous = (await native('/branches/main')).commit.id;
    await native('/contents/rubric.txt', 'POST', { branch: 'main', message: 'Advance default branch', content: Buffer.from('main fixture\n').toString('base64') });
    const head = (await native('/branches/main')).commit.id;
    assert.notEqual(previous, head);
    const a = await login(owner), b = await login(reader), page = a.page;
    const roles = await adapter.repo(reader, repo.id);
    assert.deepEqual([roles.permissions.read, roles.permissions.write, roles.permissions.admin], [true, false, false]);
    const clone = path.join(work, 'reader-clone');
    assert.equal(git(reader, ['clone', '--quiet', remote, clone]).status, 0, 'read-only Git clone');
    assert.equal(git(reader, ['-c', 'user.name=Rubric Reader', '-c', 'user.email=reader@example.invalid', 'commit', '--allow-empty', '-m', 'Isolated denied push fixture'], clone).status, 0);
    const push = git(reader, ['push', 'origin', 'HEAD:refs/heads/rubric-reader-denied'], clone);
    assert.notEqual(push.status, 0);
    assert.doesNotMatch(git(owner, ['ls-remote', '--heads', remote]).stdout, /rubric-reader-denied/);
    const settings = await b.page.request.patch(api + apiRoot + '/settings', { headers: b.headers, data: { description: 'denied fixture' } });
    assert.equal(settings.status(), 403);
    assert.equal((await native('')).description, 'Isolated rubric acceptance fixture');
    evidence.readOnly = { gitClone: 0, gitPush: push.status, settings: settings.status(), deniedRefAbsent: true };
    pass('read-only clone succeeds, push and settings denied');

    const historical = await page.request.post(api + apiRoot + '/refs', { headers: a.headers, data: { kind: 'tag', name: 'rubric-historical', baseBranch: 'main', baseSha: previous } });
    assert.equal(historical.status(), 409);
    assert.equal((await historical.json()).error?.code, 'STALE_BASE');
    const createRef = async (kind: 'branch' | 'tag', name: string) => {
      const label = kind === 'branch' ? '分支' : '标签';
      await page.goto(origin + pageRoot + '/refs?kind=' + kind);
      await page.getByLabel('新' + label + '名称', { exact: true }).fill(name);
      await page.getByRole('button', { name: '核对创建基线', exact: true }).click();
      await expect(page.locator('.workflow-version')).toContainText(head);
      const confirmation = page.getByRole('checkbox', { name: '我确认从以上提交创建' + label + '，不覆盖已有版本', exact: true });
      const expected = kind === 'tag' ? previous : head;
      if (kind === 'tag') {
        await confirmation.check();
        await page.getByRole('button', { name: '从历史提交选择', exact: true }).click();
        const selector = page.getByRole('combobox', { name: '历史提交' });
        await expect(selector.locator('option[value="' + previous + '"]')).toHaveCount(1);
        await selector.selectOption(previous);
        await expect(confirmation).not.toBeChecked();
        await expect(page.locator('.workflow-version')).toContainText(previous);
      }
      await confirmation.check();
      const receipt = page.waitForResponse(r => r.url() === api + apiRoot + '/refs' && r.request().method() === 'POST');
      await page.getByRole('button', { name: '创建' + label, exact: true }).click();
      const result = await receipt;
      assert.equal(result.status(), 201, await result.text());
      const { commitSha, baseSha } = await result.json();
      assert.deepEqual([commitSha, baseSha], [expected, head]);
      await expect(page.getByRole('status').filter({ hasText: '已创建' + label })).toBeVisible();
    };
    await createRef('branch', 'rubric-branch');
    await createRef('tag', 'rubric-tag');
    await page.goto(origin + pageRoot + '/releases/new');
    await page.getByLabel('已有标签名称', { exact: true }).fill('rubric-tag');
    await page.getByLabel('版本名称', { exact: true }).fill('Rubric release');
    await page.getByLabel('版本说明', { exact: true }).fill('Isolated acceptance release');
    await page.getByRole('button', { name: '核对标签版本', exact: true }).click();
    await expect(page.locator('.workflow-version')).toContainText(previous);
    await page.getByRole('checkbox', { name: '我确认基于以上标签版本创建未发布草稿' }).check();
    await page.getByRole('button', { name: '保存版本草稿' }).click();
    await page.waitForURL(/\/releases\/\d+$/);
    await page.getByRole('checkbox', { name: '我确认正式发布此版本', exact: true }).check();
    await page.getByRole('button', { name: '正式发布此版本', exact: true }).click();
    await expect(page.getByText('已发布', { exact: true })).toBeVisible();
    const id = new URL(page.url()).pathname.split('/').at(-1);
    assert.equal((await native('/branches/rubric-branch')).commit.id, head);
    assert.equal((await native('/tags/rubric-tag')).commit.sha, previous);
    const release = await native('/releases/' + id);
    assert.deepEqual([String(release.id), release.tag_name, release.name, release.draft], [id, 'rubric-tag', 'Rubric release', false]);
    const refs = git(owner, ['ls-remote', remote]).stdout;
    assert.ok(refs.includes(head + '\trefs/heads/rubric-branch') && refs.includes(previous + '\trefs/tags/rubric-tag'));
    evidence.version = { repositoryId: repo.id, branch: 'rubric-branch', head, tag: 'rubric-tag', selectedCommit: previous, release: Number(id), draft: false, staleHeadStatus: historical.status() };
    await page.screenshot({ path: path.join(work, 'published-release.png') });
    pass('portal historical tag and formal Release agree with native API and Git refs; new branch remains at head');

    await native('/contents/rubric-pr.txt', 'POST', { branch: 'rubric-branch', message: 'Seed disposable pull request', content: Buffer.from('PR fixture\n').toString('base64') });
    const issue = await native('/issues', 'POST', { title: 'Rubric Issue fixture', body: 'Isolated test data' });
    const pull = await native('/pulls', 'POST', { title: 'Rubric PR fixture', head: 'rubric-branch', base: 'main' });
    const disabled = /\/(?:subscription|issue-template-config|issue-forms|issue-markdown-templates|labels|assignees|milestones?|pull-drafts|draft-state|review-threads|notifications\/unread-count|account)(?:\/|$)/;
    const disabledRequests: { path: string; method: string }[] = [];
    let current = '';
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.origin === origin && url.pathname.startsWith('/api/portal/v1/') && disabled.test(url.pathname)) disabledRequests.push({ path: url.pathname, method: request.method() });
    });
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === origin && url.pathname.startsWith('/api/portal/v1/')) realRequests.push({ route: current + ' -> ' + url.pathname, method: response.request().method(), status: response.status() });
    });
    for (const route of [pageRoot, pageRoot + '/issues/new', pageRoot + '/issues/' + issue.number, pageRoot + '/pulls/new', pageRoot + '/pulls/' + pull.number, '/account', '/account?section=keys', '/account?section=sessions', '/notifications']) {
      current = route;
      await page.goto(origin + route);
      await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible();
      if (route.startsWith(pageRoot)) await expect(page.getByLabel('项目关注设置')).toHaveCount(0);
      if (route.endsWith('/issues/new')) {
        await expect(page.getByRole('button', { name: '提交 Issue', exact: true })).toBeEnabled();
        await expect(page.getByRole('button', { name: '从模板创建', exact: true })).toHaveCount(0);
        await expect(page.getByText('标签、负责人和里程碑（可选）', { exact: true })).toHaveCount(0);
      }
      if (route.endsWith('/issues/' + issue.number)) {
        await expect(page.getByRole('heading', { name: issue.title })).toBeVisible();
        await expect(page.getByRole('region', { name: '问题订阅' })).toHaveCount(0);
      }
      if (route.endsWith('/pulls/new')) {
        await expect(page.getByRole('heading', { name: '创建 PR' })).toBeVisible();
        await expect(page.getByRole('checkbox', { name: '创建为草稿 PR' })).toHaveCount(0);
      }
      if (route.endsWith('/pulls/' + pull.number)) await expect(page.getByRole('heading', { name: pull.title })).toBeVisible();
      if (route.startsWith('/account')) await expect(page.getByText('当前环境尚未开放账户设置。', { exact: true })).toBeVisible();
      if (route === '/notifications') {
        await expect(page.getByRole('link', { name: '通知收件箱', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: '核对未读数', exact: true })).toHaveCount(0);
      }
      await page.waitForLoadState('networkidle');
    }
    evidence.network503 = realRequests.filter(row => row.status === 503);
    evidence.disabledRequests = disabledRequests;
    evidence.capabilities = a.me.collaborationFeatures;
    assert.deepEqual(disabledRequests, []);
    assert.deepEqual(evidence.network503, []);
    assert.ok(realRequests.some(row => row.route.endsWith(' -> /api/portal/v1/notifications') && row.status === 200), 'enabled inbox read');
    assert.ok(realRequests.some(row => row.route.endsWith('/diff') && row.status === 200), 'ordinary PR diff read');
    pass('zero disabled-capability requests and zero 503 responses across nine portal paths');
    return checks.join('; ');
  } finally {
    writeFileSync(path.join(work, 'rubric-acceptance.json'), JSON.stringify({ checks, evidence, requests: realRequests }, null, 2));
    await browser.close();
    await app.close();
  }
}
