// Disposable native fixtures only. All writes use the signed-in user's OAuth in memory.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import { expect, type Page } from '@playwright/test';
import type { AutoPrCycleRequest, AutoPrResult, AutoPrState, PullRequest, Repository } from '../shared/contracts';
import { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration, MergeMethod } from '../server/collaboration';
import { PortalError, type Identity } from '../server/domain';
import { startAutoPrCycle } from '../server/auto-pr-lifecycle';

export async function verifyAutoPrLifecycle(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, password: string, work: string, takeOAuth: () => string, probe: { path: string; posts: number; discardReply: boolean }) {
  const actor = { ...owner, accessToken: takeOAuth() }, checks: string[] = [];
  const me = await (await page.request.get(`${portal}/api/portal/v1/me`)).json(), headers = { Origin: portal, 'X-CSRF-Token': me.csrfToken };
  const created = await page.request.post(`${portal}/api/portal/v1/repos`, { headers, data: { name: 'auto-pr-lifecycle', visibility: 'private', scenario: 'coursework' } });
  assert.equal(created.status(), 200, await created.text()); const repo = await created.json() as Repository;
  const native = `/api/v1/repos/${repo.owner}/${repo.name}`, root = `${portal}/api/portal/v1/repos/${repo.id}/auto-pr`;
  const send = (suffix: string, data: object, method = 'POST') => adapter.request(native + suffix, actor, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const head = async (branch: string) => (await adapter.tree(actor, repo.id, branch, '')).commitSha;
  const reviewedHead = async (number: number) => {
    const { data } = await adapter.request<Array<{ ref: string; object: { sha: string } }>>(`${native}/git/refs/pull/${number}/head`, actor);
    assert.equal(data.length, 1); assert.equal(data[0].ref, `refs/pull/${number}/head`); return data[0].object.sha;
  };
  const merge = async (result: AutoPrResult, method: MergeMethod) => {
    const before = (await adapter.request<{ commit: { tree: { sha: string } } }>(`${native}/git/commits/${result.change.commitSha}`, actor)).data.commit.tree.sha;
    for (let i = 0; i < 30; i++) { if ((await service.detail(actor, repo, 'pulls', result.pull.number) as PullRequest).mergeable === true) break; await new Promise(resolve => setTimeout(resolve, 300)); }
    await service.merge(actor, repo, result.pull.number, method, result.change.commitSha);
    assert.equal((await service.detail(actor, repo, 'pulls', result.pull.number) as PullRequest).merged, true);
    const after = (await adapter.request<{ commit: { tree: { sha: string } } }>(`${native}/git/commits/${await head('main')}`, actor)).data.commit.tree.sha;
    assert.equal(after, before, `${method} merge must retain all reviewed files, including cycle edits`);
  };
  const verifyParents = async (result: AutoPrResult, parents: string[]) => {
    const { data } = await adapter.request<{ parents: Array<{ sha: string }>; commit: { author: { name: string } } }>(`${native}/git/commits/${result.change.commitSha}`, actor);
    const expected = [...new Set(parents)];
    if (expected.length === 2) {
      assert.equal(data.parents.length, 1, 'content edits must be a regular single-parent commit for native rebase');
      const bridge = (await adapter.request<{ parents: Array<{ sha: string }>; commit: { tree: { sha: string } } }>(`${native}/git/commits/${data.parents[0].sha}`, actor)).data;
      assert.deepEqual(bridge.parents.map(p => p.sha), expected);
      const baseline = (await adapter.request<{ commit: { tree: { sha: string } } }>(`${native}/git/commits/${parents[1]}`, actor)).data;
      assert.equal(bridge.commit.tree.sha, baseline.commit.tree.sha, 'bridge has exactly main tree, no cycle edits');
    } else assert.deepEqual(data.parents.map(p => p.sha), expected);
    assert.equal(await head(result.change.branch), result.change.commitSha);
    assert.equal(data.commit.author.name, result.pull.author.login);
  };
  await service.setMember(actor, repo, contributor.user.login, 'write');
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  let finalNumber = 0;
  try {
    const tab = await context.newPage(); await tab.goto(`${portal}/auth/login`);
    await tab.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(contributor.user.login);
    await tab.getByLabel(/^(密码|Password)$/).fill(password); await tab.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    await tab.waitForURL(url => url.href === `${portal}/` || url.pathname === '/login/oauth/authorize');
    if (tab.url() !== `${portal}/`) await tab.getByRole('button', { name: /授权|Authorize/ }).click(); await tab.waitForURL(`${portal}/`);
    const writer = { ...contributor, accessToken: takeOAuth() }, writerMe = await (await tab.request.get(`${portal}/api/portal/v1/me`)).json();
    assert.equal((await adapter.repo(writer, repo.id)).permissions.admin, false);
    const writerHeaders = { Origin: portal, 'X-CSRF-Token': writerMe.csrfToken };
    const post = (suffix: string, data: object) => tab.request.post(root + suffix, { headers: writerHeaders, data });
    const first = await post('', { baseBranch: 'main', baseSha: await head('main'), draftSha: null, message: '首轮作业', files: [{ operation: 'create', path: '初始/答案.py', content: 'print(1)\n' }] });
    assert.equal(first.status(), 201, await first.text()); let result = await first.json() as AutoPrResult;
    for (const method of ['merge', 'squash', 'rebase'] as const) {
      const old = result, branch = old.change.branch;
      await service.comment(writer, repo, old.pull.number, `保留 ${method} 周期记录`);
      await service.review(actor, repo, old.pull.number, 'COMMENT', '旧审核保留', old.change.commitSha);
      await merge(old, method);
      assert.equal(await reviewedHead(old.pull.number), old.change.commitSha, 'native PR ref must pin reviewed commit');
      const comments = await service.comments(actor, repo, old.pull.number, 1), reviews = await service.reviews(actor, repo, old.pull.number, 1);
      await send(`/contents/main-${method}.txt`, { branch: 'main', message: 'main progressed after merge', content: Buffer.from(`main ${method}\n`).toString('base64') });
      const baseSha = await head('main'), input: AutoPrCycleRequest = { number: old.pull.number, baseBranch: 'main', baseSha, draftSha: old.change.commitSha, message: `${method} 后新一轮`, files: [{ operation: 'create', path: `周期/${method}.txt`, content: `new ${method}\n` }], confirm: true };
      assert.equal((await post('', { baseBranch: 'main', baseSha, draftSha: old.change.commitSha, message: input.message, files: input.files })).status(), 409, 'ordinary upload cannot silently start cycle');
      for (const extra of [{ confirm: false }, { baseSha: old.change.baseSha }, { draftSha: '0'.repeat(40) }, { number: old.pull.number + 1000 }]) assert.ok((await post('/cycle', { ...input, ...extra })).status() >= 400);
      const next = await post('/cycle', input); assert.equal(next.status(), 201, await next.text()); result = await next.json();
      assert.ok(result.pull.number > old.pull.number); assert.equal(result.change.branch, branch); assert.equal(result.change.baseSha, baseSha); assert.equal(result.appendSupported, true);
      await verifyParents(result, [old.change.commitSha, baseSha]); assert.equal(await head('main'), baseSha);
      assert.equal((await adapter.file(writer, repo.id, result.change.commitSha, `main-${method}.txt`)).content, `main ${method}\n`);
      assert.equal((await adapter.file(writer, repo.id, result.change.commitSha, '初始/答案.py')).content, 'print(1)\n');
      const { data: files } = await adapter.request<Array<{ filename: string }>>(`${native}/pulls/${result.pull.number}/files`, actor);
      assert.deepEqual(files.map(f => f.filename), [`周期/${method}.txt`]);
      assert.deepEqual(await service.comments(actor, repo, old.pull.number, 1), comments); assert.deepEqual(await service.reviews(actor, repo, old.pull.number, 1), reviews);
      const history = await service.detail(actor, repo, 'pulls', old.pull.number) as PullRequest;
      assert.equal(history.merged, true); assert.equal(history.state, 'closed'); assert.equal(await reviewedHead(old.pull.number), old.change.commitSha, 'reusing branch must not rewrite native historical PR ref');
      assert.equal((await post('/cycle', input)).status(), 409);
      const previous = result.change.commitSha;
      const appended = await post('', { baseBranch: 'main', baseSha, draftSha: previous, message: '同周期继续追加', files: [{ operation: 'create', path: `追加/${method}.txt`, content: 'same review\n' }] });
      assert.equal(appended.status(), 201, await appended.text()); const appendedResult = await appended.json() as AutoPrResult;
      assert.equal(appendedResult.pull.number, result.pull.number); result = appendedResult; await verifyParents(result, [previous]);
      checks.push(`ordinary non-admin OAuth: ${method}-merged PR starts exactly one new PR on fixed branch; old/main parents, main-progress files, old comments/reviews and pinned native PR ref retained (historical API head.sha follows live branch); diff only new file; separate append stays on new PR`);
    }
    await merge(result, 'squash');
    const old = result, branch = old.change.branch, baseSha = await head('main');
    await adapter.request(`${native}/branches/${encodeURIComponent(branch)}`, actor, { method: 'DELETE' });
    const absent: AutoPrCycleRequest = { number: old.pull.number, baseBranch: 'main', baseSha, draftSha: null, message: '已合并且删除草稿后的新周期', files: [{ operation: 'create', path: '缺失分支/新作业.txt', content: 'new\n' }], confirm: true };
    const parallelAbsent = await Promise.all(['甲', '乙'].map(name => post('/cycle', { ...absent, message: name, files: [{ operation: 'create', path: `缺失分支/${name}.txt`, content: name }] })));
    assert.deepEqual(parallelAbsent.map(r => r.status()).sort(), [201, 409]); result = await parallelAbsent.find(r => r.status() === 201)!.json();
    await verifyParents(result, [baseSha]); assert.equal(await head('main'), baseSha);
    checks.push('merged-and-deleted draft: concurrent expected-absent leases create one fixed branch/new PR; loser409 never overwrites winner; new commit parent is current main');
    await merge(result, 'merge');
    const confirmed: AutoPrCycleRequest = { ...absent, number: result.pull.number, baseSha: await head('main'), draftSha: result.change.commitSha, files: [{ operation: 'create', path: '并发/正常.txt', content: 'normal\n' }] };
    const parallel = await Promise.all(['甲', '乙'].map(name => post('/cycle', { ...confirmed, message: name, files: [{ operation: 'create', path: `并发/${name}.txt`, content: name }] })));
    assert.deepEqual(parallel.map(r => r.status()).sort(), [201, 409]); result = await parallel.find(r => r.status() === 201)!.json();
    await verifyParents(result, [confirmed.draftSha!, confirmed.baseSha]);
    checks.push('existing-draft new cycle: concurrent same-SHA writes have one winner and one409, never duplicate PRs or rewritten commits');
    await merge(result, 'squash');
    const protectedInput = { ...confirmed, number: result.pull.number, baseSha: await head('main'), draftSha: result.change.commitSha };
    await send('/branch_protections', { rule_name: branch, enable_push: false, enable_force_push: false, block_admin_merge_override: true });
    const blocked = await post('/cycle', protectedInput); assert.equal(blocked.status(), 409, await blocked.text()); assert.equal((await blocked.json()).error.code, 'GIT_WRITE_REJECTED'); assert.equal(await head(branch), protectedInput.draftSha);
    await adapter.request(`${native}/branch_protections/${encodeURIComponent(branch)}`, actor, { method: 'DELETE' });
    await send('/contents/external-after-merge.txt', { branch, message: 'native new work after merge', content: Buffer.from('do not hide\n').toString('base64') });
    const external = await head(branch);
    const foreignWork = await post('/cycle', { ...protectedInput, draftSha: external }); assert.equal(foreignWork.status(), 409, await foreignWork.text()); assert.equal((await foreignWork.json()).error.code, 'AUTO_PR_CHANGED'); assert.equal(await head(branch), external);
    const closed = await service.open(writer, repo, 'pulls', { title: '原生未合并审核删除草稿负例', body: '', base: 'main', head: branch }) as PullRequest;
    await service.state(writer, repo, 'pulls', closed.number, 'closed');
    await adapter.request(`${native}/branches/${encodeURIComponent(branch)}`, actor, { method: 'DELETE' });
    const deletedState = await (await tab.request.get(root)).json() as AutoPrState;
    assert.equal(deletedState.state, 'closed'); assert.equal(deletedState.pull?.number, closed.number); assert.equal(deletedState.draftSha, null);
    const implicit = await post('', { baseBranch: 'main', baseSha: protectedInput.baseSha, draftSha: null, message: '不得当作首次提交', files: confirmed.files });
    assert.equal(implicit.status(), 409, await implicit.text()); assert.equal((await implicit.json()).error.code, 'AUTO_PR_RECOVERY_REQUIRED');
    const deletedCycle = await post('/cycle', { ...protectedInput, number: closed.number, draftSha: null });
    assert.equal(deletedCycle.status(), 409, await deletedCycle.text()); assert.equal((await deletedCycle.json()).error.code, 'AUTO_PR_RECOVERY_REQUIRED');
    await assert.rejects(adapter.tree(actor, repo.id, branch, ''), (error: unknown) => error instanceof PortalError && error.status === 404);
    checks.push('real Gitea deleted-unmerged head.ref fallback is normalized without losing history: GET remains closed, ordinary upload and cycle refuse, no branch recreation');
    await service.setMember(actor, repo, writer.user.login, 'read'); assert.equal((await post('/cycle', protectedInput)).status(), 403);
    await service.setMember(actor, repo, writer.user.login, null); assert.equal((await post('/cycle', protectedInput)).status(), 404);
    finalNumber = result.pull.number;
    checks.push('native branch protection blocks cycle without ref movement; unreviewed native draft advancement is refused even with latest SHA; readonly403 and revoked404');
  } finally { await context.close(); }
  // Construct only an orphan (no historical PR), using the same OAuth actor as the portal.
  const branch = `auto-pr/${actor.user.login}`, baseSha = await head('main');
  await send('/branches', { new_branch_name: branch, old_ref_name: baseSha });
  await send('/contents/orphan.txt', { branch, message: 'uploaded but not reviewed', content: Buffer.from('recover once\n').toString('base64') });
  const draftSha = await head(branch), recover = { baseBranch: 'main', baseSha, draftSha, title: '恢复已有孤立草稿', confirm: true };
  const recoverResponse = await page.request.post(root + '/recover', { headers, data: recover }); assert.equal(recoverResponse.status(), 201, await recoverResponse.text());
  let state = await recoverResponse.json() as AutoPrState;
  assert.equal(state.draftSha, draftSha); assert.equal(await head(branch), draftSha); assert.equal(await head('main'), baseSha); assert.equal((await page.request.post(root + '/recover', { headers, data: recover })).status(), 409);
  checks.push('explicit orphan recovery creates a review for existing exact draft without new commits/ref movement; repeated confirmation409, no duplicate PR');
  let ownerResult: AutoPrResult = { change: { branch, baseSha, commitSha: draftSha, files: [] }, pull: state.pull!, appendSupported: state.appendSupported };
  await merge(ownerResult, 'squash');
  const ownerCycle: AutoPrCycleRequest = { number: ownerResult.pull.number, baseBranch: 'main', baseSha: await head('main'), draftSha, message: '丢失新周期审核回复', files: [{ operation: 'create', path: 'cycle-response-loss.txt', content: 'applied\n' }], confirm: true };
  probe.path = native + '/pulls'; probe.discardReply = true; const beforePosts = probe.posts;
  const lost = await page.request.post(root + '/cycle', { headers, data: ownerCycle }); assert.equal(lost.status(), 503, await lost.text()); assert.equal((await lost.json()).error.code, 'AUTO_PR_OUTCOME_UNKNOWN'); assert.equal(probe.posts, beforePosts + 1);
  state = await (await page.request.get(root)).json(); assert.equal(state.state, 'open'); assert.notEqual(state.draftSha, draftSha);
  assert.equal((await page.request.post(root + '/cycle', { headers, data: ownerCycle })).status(), 409); assert.equal(probe.posts, beforePosts + 1);
  checks.push('test transport discards successful real cycle PR POST reply:503, one POST, applied commit/new PR retained, no retry/rollback and stale repeat409');
  ownerResult = { change: { branch, baseSha: ownerCycle.baseSha, commitSha: state.draftSha!, files: [] }, pull: state.pull!, appendSupported: state.appendSupported };
  await merge(ownerResult, 'merge');
  const access = async () => ({ identity: actor, repo: await adapter.repo(actor, repo.id) });
  const auditCycle: AutoPrCycleRequest = { ...ownerCycle, number: ownerResult.pull.number, baseSha: await head('main'), draftSha: ownerResult.change.commitSha, message: '审计故障', files: [{ operation: 'create', path: 'audit-cycle.txt', content: 'audit\n' }] };
  await assert.rejects(startAutoPrCycle(adapter, auditCycle, access, event => { if (event === 'auto-pr.cycle.started') throw Error('fixture audit unavailable'); }, { executable: 'git' })); assert.equal(await head(branch), auditCycle.draftSha);
  const beforeAuditReviews = (await service.list(actor, repo, 'pulls', 'all', 1)).items.length;
  await assert.rejects(startAutoPrCycle(adapter, auditCycle, access, event => { if (event === 'auto-pr.cycle.review-started') throw Error('fixture review audit unavailable'); }, { executable: 'git' }), (error: unknown) => error instanceof PortalError && error.code === 'AUTO_PR_OUTCOME_UNKNOWN');
  assert.notEqual(await head(branch), auditCycle.draftSha); assert.equal((await service.list(actor, repo, 'pulls', 'all', 1)).items.length, beforeAuditReviews);
  // Explicit native reconciliation, not production compensation or an automatic recovery retry.
  const reconciled = await service.open(actor, repo, 'pulls', { title: '人工核对已提交的审计负例', body: '', base: 'main', head: branch }) as PullRequest;
  await merge({ change: { branch, baseSha: auditCycle.baseSha, commitSha: await head(branch), files: [] }, pull: reconciled, appendSupported: true }, 'squash');
  checks.push('after successful cycle push, pre-PR audit failure returns AUTO_PR_OUTCOME_UNKNOWN (not a definitive pre-write error), preserves new ref and creates no review; only explicit native reconciliation continues');
  auditCycle.number = reconciled.number; auditCycle.baseSha = await head('main'); auditCycle.draftSha = await head(branch); auditCycle.files = [{ operation: 'create', path: 'audit-cycle-after-push.txt', content: 'audit\n' }];
  await assert.rejects(startAutoPrCycle(adapter, auditCycle, access, event => { if (event === 'auto-pr.cycle.created') throw Error('fixture audit unavailable'); }, { executable: 'git' }), (error: unknown) => error instanceof PortalError && error.code === 'WRITE_OUTCOME_UNKNOWN');
  assert.notEqual(await head(branch), auditCycle.draftSha);
  checks.push('cycle pre-push audit failure leaves ref unchanged; post-push audit failure is WRITE_OUTCOME_UNKNOWN, leaves applied history and does not create a PR or compensate');
  // Separate orphan fixture for actual-applied native POST with reply discarded by the test wrapper.
  const isolated = await service.create(actor, { name: 'orphan-response-loss', description: '', visibility: 'private' });
  const isolatedNative = `/api/v1/repos/${isolated.owner}/${isolated.name}`, isolatedRoot = `${portal}/api/portal/v1/repos/${isolated.id}/auto-pr`;
  const isolatedBase = (await adapter.tree(actor, isolated.id, 'main', '')).commitSha;
  await adapter.request(isolatedNative + '/branches', actor, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ new_branch_name: branch, old_ref_name: isolatedBase }) });
  await adapter.request(isolatedNative + '/contents/upload.txt', actor, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branch, message: 'orphan fixture', content: Buffer.from('orphan\n').toString('base64') }) });
  const isolatedDraft = (await adapter.tree(actor, isolated.id, branch, '')).commitSha;
  const isolatedRequest = { ...recover, baseSha: isolatedBase, draftSha: isolatedDraft };
  probe.path = isolatedNative + '/pulls'; probe.discardReply = true; const beforeRecover = probe.posts;
  const orphanLost = await page.request.post(isolatedRoot + '/recover', { headers, data: isolatedRequest }); assert.equal(orphanLost.status(), 503, await orphanLost.text()); assert.equal((await orphanLost.json()).error.code, 'AUTO_PR_OUTCOME_UNKNOWN'); assert.equal(probe.posts, beforeRecover + 1);
  const recovered = await (await page.request.get(isolatedRoot)).json() as AutoPrState; assert.equal(recovered.state, 'open'); assert.equal(recovered.draftSha, isolatedDraft);
  assert.equal((await page.request.post(isolatedRoot + '/recover', { headers, data: isolatedRequest })).status(), 409); assert.equal(probe.posts, beforeRecover + 1);
  checks.push('orphan native POST actually applies before injected reply loss:503, exactly one PR POST, refs unchanged; fresh read sees original new review and repeat409');
  // Lose an actual Git HTTP receive-pack response after native processing, not an injected API exception.
  for (let i = 0; i < 30; i++) { if ((await service.detail(actor, isolated, 'pulls', recovered.pull!.number) as PullRequest).mergeable === true) break; await new Promise(resolve => setTimeout(resolve, 300)); }
  await service.merge(actor, isolated, recovered.pull!.number, 'squash', isolatedDraft);
  let pushes = 0;
  const proxy = createServer(async (request, response) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk)); const body = Buffer.concat(chunks), forwarded = new Headers();
      for (const [name, value] of Object.entries(request.headers)) if (value && !['host', 'connection', 'transfer-encoding', 'content-length'].includes(name)) forwarded.set(name, Array.isArray(value) ? value.join(', ') : value);
      const upstream = await fetch(adapter.config.giteaUrl + request.url, { method: request.method, headers: forwarded, ...(request.method === 'POST' ? { body } : {}) }); const bytes = Buffer.from(await upstream.arrayBuffer());
      if (request.method === 'POST' && request.url?.endsWith('/git-receive-pack') && body.subarray(0, 4096).includes(Buffer.from(`refs/heads/${branch}`))) { pushes++; response.destroy(); return; }
      response.statusCode = upstream.status; upstream.headers.forEach((value, name) => { if (!['connection', 'transfer-encoding', 'content-length', 'content-encoding'].includes(name)) response.setHeader(name, value); }); response.end(bytes);
    } catch { response.destroy(); }
  });
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    const address = proxy.address(); assert.ok(address && typeof address === 'object');
    const transport = new GiteaAdapter({ ...adapter.config, giteaUrl: `http://127.0.0.1:${address.port}` });
    const transportInput: AutoPrCycleRequest = { ...auditCycle, number: recovered.pull!.number, baseSha: (await adapter.tree(actor, isolated.id, 'main', '')).commitSha, draftSha: isolatedDraft };
    await assert.rejects(startAutoPrCycle(transport, transportInput, async () => ({ identity: actor, repo: await adapter.repo(actor, isolated.id) }), undefined, { executable: 'git' }), (error: unknown) => error instanceof PortalError && error.code === 'WRITE_OUTCOME_UNKNOWN');
    assert.equal(pushes, 1); assert.notEqual((await adapter.tree(actor, isolated.id, branch, '')).commitSha, isolatedDraft); assert.equal((await service.list(actor, isolated, 'pulls', 'all', 1)).items.length, 1);
  } finally { proxy.closeAllConnections(); await new Promise<void>(resolve => proxy.close(() => resolve())); }
  checks.push('actual cycle receive-pack reply lost after Gitea applies commit: WRITE_OUTCOME_UNKNOWN, exactly one push, new commit retained, no PR/retry/rollback');
  // Exercise the actual lightweight UI, not only the portal API contract.
  const uiRepo = await service.create(actor, { name: 'auto-pr-lifecycle-ui', description: 'Disposable lifecycle UI', visibility: 'private' });
  const uiNative = `/api/v1/repos/${uiRepo.owner}/${uiRepo.name}`, uiRoot = `${portal}/api/portal/v1/repos/${uiRepo.id}/auto-pr`;
  const uiBase = (await adapter.tree(actor, uiRepo.id, 'main', '')).commitSha;
  const uiSend = (suffix: string, data: object) => adapter.request(uiNative + suffix, actor, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  await uiSend('/branches', { new_branch_name: branch, old_ref_name: uiBase });
  await uiSend('/contents/orphan.txt', { branch, message: 'orphan for UI', content: Buffer.from('existing draft\n').toString('base64') });
  const uiDraft = (await adapter.tree(actor, uiRepo.id, branch, '')).commitSha;
  await page.goto(portal); await page.getByRole('radio', { name: '轻量模式', exact: true }).click();
  await page.goto(`${portal}/repo/${uiRepo.id}/upload`);
  await page.getByRole('button', { name: '核对自动审核状态', exact: true }).click();
  await page.getByLabel('提交说明', { exact: true }).fill('从页面恢复孤立草稿');
  const recoverButton = page.getByRole('button', { name: '为现有草稿恢复审核', exact: true });
  await expect(recoverButton).toBeDisabled();
  await page.getByRole('checkbox', { name: /确认仅为现有草稿创建审核/ }).check();
  await recoverButton.click(); await expect(page.locator('.upload-notes')).toContainText('已恢复');
  const uiRecovered = await (await page.request.get(uiRoot)).json() as AutoPrState;
  assert.equal(uiRecovered.state, 'open'); assert.equal(uiRecovered.draftSha, uiDraft);
  assert.equal((await adapter.tree(actor, uiRepo.id, 'main', '')).commitSha, uiBase);
  for (let i = 0; i < 30; i++) { if ((await service.detail(actor, uiRepo, 'pulls', uiRecovered.pull!.number) as PullRequest).mergeable === true) break; await new Promise(resolve => setTimeout(resolve, 300)); }
  await service.merge(actor, uiRepo, uiRecovered.pull!.number, 'squash', uiDraft);
  await uiSend('/contents/main-progress.txt', { branch: 'main', message: 'main progresses before UI cycle', content: Buffer.from('retain main\n').toString('base64') });
  const uiCycleBase = (await adapter.tree(actor, uiRepo.id, 'main', '')).commitSha;
  await page.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await page.getByLabel('文件路径 1', { exact: true }).fill('new-cycle.ts');
  await page.getByLabel('文件内容 1', { exact: true }).fill('export const cycle = 2;\n');
  await page.getByLabel('提交说明', { exact: true }).fill('从页面开始新一轮');
  await page.getByRole('button', { name: '核对文件差异', exact: true }).click();
  await page.getByRole('checkbox', { name: /我已核对以上/ }).check();
  const cycleButton = page.getByRole('button', { name: '开始下一轮并提交审核', exact: true });
  await expect(cycleButton).toBeDisabled();
  await page.getByRole('checkbox', { name: /确认原审核 .* 已合并/ }).check();
  await cycleButton.click(); await page.getByRole('dialog', { name: '上传已完成', exact: true }).waitFor();
  const uiCycled = await (await page.request.get(uiRoot)).json() as AutoPrState;
  assert.equal(uiCycled.state, 'open'); assert.notEqual(uiCycled.pull!.number, uiRecovered.pull!.number);
  assert.equal((await adapter.tree(actor, uiRepo.id, 'main', '')).commitSha, uiCycleBase);
  assert.equal((await adapter.file(actor, uiRepo.id, uiCycled.draftSha!, 'new-cycle.ts')).content, 'export const cycle = 2;\n');
  assert.equal((await adapter.file(actor, uiRepo.id, uiCycled.draftSha!, 'main-progress.txt')).content, 'retain main\n');
  await page.screenshot({ path: path.join(work, 'auto-pr-lifecycle-ui.png'), fullPage: true });
  checks.push('real lightweight browser UI: explicit orphan recovery without local files leaves refs unchanged; separately confirmed next cycle creates a new PR and retains progressed main without merging');
  writeFileSync(path.join(work, 'auto-pr-lifecycle-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), scope: 'AUTO_PR_LIFECYCLE_PORTAL_ONLY', isolated: true, realOAuth: true, realGitHTTP: true, nativePRResponseLoss: 'TEST_TRANSPORT_DISCARDS_APPLIED_NATIVE_RESPONSE', gitPushResponseLoss: 'ACTUAL_PROXY_CONNECTION_CLOSED_AFTER_UPSTREAM_RESPONSE', observedPRPosts: probe.posts, finalContributorPR: finalNumber, checks }, null, 2));
  return `B auto PR lifecycle: ${checks.length} real OAuth/Git portal checks`;
}
