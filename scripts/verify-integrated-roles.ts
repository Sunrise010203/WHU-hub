// Real built frontend + fresh Gitea + exact OAuth. No request interception, seeded business rows or mock services.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, expect, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { AutoPrResult, Repository } from '../shared/contracts';

export async function verifyIntegratedRoles(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: { name: string; layer: string }[] = [], errors: string[] = [], screenshots: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Integrated role acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_WRITE_ENABLED: 'true', AUTO_PR_ENABLED: 'true', WEB_ISSUE_LABELS_ENABLED: 'true', WEB_LABEL_LIFECYCLE_ENABLED: 'true', WEB_SUBSCRIPTIONS_ENABLED: 'true', WEB_NOTIFICATIONS_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'integrated-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'integrated-campus.sqlite') };
  const app = await createApp({ env }), browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  let completed = false, phase = 'startup'; const evidence: Record<string, unknown> = {};
  const step = async (name: string, layer: string, run: () => Promise<void>) => { phase = name; await run(); checks.push({ name, layer }); console.log('PASS integrated roles: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES, 'read:notification']);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (session: Awaited<ReturnType<typeof login>>, route: string, method = 'GET', data?: unknown, expected = 200) => {
    const r = await session.page.request.fetch(api + route, { method, headers: session.headers, ...(data === undefined ? {} : { data }) }); assert.equal(r.status(), expected, `${method} ${route}: HTTP ${r.status()}`); return r.json();
  };
  const shot = async (page: Page, name: string) => { await page.screenshot({ path: path.join(work, name), fullPage: true, animations: 'disabled' }); screenshots.push(name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
    const author = await login(owner), collaborator = await login(member); let repo: Repository, baseline = '', pull: AutoPrResult;
    await step('two exact five-scope OAuth browser contexts; owner creates a real private repository through UI', 'UI+native', async () => {
      await author.page.goto(origin + '/projects/new'); await author.page.getByLabel('项目名称', { exact: true }).fill('integrated-role-private');
      const created = author.page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/portal/v1/repos');
      await author.page.getByRole('button', { name: '创建项目', exact: true }).click(); const response = await created; assert.equal(response.status(), 200); repo = await response.json(); assert.equal(repo.visibility, 'private');
      await author.page.waitForURL(origin + '/repo/' + repo.id); await expect(author.page.getByLabel('README.md 文件内容', { exact: true })).toBeVisible();
      const guide = author.page.getByRole('dialog', { name: '项目已创建', exact: true }); if (await guide.isVisible()) await author.page.getByRole('button', { name: '关闭下一步引导', exact: true }).click();
      baseline = (await adapter.tree(owner, repo.id, 'main', '')).commitSha; evidence.repository = { id: repo.id, owner: repo.owner, name: repo.name }; evidence.baseline = baseline;
      assert.equal((await adapter.repo(owner, repo.id)).visibility, 'private'); await call(collaborator, `/repos/${repo.id}`, 'GET', undefined, 404);
    });
    await step('ordinary read role sees private code and aggregated card; fixed-SHA tree matches native commit', 'UI+API+native', async () => {
      await service.setMember(owner, repo!, member.user.login, 'read'); await collaborator.page.goto(origin + '/repo/' + repo!.id); await expect(collaborator.page.getByLabel('README.md 文件内容', { exact: true })).toBeVisible();
      const cards = await call(collaborator, '/workspace/repos?query=integrated-role-private&limit=12&sort=alpha'); assert.equal(cards.items.length, 1); assert.equal(cards.items[0].repository.id, repo!.id); assert.equal(cards.items[0].collaborators, null);
      const tree = await call(collaborator, `/repos/${repo!.id}/fixed-tree?commit=${baseline}`); assert.equal(tree.complete, true); assert.equal(tree.commitSha, baseline); assert.ok(tree.entries.some((v: any) => v.path === 'README.md'));
      assert.equal((await adapter.repo(member, repo!.id)).permissions.write, false); await shot(collaborator.page, 'integrated-reader-code.png');
      await call(author, `/repos/${repo!.id}/subscription`, 'PUT', { state: 'watching' });
    });
    await step('non-admin writer uploads via real UI; one user-owned native commit/PR, main unchanged', 'UI+native', async () => {
      await service.setMember(owner, repo!, member.user.login, 'write'); assert.equal((await adapter.repo(member, repo!.id)).permissions.admin, false);
      const fixedReads: string[] = []; collaborator.page.on('request', r => { if (new URL(r.url()).pathname.endsWith('/fixed-tree')) fixedReads.push(new URL(r.url()).pathname); }); await collaborator.page.goto(origin + '/repo/' + repo!.id + '/upload');
      await collaborator.page.getByLabel('选择上传文件', { exact: true }).setInputFiles([{ name: 'integrated.txt', mimeType: 'text/plain', buffer: Buffer.from('INTEGRATED-PRIVATE-CONTENT\n') }]);
      await collaborator.page.getByLabel('提交说明', { exact: true }).fill('Integrated private change'); await collaborator.page.getByRole('button', { name: '核对文件差异', exact: true }).click();
      await expect(collaborator.page.getByRole('heading', { name: '提交前核对', exact: true })).toBeVisible(); await collaborator.page.getByRole('checkbox', { name: /我已核对以上/ }).check();
      const applied = collaborator.page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/portal/v1/repos/${repo!.id}/auto-pr`);
      await collaborator.page.getByRole('button', { name: '上传代码并提交审核', exact: true }).click(); const response = await applied; assert.equal(response.status(), 201); pull = await response.json();
      assert.equal(pull.pull.author.id, member.user.id); assert.equal(pull.change.branch, 'auto-pr/' + member.user.login); assert.equal(pull.pull.headSha, pull.change.commitSha);
      assert.equal((await adapter.tree(owner, repo!.id, 'main', '')).commitSha, baseline); assert.equal((await adapter.file(owner, repo!.id, pull.change.commitSha, 'integrated.txt')).content, 'INTEGRATED-PRIVATE-CONTENT\n');
      assert.ok(fixedReads.length > 0); evidence.pull = { number: pull.pull.number, sha: pull.change.commitSha, authorId: pull.pull.author.id, branch: pull.change.branch }; evidence.fixedTreeUiReads = fixedReads.length;
      await expect(collaborator.page.getByRole('dialog', { name: '上传已完成', exact: true })).toBeVisible(); await shot(collaborator.page, 'integrated-writer-receipt.png');
    });
    await step('owner reads native PR diff and comments through UI; author replies and real notification window is shown', 'UI+API+native', async () => {
      const url = origin + `/repo/${repo!.id}/pulls/${pull!.pull.number}`;
      await author.page.goto(url); await expect(author.page.getByLabel('PR 文件差异', { exact: true })).toContainText('INTEGRATED-PRIVATE-CONTENT');
      await author.page.getByLabel('评论内容', { exact: true }).fill('Owner reviewed actual diff @' + member.user.login); await author.page.getByRole('button', { name: '发表评论', exact: true }).click(); await expect(author.page.locator('.collab-comments')).toContainText('Owner reviewed actual diff');
      await collaborator.page.goto(url); await expect(collaborator.page.locator('.collab-comments')).toContainText('Owner reviewed actual diff'); await collaborator.page.getByLabel('评论内容', { exact: true }).fill('Author reply @' + owner.user.login); await collaborator.page.getByRole('button', { name: '发表评论', exact: true }).click(); await expect(collaborator.page.locator('.collab-comments')).toContainText('Author reply');
      const comments = (await adapter.request<any[]>(`/api/v1/repos/${repo!.owner}/${repo!.name}/issues/${pull!.pull.number}/comments`, owner)).data; assert.ok(comments.some(v => v.user.id === owner.user.id && v.body.includes('Owner reviewed actual diff'))); assert.ok(comments.some(v => v.user.id === member.user.id && v.body.includes('Author reply')));
      const notices = await call(author, '/notifications?view=all&page=1&coverage=window'); assert.equal(notices.coverage.scope, 'native-page'); assert.ok(notices.items.some((v: any) => v.repoId === repo!.id && v.number === pull!.pull.number));
      await author.page.goto(origin + '/notifications?view=all'); await expect(author.page.locator('.notification-list')).toContainText(pull!.pull.title); await shot(author.page, 'integrated-owner-notifications.png');
    });
    await step('real OAuth owner and non-admin writer edit ordinary labels; definition deletion removes Issue/PR bindings only', 'API+native (no label lifecycle UI)', async () => {
      const base = `/repos/${repo!.id}`, item = await call(author, base + '/labels', 'POST', { name: 'lifecycle', color: '00aabb', description: '' }, 201), anchor = await call(author, base + '/labels', 'POST', { name: 'anchor', color: 'aabbcc', description: '' }, 201);
      const path = base + '/labels/' + item.id, initial = await call(author, path);
      const edit = (revision: string, name: string) => ({ expectedRevision: revision, confirm: true, nonAtomic: true, name, color: '112233', description: 'Real OAuth edit' });
      const owned = await call(author, path, 'PATCH', edit(initial.revision, 'owner edit')), written = await call(collaborator, path, 'PATCH', edit(owned.revision, 'writer edit')); assert.equal(written.label.name, 'writer edit');
      await call(author, path, 'PATCH', edit(initial.revision, 'stale edit'), 409);
      await service.setMember(owner, repo!, member.user.login, 'read'); await call(collaborator, path, 'PATCH', edit(written.revision, 'denied'), 403); await service.setMember(owner, repo!, member.user.login, 'write');
      const issue = await service.open(owner, repo!, 'issues', { title: 'Label attached issue', body: 'KEEP-ISSUE-BODY' }), nativeRoot = `/api/v1/repos/${repo!.owner}/${repo!.name}`;
      for (const number of [issue.number, pull!.pull.number]) await adapter.request(nativeRoot + `/issues/${number}/labels`, owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ labels: [item.id, anchor.id] }) });
      const deletion = await call(collaborator, path + '/delete', 'POST', { expectedRevision: written.revision, confirm: true, nonAtomic: true, confirmDetach: true }); assert.equal(deletion.deleted, true); await call(author, path, 'GET', undefined, 404);
      for (const number of [issue.number, pull!.pull.number]) { const rows = (await adapter.request<any[]>(nativeRoot + `/issues/${number}/labels`, owner)).data; assert.deepEqual(rows.map(v => v.id), [anchor.id]); }
      assert.equal((await service.detail(owner, repo!, 'issues', issue.number)).body, 'KEEP-ISSUE-BODY');
      evidence.labelLifecycle = { editedByOwnerAndNonAdmin: true, deletedByNonAdmin: true, issueAndPrBindingsDetached: true, unrelatedLabelPreserved: true, uiAvailable: false };
    });
    // Deletion uses a separate action path, never the Issue single-binding removal route.
    await step('revoke collaborator access; APIs hide private repository/tree/PR and refreshed UI clears private content', 'UI+API+native', async () => {
      await service.setMember(owner, repo!, member.user.login, null);
      for (const path of [`/repos/${repo!.id}`, `/repos/${repo!.id}/fixed-tree?commit=${baseline}`, `/repos/${repo!.id}/pulls/${pull!.pull.number}`]) await call(collaborator, path, 'GET', undefined, 404);
      await collaborator.page.goto(origin + `/repo/${repo!.id}/pulls/${pull!.pull.number}`); await expect(collaborator.page.getByRole('alert').first()).toBeVisible(); await expect(collaborator.page.locator('body')).not.toContainText('INTEGRATED-PRIVATE-CONTENT'); await expect(collaborator.page.locator('body')).not.toContainText('Owner reviewed actual diff'); await shot(collaborator.page, 'integrated-revoked.png');
      const window = await call(collaborator, '/notifications?view=all&page=1&coverage=window'); assert.ok(window.items.every((v: any) => v.repoId !== repo!.id));
      const current = await call(author, `/repos/${repo!.id}/pulls/${pull!.pull.number}`); assert.equal(current.headSha, pull!.pull.headSha);
    });
    await step('logout through UI invalidates private reads; browser has no application runtime errors', 'UI+API', async () => {
      await author.page.getByRole('button', { name: '退出登录', exact: true }).click(); await call(author, `/repos/${repo!.id}`, 'GET', undefined, 401); assert.deepEqual(errors, []);
    });
    completed = true;
  } finally {
    await browser.close(); await app.close();
    writeFileSync(path.join(work, 'integrated-roles-report.json'), JSON.stringify({ completed, phase, realGitea: true, realOAuth: true, frontendVerified: true, upstreamMocked: false, seededBusinessRows: false, productionEnabled: false, fullBusinessAcceptance: false, noReviewSubmissionOrMerge: true, checks, evidence, errors, screenshots }, null, 2));
  }
  return `integrated real roles: ${checks.length} groups; real built UI/native writes; limited business slice`;
}
