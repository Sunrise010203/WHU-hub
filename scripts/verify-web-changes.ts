// Fresh isolated fixtures only. Uses actual portal OAuth sessions and real Gitea writes; no model/Runner.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { Repository, WebChangeRequest, WebChangeResult } from '../shared/contracts';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import { PortalError, type Identity } from '../server/domain';

export async function verifyWebChanges(page: Page, portal: string, repo: Repository, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, readerPassword: string, work: string) {
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`, url = `${portal}/api/portal/v1/repos/${repo.id}/changes`;
  const native = (suffix: string, data: unknown) => adapter.request(root + suffix, owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const checks: string[] = [];
  const me = await (await page.request.get(`${portal}/api/portal/v1/me`)).json(), headers = { Origin: portal, 'X-CSRF-Token': me.csrfToken };
  assert.equal(me.user.id, owner.user.id);
  await native('/contents/remove.txt', { branch: 'main', message: 'Seed disposable web fixture', content: Buffer.from('delete me\n').toString('base64') });
  const baseline = (await adapter.tree(owner, repo.id, 'main', '')).commitSha;
  await native('/branch_protections', { rule_name: 'main', enable_push: false, enable_force_push: false, block_admin_merge_override: true });
  const payload: WebChangeRequest = { baseBranch: 'main', baseSha: baseline, newBranch: 'web/real-edit', message: 'Real portal text commit', files: [
    { operation: 'update', path: 'README.md', content: '# Web write\r\n' },
    { operation: 'delete', path: 'remove.txt' },
    { operation: 'create', path: 'docs/设计 说明.md', content: '\uFEFF中文测试\n' }
  ] };
  const post = (data: unknown) => page.request.post(url, { headers, data });
  const result = await post(payload); assert.equal(result.status(), 201, await result.text());
  const written = await result.json() as WebChangeResult;
  assert.equal(written.baseSha, baseline); assert.equal(written.branch, payload.newBranch);
  assert.equal((await adapter.tree(owner, repo.id, 'main', '')).commitSha, baseline);
  assert.equal((await adapter.tree(owner, repo.id, written.branch, '')).commitSha, written.commitSha);
  const commit = await adapter.request<{ parents: Array<{ sha: string }> }>(`${root}/git/commits/${written.commitSha}`, owner);
  assert.equal(commit.data.parents.length, 1); assert.equal(commit.data.parents[0].sha, baseline);
  assert.equal((await adapter.file(owner, repo.id, written.commitSha, 'README.md')).content, '# Web write\r\n');
  // The existing reader strips the UTF-8 BOM; the publisher separately verifies the exact Git blob SHA.
  assert.equal((await adapter.file(owner, repo.id, written.commitSha, 'docs/设计 说明.md')).content, '中文测试\n');
  await assert.rejects(adapter.file(owner, repo.id, written.commitSha, 'remove.txt'));
  checks.push('real OAuth portal -> pinned new branch -> one atomic update/create/delete; protected main unchanged');
  assert.equal((await post(payload)).status(), 409);
  const stale = await post({ ...payload, newBranch: 'web/stale', baseSha: '0'.repeat(40) }); assert.equal(stale.status(), 409); assert.equal((await stale.json()).error.code, 'STALE_BASE');
  checks.push('duplicate and stale requests rejected without changing the source branch');
  const simultaneous = await Promise.all([post({ ...payload, newBranch: 'web/concurrent' }), post({ ...payload, newBranch: 'web/concurrent' })]);
  const concurrentStatuses = simultaneous.map(response => response.status()).sort();
  assert.equal(concurrentStatuses.filter(status => status === 201).length, 1);
  assert.equal(concurrentStatuses.filter(status => [409, 503].includes(status)).length, 1);
  const winner = await simultaneous.find(response => response.status() === 201)!.json() as WebChangeResult;
  assert.equal((await adapter.tree(owner, repo.id, 'web/concurrent', '')).commitSha, winner.commitSha);
  const concurrentCommit = await adapter.request<{ parents: Array<{ sha: string }> }>(`${root}/git/commits/${winner.commitSha}`, owner);
  assert.deepEqual(concurrentCommit.data.parents.map(parent => parent.sha), [baseline]);
  checks.push(`simultaneous same-name portal submissions: HTTP ${concurrentStatuses.join('/')}; exactly one verified commit, loser conflict/uncertain, no overwrite`);
  await native('/branch_protections', { rule_name: 'web/blocked', enable_push: false, enable_force_push: false, block_admin_merge_override: true });
  const blocked = await post({ ...payload, newBranch: 'web/blocked' }); assert.equal(blocked.status(), 503, await blocked.text()); assert.equal((await blocked.json()).error.code, 'WRITE_OUTCOME_UNKNOWN');
  try {
    const tree = await adapter.tree(owner, repo.id, 'web/blocked', ''); assert.equal(tree.commitSha, baseline);
  } catch (error) { if (!(error instanceof PortalError && error.status === 404)) throw error; }
  checks.push('native target branch protection is not bypassed; refusal leaves at most a baseline-only branch and is not retried');
  const opened = await page.request.post(`${portal}/api/portal/v1/repos/${repo.id}/pulls`, { headers, data: { base: 'main', head: written.branch, title: 'Real web commit PR', body: 'Created through the portal API after text submission, not automatically' } });
  assert.equal(opened.status(), 200, await opened.text()); assert.equal((await opened.json()).headSha, written.commitSha);
  const audit = await (await page.request.get(`${portal}/api/portal/v1/repos/${repo.id}/security/audit`)).json();
  assert.ok(audit.items.some((item: { event: string }) => item.event === 'web.change.created')); assert.ok(!JSON.stringify(audit).includes('# Web write'));
  checks.push('new branch is usable by existing portal PR flow; audit has metadata but no edited text');
  await page.goto(`${portal}/repo/${repo.id}?${new URLSearchParams({ ref: written.commitSha, path: 'README.md' })}`);
  await page.getByLabel('README.md 文件内容').waitFor(); await page.screenshot({ path: path.join(work, 'web-change-fixed-commit-reader.png'), fullPage: true });
  await service.setMember(owner, repo, reader.user.login, 'read');
  const browser = page.context().browser(); assert.ok(browser);
  const context = await browser.newContext();
  try {
    const readerPage = await context.newPage();
    await readerPage.goto(`${portal}/auth/login`);
    await readerPage.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(reader.user.login);
    await readerPage.getByLabel(/^(密码|Password)$/).fill(readerPassword);
    await readerPage.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    await readerPage.getByRole('button', { name: /授权|Authorize/ }).click(); await readerPage.waitForURL(`${portal}/`);
    const identity = await (await readerPage.request.get(`${portal}/api/portal/v1/me`)).json(); assert.equal(identity.user.id, reader.user.id);
    const readerPost = () => readerPage.request.post(url, { headers: { Origin: portal, 'X-CSRF-Token': identity.csrfToken }, data: { ...payload, newBranch: 'web/reader-forbidden' } });
    assert.equal((await readerPost()).status(), 403);
    await service.setMember(owner, repo, reader.user.login, null); assert.equal((await readerPost()).status(), 404);
    checks.push('second actual OAuth identity: read-only rejected, removal takes effect on the next request');
  } finally { await context.close(); }
  assert.equal((await adapter.tree(owner, repo.id, 'main', '')).commitSha, baseline);
  writeFileSync(path.join(work, 'web-changes-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: true, realGitea: true, frontendEditorImplemented: false, modelOrRunnerUsed: false, baseline, commitSha: written.commitSha, concurrentStatuses, checks }, null, 2));
  return `B web changes: ${checks.length} real portal checks (two OAuth identities, protected main, atomic files, concurrent/duplicate/stale rejection, native target protection, PR and audit; NO editor UI/model/Runner)`;
}
