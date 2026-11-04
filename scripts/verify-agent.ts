import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';
import type { Repository, PullRequest } from '../shared/contracts';
import type { GiteaAdapter } from '../server/gitea';
import type { Collaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { join } from 'node:path';

// Only fresh isolated Gitea fixtures. Model and verifier responses are explicitly mocked.
// No test runner or project code is executed by this integration test.
export async function verifyAgent(page: Page, origin: string, repo: Repository, adapter: GiteaAdapter, service: Collaboration, identity: Identity, evidence: string) {
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  for (const [path, content] of Object.entries({ 'src/value.js': 'export const value = 1;\n', 'src/value.test.js': "import {test} from 'node:test'; import assert from 'node:assert/strict'; import {value} from './value.js'; test('value',()=>assert.equal(value,2));\n", 'old.txt': 'remove me\n' })) {
    await adapter.request(`${root}/contents/${path}`, identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branch: 'main', message: 'Isolated agent fixture', content: Buffer.from(content).toString('base64') }) });
  }
  const baseline = (await adapter.tree(identity, repo.id, 'main', '')).commitSha;
  await page.goto(`${origin}/repo/${repo.id}/agent`);
  await page.getByLabel('任务说明', { exact: true }).fill('修复跨文件数值示例');
  await page.getByLabel('允许修改的文件', { exact: false }).fill('src/value.js\nsrc/extra.js\nold.txt');
  await page.getByRole('checkbox', { name: /同意将任务、关联 Issue/ }).check();
  await page.getByRole('button', { name: '生成修改提案', exact: true }).click();
  await page.getByRole('heading', { name: '待人工审核', exact: true }).waitFor();
  await page.screenshot({ path: join(evidence, 'agent-proposal-desktop.png'), fullPage: true });
  const me = await (await page.request.get(`${origin}/api/portal/v1/me`)).json();
  const tasks = await (await page.request.get(`${origin}/api/portal/v1/repos/${repo.id}/agent/tasks`)).json(), task = tasks.items[0];
  const post = (suffix: string, body: unknown) => page.request.post(`${origin}/api/portal/v1/repos/${repo.id}/agent/tasks/${task.id}/${suffix}`, { headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken }, data: body });
  assert.equal((await post('publish', { digest: task.digest, confirm: true })).status(), 409);
  assert.equal((await post('verify', { digest: 'wrong', approve: true, consent: true })).status(), 409);
  await page.getByRole('checkbox', { name: /我已审核以上全部差异/ }).check();
  await page.getByRole('button', { name: '确认并隔离验证', exact: true }).click();
  await page.getByRole('heading', { name: '验证通过，待发布确认', exact: true }).waitFor();
  await page.getByRole('checkbox', { name: /确认将当前提案提交到新分支并创建 PR/ }).check();
  await page.getByRole('button', { name: '创建新分支和 PR', exact: true }).click();
  await page.getByRole('heading', { name: '已创建 PR', exact: true }).waitFor();
  const updated = await (await page.request.get(`${origin}/api/portal/v1/repos/${repo.id}/agent/tasks/${task.id}`)).json();
  assert.equal(updated.state, 'published'); assert.equal(updated.files, undefined);
  assert.equal((await adapter.tree(identity, repo.id, 'main', '')).commitSha, baseline);
  const branch = await adapter.tree(identity, repo.id, updated.branch, '');
  assert.notEqual(branch.commitSha, baseline);
  assert.equal((await adapter.file(identity, repo.id, branch.commitSha, 'src/value.js')).content, 'export const value = 2;\n');
  assert.equal((await adapter.file(identity, repo.id, branch.commitSha, 'src/extra.js')).content, 'export const extra = true;\n');
  await assert.rejects(adapter.file(identity, repo.id, branch.commitSha, 'old.txt'));
  const pr = await service.detail(identity, repo, 'pulls', updated.pullNumber) as PullRequest;
  assert.equal(pr.base, 'main'); assert.equal(pr.head, updated.branch); assert.equal(pr.merged, false); assert.equal(pr.headSha, branch.commitSha);
  assert.equal((await post('publish', { digest: task.digest, confirm: true })).status(), 409);
  await page.screenshot({ path: join(evidence, 'agent-published-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 375, height: 900 });
  await page.locator('.sidebar').waitFor({ state: 'attached' });
  await page.waitForTimeout(350);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(evidence, 'agent-mobile-375.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  return 'phase5 real OAuth + approved atomic update/create/delete on NEW branch + PR; main unchanged (mock model/verifier; NO project execution)';
}
