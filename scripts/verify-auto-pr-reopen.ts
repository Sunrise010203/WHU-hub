// Disposable native fixture only. OAuth and fault-injection state stay in memory.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { AutoPrReopenRequest, AutoPrResult, AutoPrState, PullRequest, Repository } from '../shared/contracts';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyAutoPrReopen(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, password: string, work: string, takeOAuth: () => string, probe: { path: string; patches: number; discardReply: boolean }) {
  const actor = { ...owner, accessToken: takeOAuth() }, checks: string[] = [];
  const me = await (await page.request.get(`${portal}/api/portal/v1/me`)).json();
  const headers = { Origin: portal, 'X-CSRF-Token': me.csrfToken };
  const created = await page.request.post(`${portal}/api/portal/v1/repos`, { headers, data: { name: 'auto-pr-reopen', visibility: 'private', scenario: 'coursework' } });
  assert.equal(created.status(), 200, await created.text());
  const repo = await created.json() as Repository, root = `${portal}/api/portal/v1/repos/${repo.id}`, native = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const head = async (branch: string) => (await adapter.tree(actor, repo.id, branch, '')).commitSha;
  let baseline = await head('main');
  await service.setMember(actor, repo, contributor.user.login, 'write');
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  let number = 0, branch = '', finalDraft = '';
  try {
    const tab = await context.newPage(); await tab.goto(`${portal}/auth/login`);
    await tab.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(contributor.user.login);
    await tab.getByLabel(/^(密码|Password)$/).fill(password);
    await tab.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    await tab.waitForURL(url => url.href === `${portal}/` || url.pathname === '/login/oauth/authorize');
    if (tab.url() !== `${portal}/`) await tab.getByRole('button', { name: /授权|Authorize/ }).click();
    await tab.waitForURL(`${portal}/`);
    const writer = { ...contributor, accessToken: takeOAuth() }, writerMe = await (await tab.request.get(`${portal}/api/portal/v1/me`)).json();
    assert.equal(writerMe.user.id, contributor.user.id); assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false);
    const writerHeaders = { Origin: portal, 'X-CSRF-Token': writerMe.csrfToken };
    const upload = { baseBranch: 'main', baseSha: baseline, draftSha: null, message: '需恢复的作业', files: [{ operation: 'create', path: '作业/答案.py', content: 'print(1)\n' }] };
    const first = await tab.request.post(`${root}/auto-pr`, { headers: writerHeaders, data: upload });
    assert.equal(first.status(), 201, await first.text());
    const result = await first.json() as AutoPrResult; number = result.pull.number; branch = result.change.branch;
    assert.equal(result.pull.author.id, writer.user.id);
    await service.comment(writer, repo, number, '保留原评论');
    await service.review(actor, repo, number, 'COMMENT', '保留原审核记录', result.change.commitSha);
    const comments = await service.comments(actor, repo, number, 1), reviews = await service.reviews(actor, repo, number, 1);
    assert.ok(comments.items.length); assert.ok(reviews.items.length);
    await service.state(writer, repo, 'pulls', number, 'closed');
    probe.path = `${native}/pulls/${number}`;
    const request: AutoPrReopenRequest = { number, baseBranch: 'main', baseSha: baseline, draftSha: result.change.commitSha, confirm: true };
    const reopen = (data: object = request) => tab.request.post(`${root}/auto-pr/reopen`, { headers: writerHeaders, data });
    const closedUpload = await tab.request.post(`${root}/auto-pr`, { headers: writerHeaders, data: { ...upload, draftSha: request.draftSha } });
    assert.equal(closedUpload.status(), 409); assert.equal((await closedUpload.json()).error.code, 'AUTO_PR_RECOVERY_REQUIRED');
    for (const [data, status] of [[{ ...request, confirm: false }, 400], [{ ...request, draftSha: '0'.repeat(40) }, 409], [{ ...request, baseSha: '0'.repeat(40) }, 409], [{ ...request, number: number + 99 }, 409]] as const) {
      const response = await reopen(data); assert.equal(response.status(), status, await response.text());
    }
    assert.equal(probe.patches, 0); assert.equal(await head(branch), request.draftSha); assert.equal(await head('main'), baseline);
    checks.push('closed upload never implicitly reopens; explicit confirmation, PR number and both SHAs are checked before any native state PATCH');
    await adapter.request(`${native}/contents/baseline.txt`, actor, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branch: 'main', message: 'advance main while draft is closed', content: Buffer.from('native baseline\n').toString('base64') }) });
    baseline = await head('main');
    const staleBaseline = await reopen(); assert.equal(staleBaseline.status(), 409); assert.equal((await staleBaseline.json()).error.code, 'STALE_BASE');
    request.baseSha = baseline;
    const reopened = await reopen(); assert.equal(reopened.status(), 200, await reopened.text());
    const state = await reopened.json() as AutoPrState;
    assert.equal(state.state, 'open'); assert.equal(state.pull?.number, number); assert.equal(state.draftSha, request.draftSha); assert.equal(state.appendSupported, true);
    assert.equal(probe.patches, 1); assert.equal(await head(branch), request.draftSha); assert.equal(await head('main'), baseline);
    assert.deepEqual(await service.comments(actor, repo, number, 1), comments); assert.deepEqual(await service.reviews(actor, repo, number, 1), reviews);
    assert.equal((await service.list(actor, repo, 'pulls', 'all', 1)).items.length, 1);
    const duplicate = await reopen(); assert.equal(duplicate.status(), 409); assert.equal(probe.patches, 1);
    checks.push('ordinary non-admin browser OAuth reopens the same PR with no ref movement, new PR or loss of comments/reviews; duplicate confirmation does not PATCH again');
    const appended = await tab.request.post(`${root}/auto-pr`, { headers: writerHeaders, data: { ...upload, baseSha: baseline, draftSha: request.draftSha, message: '恢复后的追加', files: [{ operation: 'create', path: '作业/说明.txt', content: '补充说明\n' }] } });
    assert.equal(appended.status(), 201, await appended.text());
    const next = await appended.json() as AutoPrResult; finalDraft = next.change.commitSha;
    assert.equal(next.pull.number, number); assert.equal(next.change.baseSha, request.draftSha); assert.equal(next.change.branch, branch);
    const { data: commit } = await adapter.request<{ parents: Array<{ sha: string }> }>(`${native}/git/commits/${finalDraft}`, actor);
    assert.deepEqual(commit.parents.map(p => p.sha), [request.draftSha]); assert.equal(await head('main'), baseline);
    checks.push('a separately confirmed upload after reopen still uses exact-parent lease append to the original PR and fixed branch');
    await service.state(writer, repo, 'pulls', number, 'closed');
    request.draftSha = finalDraft; probe.discardReply = true;
    const uncertain = await reopen(); assert.equal(uncertain.status(), 503, await uncertain.text()); assert.equal((await uncertain.json()).error.code, 'AUTO_PR_REOPEN_OUTCOME_UNKNOWN');
    assert.equal(probe.patches, 2); assert.equal((await service.detail(actor, repo, 'pulls', number)).state, 'open');
    assert.equal(await head(branch), finalDraft); assert.equal(await head('main'), baseline);
    assert.equal((await reopen()).status(), 409); assert.equal(probe.patches, 2);
    assert.deepEqual(await service.comments(actor, repo, number, 1), comments); assert.deepEqual(await service.reviews(actor, repo, number, 1), reviews);
    checks.push('test transport discards a real successfully applied native PATCH response: portal503, one PATCH for that attempt, no retry/close/compensation, refs and original records retained');
    await service.state(writer, repo, 'pulls', number, 'closed');
    await service.setMember(actor, repo, writer.user.login, 'read');
    assert.equal((await reopen()).status(), 403); assert.equal(probe.patches, 2);
    const asOwner = await page.request.post(`${root}/auto-pr/reopen`, { headers, data: request }); assert.equal(asOwner.status(), 409);
    assert.equal((await service.detail(actor, repo, 'pulls', number)).state, 'closed');
    await service.setMember(actor, repo, writer.user.login, 'write');
    // Fixture-only deletion, never part of the production reopen flow.
    await adapter.request(`${native}/branches/${encodeURIComponent(branch)}`, actor, { method: 'DELETE' });
    const deleted = await reopen(); assert.equal(deleted.status(), 409, await deleted.text()); assert.equal((await deleted.json()).error.code, 'AUTO_PR_RECOVERY_REQUIRED');
    assert.equal(probe.patches, 2);
    await service.setMember(actor, repo, writer.user.login, null);
    assert.equal((await reopen()).status(), 404); assert.equal(probe.patches, 2);
    checks.push('readonly403 and revoked404; even owner cannot select another user auto PR; deleted draft is rejected without recreating a ref or state PATCH');
  } finally { await context.close(); }
  // Independently merge the owner's own auto PR to verify merged history is never reopened.
  const initial = await page.request.post(`${root}/auto-pr`, { headers, data: { baseBranch: 'main', baseSha: baseline, draftSha: null, message: 'merged fixture', files: [{ operation: 'create', path: 'merged.txt', content: 'fixture\n' }] } });
  assert.equal(initial.status(), 201, await initial.text()); const merged = await initial.json() as AutoPrResult;
  for (let i = 0; i < 30; i++) { if ((await service.detail(actor, repo, 'pulls', merged.pull.number) as PullRequest).mergeable === true) break; await new Promise(resolve => setTimeout(resolve, 300)); }
  await service.merge(actor, repo, merged.pull.number, 'merge', merged.change.commitSha);
  const mainAfterMerge = await head('main'), ownerHead = await head(merged.change.branch);
  const response = await page.request.post(`${root}/auto-pr/reopen`, { headers, data: { number: merged.pull.number, baseBranch: 'main', baseSha: mainAfterMerge, draftSha: ownerHead, confirm: true } });
  assert.equal(response.status(), 409, await response.text()); assert.equal((await response.json()).error.code, 'AUTO_PR_RECOVERY_REQUIRED');
  assert.equal(await head('main'), mainAfterMerge); assert.equal(await head(merged.change.branch), ownerHead);
  assert.equal((await service.detail(actor, repo, 'pulls', merged.pull.number) as PullRequest).merged, true);
  checks.push('actually merged native PR remains merged and closed; explicit reopen is rejected without moving either ref or starting another cycle');
  writeFileSync(path.join(work, 'auto-pr-reopen-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: true, realNativeStatePatch: true, responseLoss: 'TEST_TRANSPORT_DISCARDS_APPLIED_NATIVE_RESPONSE', scope: 'AUTO_PR_REOPEN_PORTAL_ONLY', baseline, branch, number, finalDraft, observedReopenPatches: probe.patches, checks }, null, 2));
  return `B auto PR reopen: ${checks.length} real OAuth portal checks; metadata PATCH has no native SHA CAS`;
}
