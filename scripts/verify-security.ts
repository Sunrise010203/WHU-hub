// Called only by the fresh disposable Gitea verifier. No existing project credentials are used.
import assert from 'node:assert/strict';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { Repository, SecurityJob, PullRequest } from '../shared/contracts';
import type { Identity } from '../server/domain';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';

export async function verifySecurity(page: Page, portal: string, repo: Repository, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, work: string) {
  const root = `${portal}/api/portal/v1/repos/${repo.id}`, native = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const me = await (await page.request.get(`${portal}/api/portal/v1/me`)).json();
  const headers = { Origin: portal, 'X-CSRF-Token': me.csrfToken };
  const read = async (suffix: string) => { const res = await page.request.get(root + suffix); assert.equal(res.status(), 200, await res.text()); return res.json(); };
  const write = async (suffix: string, data: unknown, method = 'POST') => page.request.fetch(root + suffix, { method, headers, data });
  const seed = async (suffix: string, data: unknown, method = 'POST') => adapter.request<Record<string, any>>(native + suffix, owner, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const status = async (sha: string, state: string) => seed(`/statuses/${sha}`, { context: 'ci/test', state, description: 'Isolated verifier mock CI; no workflow or Runner executed' });
  const waitJob = async (sha: string) => {
    for (let i = 0; i < 120; i++) {
      const jobs = await read('/security/jobs') as { items: SecurityJob[] };
      const job = jobs.items.find(j => j.commitSha === sha && j.state === 'done');
      if (job) return job;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error('Real signed Gitea webhook did not complete its static scan within 60 seconds');
  };
  await page.goto(`${portal}/repo/${repo.id}/security`);
  await page.getByRole('heading', { name: '安全检查与自动化', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: '保存分支保护' }).isDisabled(), true);
  await page.getByRole('checkbox', { name: /我确认更改或移除此分支保护/ }).check();
  await page.getByRole('button', { name: '保存分支保护' }).click();
  for (let i = 0; i < 30 && !(await read('/security/protections')).items.length; i++) await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual((await read('/security/protections')).items[0].contexts, ['ci/test', 'luojia/secrets', 'luojia/dependencies']);
  assert.equal((await read('/security/protections')).items[0].enforced, true);
  await page.getByRole('checkbox', { name: /我确认安装自动扫描 Webhook/ }).check();
  await page.getByRole('checkbox', { name: /我同意自动扫描将锁定依赖/ }).check();
  await page.getByRole('button', { name: '安装扫描 Webhook' }).click();
  await page.getByText('本门户扫描 Webhook', { exact: false }).waitFor();
  const hooks = await read('/security/hooks'); assert.equal(hooks.items.filter((h: { managed: boolean }) => h.managed).length, 1);
  await seed('/branches', { new_branch_name: 'security-check', old_branch_name: 'main' });
  const fakeSecret = 'ghp_' + 'x'.repeat(36);
  const secretFile = await seed('/contents/security-fixture.txt', { branch: 'security-check', message: 'Fake secret fixture only', content: Buffer.from(fakeSecret + '\n').toString('base64') });
  let pr = await service.open(owner, repo, 'pulls', { title: 'Phase four merge gate', body: 'Static test only; fake CI and OSV responses', base: 'main', head: 'security-check' }) as PullRequest;
  const failed = await waitJob(pr.headSha); assert.equal(failed.report?.secrets.state, 'failure'); assert.ok(!JSON.stringify(failed).includes(fakeSecret));
  let gate = await read(`/security/gate?commit=${pr.headSha}&branch=main`); assert.equal(gate.blocked, true); assert.ok(gate.missing.includes('ci/test'));
  let merged = await write(`/pulls/${pr.number}/merge`, { method: 'merge', head: pr.headSha }); assert.equal(merged.status(), 409);
  await assert.rejects(service.merge(owner, repo, pr.number, 'merge', pr.headSha)); // Native Gitea also blocks the repository owner.
  await status(pr.headSha, 'failure');
  await assert.rejects(service.merge(owner, repo, pr.number, 'merge', pr.headSha));
  await status(pr.headSha, 'success');
  merged = await write(`/pulls/${pr.number}/merge`, { method: 'merge', head: pr.headSha }); assert.equal(merged.status(), 409); // Secret check still failing.
  await page.goto(`${portal}/repo/${repo.id}/pulls/${pr.number}`);
  await page.getByText('提交检查与合并门禁', { exact: true }).waitFor();
  await page.getByRole('checkbox', { name: /我已检查差异与审核结果/ }).check();
  assert.equal(await page.getByRole('button', { name: '确认合并 PR', exact: true }).isDisabled(), true);
  await page.screenshot({ path: path.join(work, 'phase4-blocked-pr.png'), fullPage: true });
  await seed('/contents/security-fixture.txt', { branch: 'security-check', sha: secretFile.data.content.sha, message: 'Remove fake test secret', content: Buffer.from('safe static fixture\n').toString('base64') }, 'PUT');
  await seed('/contents/requirements.txt', { branch: 'security-check', message: 'Pinned dependency fixture', content: Buffer.from('requests==2.31.0\n').toString('base64') });
  pr = await service.detail(owner, repo, 'pulls', pr.number) as PullRequest;
  const passed = await waitJob(pr.headSha); assert.equal(passed.report?.secrets.state, 'success'); assert.equal(passed.report?.dependencies.state, 'success'); assert.equal(passed.report?.dependencies.packages, 1);
  gate = await read(`/security/gate?commit=${pr.headSha}&branch=main`); assert.equal(gate.blocked, true); assert.ok(gate.missing.includes('ci/test')); // Older SHA success must not pass a new commit.
  await assert.rejects(service.merge(owner, repo, pr.number, 'merge', pr.headSha));
  await status(pr.headSha, 'failure'); await assert.rejects(service.merge(owner, repo, pr.number, 'merge', pr.headSha));
  await status(pr.headSha, 'pending'); await assert.rejects(service.merge(owner, repo, pr.number, 'merge', pr.headSha));
  await status(pr.headSha, 'success');
  gate = await read(`/security/gate?commit=${pr.headSha}&branch=main`);
  // Refused merge attempts can enqueue a new signed-webhook scan of this same
  // head. Its pending statuses must really finish; never override the gate.
  for (let i = 0; gate.blocked && i < 120; i++) {
    assert.equal(gate.commitSha, pr.headSha);
    await new Promise(resolve => setTimeout(resolve, 500));
    gate = await read(`/security/gate?commit=${pr.headSha}&branch=main`);
  }
  assert.equal(gate.commitSha, pr.headSha); assert.equal(gate.blocked, false);
  for (let i = 0; i < 30; i++) { pr = await service.detail(owner, repo, 'pulls', pr.number) as PullRequest; if (pr.mergeable) break; await new Promise(resolve => setTimeout(resolve, 300)); }
  merged = await write(`/pulls/${pr.number}/merge`, { method: 'merge', head: pr.headSha }); assert.equal(merged.status(), 200, await merged.text());
  assert.equal((await service.detail(owner, repo, 'pulls', pr.number) as PullRequest).merged, true);
  const audit: Array<{ event: string; detail: string }> = [];
  for (let page = 1; page <= 5; page++) { const result = await read(`/security/audit?page=${page}`); audit.push(...result.items); if (!result.hasMore) break; }
  assert.ok(audit.some(e => e.event === 'scan.completed')); assert.ok(!JSON.stringify(audit).includes(fakeSecret));
  assert.ok(audit.some(e => e.event === 'webhook.accepted' && e.detail.startsWith('push:')));
  assert.ok(audit.some(e => e.event === 'webhook.accepted' && e.detail.startsWith('pull_request:')));
  await page.goto(`${portal}/repo/${repo.id}/security?commit=${pr.headSha}`);
  await page.getByText('luojia/secrets', { exact: true }).waitFor();
  await page.screenshot({ path: path.join(work, 'phase4-security.png'), fullPage: true });
  // Native protection remains installed only in this disposable repository.
  return 'phase4 real protected branch: missing/failure/pending/old SHA blocked natively + portal; signed push/PR webhook -> SQLite scan/audit -> safe statuses -> merge (OSV/CI mocked; no runner)';
}
