// Disposable real Gitea fixture. User OAuth stays in memory; no production state is read.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import type { Page } from '@playwright/test';
import type { AutoPrRequest, AutoPrResult, Repository } from '../shared/contracts';
import { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import { PortalError, type Identity } from '../server/domain';
import { publishAutoPr } from '../server/auto-pr';
import { appendGitChanges } from '../server/git-append';
import { withBareGit } from '../server/git-process';

export async function verifyAutoPrAppend(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, password: string, work: string, takeOAuth: () => string) {
  const actor = { ...owner, accessToken: takeOAuth() }, checks: string[] = [];
  const me = await (await page.request.get(`${portal}/api/portal/v1/me`)).json();
  assert.equal(me.user.id, actor.user.id);
  const headers = { Origin: portal, 'X-CSRF-Token': me.csrfToken };
  const created = await page.request.post(`${portal}/api/portal/v1/repos`, { headers, data: { name: 'auto-pr-append', visibility: 'private', scenario: 'coursework' } });
  assert.equal(created.status(), 200, await created.text());
  const repo = await created.json() as Repository, root = `${portal}/api/portal/v1/repos/${repo.id}`;
  const native = `/api/v1/repos/${repo.owner}/${repo.name}`, remote = `${adapter.config.giteaUrl}/${repo.owner}/${repo.name}.git`;
  const send = (suffix: string, body: object, method = 'POST') => adapter.request(native + suffix, actor, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const head = async (branch: string) => (await adapter.tree(actor, repo.id, branch, '')).commitSha;
  const access = async () => ({ identity: actor, repo: await adapter.repo(actor, repo.id) });
  const failure = (code: string) => (error: unknown) => error instanceof PortalError && error.code === code;
  const baselineBefore = await head('main');
  // Seed executable/BOM independently of the portal's file API.
  await withBareGit({ origin: adapter.config.giteaUrl, token: actor.accessToken }, async git => {
    const run = async (args: string[], input?: Buffer) => { const r = await git.run(args, input); assert.equal(r.code, 0, 'fixture Git command failed'); return r.out.toString().trim(); };
    await run(['fetch', '--quiet', '--depth=1', '--filter=blob:none', remote, 'refs/heads/main']);
    await run(['read-tree', baselineBefore]);
    const blob = await run(['hash-object', '-w', '--stdin'], Buffer.from('\ufeff#!/bin/sh\necho before\n'));
    await run(['update-index', '--add', '--cacheinfo', `100755,${blob},run.sh`]);
    const tree = await run(['write-tree']);
    const sha = await run(['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit-tree', tree, '-p', baselineBefore], Buffer.from('Executable fixture\n'));
    await run(['push', '--quiet', '--no-thin', `--force-with-lease=refs/heads/main:${baselineBefore}`, remote, `${sha}:refs/heads/main`]);
  });
  const direct = (baseSha: string, suffix: string, baseBranch = 'main') => page.request.post(`${root}/changes/default-branch`, { headers, data: {
    baseBranch, baseSha, confirm: true, message: `Save ${suffix}`, files: [{ operation: 'create', path: `${suffix}.txt`, content: `${suffix}\n` }],
  } });
  const baselineAfterSeed = await head('main');
  let previous = baselineAfterSeed;
  for (const name of ['default-first', 'default-second']) {
    const response = await direct(previous, name);
    assert.equal(response.status(), 201, await response.text());
    const receipt = await response.json();
    assert.equal(receipt.branch, 'main'); assert.equal(receipt.baseSha, previous);
    const { data } = await adapter.request<{ parents: Array<{ sha: string }> }>(`${native}/git/commits/${receipt.commitSha}`, actor);
    assert.deepEqual(data.parents.map(parent => parent.sha), [previous]);
    previous = receipt.commitSha; assert.equal(await head('main'), previous);
  }
  const baseline = previous;
  assert.equal((await direct(baselineAfterSeed, 'stale-default')).status(), 409);
  assert.equal((await direct(baseline, 'wrong-target', 'elsewhere')).status(), 409);
  assert.deepEqual(await adapter.branchHeads(actor, repo.id), { main: baseline });
  for (const name of ['default-first', 'default-second']) assert.equal((await adapter.file(actor, repo.id, baseline, `${name}.txt`)).content, `${name}\n`);
  await send('/branch_protections', { rule_name: 'main', enable_push: false, enable_force_push: false, block_admin_merge_override: true });
  const blocked = await direct(baseline, 'protected-default');
  assert.equal(blocked.status(), 409, await blocked.text()); assert.equal((await blocked.json()).error.code, 'GIT_WRITE_REJECTED');
  assert.deepEqual(await adapter.branchHeads(actor, repo.id), { main: baseline });
  checks.push('two real OAuth uploads advance only main with exact ancestry; stale base, non-default target and protected default writes do not move refs');
  const initial = await page.request.get(`${root}/auto-pr`);
  assert.equal(initial.status(), 200, await initial.text()); assert.equal((await initial.json()).appendSupported, true);
  const first: AutoPrRequest = { baseBranch: 'main', baseSha: baseline, draftSha: null, message: '第一次作业提交', files: [{ operation: 'create', path: '作业/答案.py', content: 'print(1)\n' }, { operation: 'create', path: 'old.txt', content: 'remove me\n' }] };
  const submitted = await page.request.post(`${root}/auto-pr`, { headers, data: first });
  assert.equal(submitted.status(), 201, await submitted.text());
  let result = await submitted.json() as AutoPrResult;
  const pullNumber = result.pull.number, branch = result.change.branch;
  assert.equal(result.appendSupported, true);
  const input = (sha: string, suffix: string): AutoPrRequest => ({ ...first, draftSha: sha, message: `追加 ${suffix}`, files: [{ operation: 'create', path: `${suffix}.txt`, content: suffix + '\n' }] });
  const verify = async (next: AutoPrResult, parent: string) => {
    assert.equal(next.pull.number, pullNumber); assert.equal(next.change.branch, branch); assert.equal(next.change.baseSha, parent);
    assert.equal(next.pull.headSha, next.change.commitSha); assert.equal(next.appendSupported, true);
    const { data: commit } = await adapter.request<{ parents: Array<{ sha: string }>; author: { login: string }; commit: { author: { name: string; email: string } } }>(`${native}/git/commits/${next.change.commitSha}`, actor);
    assert.deepEqual(commit.parents.map(p => p.sha), [parent]);
    assert.equal(commit.commit.author.name, actor.user.login); assert.equal(commit.commit.author.email, `${actor.user.login}@example.invalid`);
    assert.equal(await head(branch), next.change.commitSha); assert.equal(await head('main'), baseline);
  };
  const parent = result.change.commitSha;
  const appended = await page.request.post(`${root}/auto-pr`, { headers, data: { ...input(parent, '新增/说明'), files: [
    { operation: 'update', path: '作业/答案.py', content: 'print("你好")\n' }, { operation: 'delete', path: 'old.txt' },
    { operation: 'update', path: 'run.sh', content: '\ufeff#!/bin/sh\necho after\n' }, { operation: 'create', path: '新增/说明.txt', content: '中文路径\r\n' }
  ] } });
  assert.equal(appended.status(), 201, await appended.text()); result = await appended.json(); await verify(result, parent);
  assert.equal((await adapter.file(actor, repo.id, result.change.commitSha, '作业/答案.py')).content, 'print("你好")\n');
  const { data: tree } = await adapter.request<{ tree: Array<{ path: string; mode: string }> }>(`${native}/git/trees/${result.change.commitSha}?recursive=true`, actor);
  assert.equal(tree.tree.find(e => e.path === 'run.sh')?.mode, '100755'); assert.ok(!tree.tree.some(e => e.path === 'old.txt'));
  const raw = await adapter.request<Buffer>(`${native}/raw/${result.change.commitSha}/run.sh`, actor, {}, 'bytes');
  assert.deepEqual(raw.data, Buffer.from('\ufeff#!/bin/sh\necho after\n'));
  checks.push('real OAuth advertises verified capability; create/update/delete append preserves executable mode, UTF-8 BOM, Chinese paths and exact parent on same branch/PR; protected main unchanged');
  const noOp = await page.request.post(`${root}/auto-pr`, { headers, data: { ...input(result.change.commitSha, 'noop'), files: [{ operation: 'update', path: '作业/答案.py', content: 'print("你好")\n' }] } });
  assert.equal(noOp.status(), 422); assert.equal((await noOp.json()).error.code, 'NO_CHANGES');
  for (const data of [input(parent, 'stale-draft'), { ...input(result.change.commitSha, 'stale-base'), baseSha: baselineBefore }]) {
    const response = await page.request.post(`${root}/auto-pr`, { headers, data }); assert.equal(response.status(), 409, await response.text());
  }
  const old = result.change.commitSha;
  const concurrent = await Promise.all(['并发甲', '并发乙'].map(name => page.request.post(`${root}/auto-pr`, { headers, data: input(old, name) })));
  assert.deepEqual(concurrent.map(r => r.status()).sort(), [201, 409]);
  result = await concurrent.find(r => r.status() === 201)!.json(); await verify(result, old);
  const loser = await concurrent.find(r => r.status() === 409)!.json(); assert.ok(['STALE_DRAFT', 'AUTO_PR_CHANGED', 'GIT_WRITE_REJECTED'].includes(loser.error.code), loser.error.code);
  checks.push('no-op refused; stale base/draft refused; concurrent different-file uploads sharing draft SHA have one 201 and one 409, never two commits or duplicate PR');
  // A native API writer advances the same draft independently; old client SHA must not overwrite it.
  await send('/contents/external.txt', { branch, message: 'external writer', content: Buffer.from('native\n').toString('base64') });
  const external = await head(branch); assert.notEqual(external, result.change.commitSha);
  const staleExternal = await page.request.post(`${root}/auto-pr`, { headers, data: input(result.change.commitSha, 'stale-external') });
  assert.equal(staleExternal.status(), 409); assert.equal(await head(branch), external);
  checks.push('external native API advancement is detected even for an unrelated edited path');
  // Audit failures on either side of push must not lead to retries or rollback.
  await assert.rejects(publishAutoPr(adapter, input(external, 'audit-before'), access, event => { if (event === 'auto-pr.append.started') throw new Error('fixture audit unavailable'); }, { executable: 'git' }));
  assert.equal(await head(branch), external);
  await assert.rejects(publishAutoPr(adapter, input(external, 'audit-after'), access, event => { if (event === 'auto-pr.append.created') throw new Error('fixture audit unavailable'); }, { executable: 'git' }), failure('WRITE_OUTCOME_UNKNOWN'));
  let current = await head(branch); assert.notEqual(current, external);
  const afterAudit = current;
  const retry = await page.request.post(`${root}/auto-pr`, { headers, data: input(external, 'audit-after') }); assert.equal(retry.status(), 409); assert.equal(await head(branch), afterAudit);
  checks.push('pre-push audit failure leaves head unchanged; post-push audit failure reports uncertainty, preserves the applied commit and stale retry cannot duplicate it');
  // A disposable proxy forwards receive-pack, then discards its response after native processing.
  // This proves a real ambiguous transport is not retried or rolled back, not just an API mock.
  let receivePacks = 0;
  const receiveBodies: number[] = [];
  const proxy = createServer(async (request, response) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) if (value && !['host', 'connection', 'transfer-encoding', 'content-length'].includes(name)) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      const requestBody = Buffer.concat(chunks);
      const upstream = await fetch(adapter.config.giteaUrl + request.url, { method: request.method, headers, ...(request.method === 'POST' ? { body: requestBody } : {}) });
      const body = Buffer.from(await upstream.arrayBuffer());
      if (request.url?.endsWith('/git-receive-pack') && request.method === 'POST') {
        receiveBodies.push(requestBody.length);
        if (requestBody.subarray(0, 4096).includes(Buffer.from(`refs/heads/${branch}`))) { receivePacks++; response.destroy(); return; }
      }
      response.statusCode = upstream.status;
      upstream.headers.forEach((value, name) => { if (!['transfer-encoding', 'connection', 'content-encoding', 'content-length'].includes(name)) response.setHeader(name, value); });
      response.end(body);
    } catch { response.destroy(); }
  });
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    const address = proxy.address(); assert.ok(address && typeof address === 'object');
    const transport = new GiteaAdapter({ ...adapter.config, giteaUrl: `http://127.0.0.1:${address.port}` });
    await assert.rejects(publishAutoPr(transport, input(current, 'transport-unknown'), access, undefined, { executable: 'git' }), failure('WRITE_OUTCOME_UNKNOWN'));
    assert.equal(receivePacks, 1, `actual ref update requests; body sizes=${receiveBodies.join(',')}`); assert.notEqual(await head(branch), current); current = await head(branch);
  } finally { proxy.closeAllConnections(); await new Promise<void>(resolve => proxy.close(() => resolve())); }
  checks.push('real receive-pack response loss after native application returns WRITE_OUTCOME_UNKNOWN; exactly one push, applied head preserved, no retry/rollback');
  // Close just before the service's final PR recheck, then close immediately after successful push.
  let accesses = 0;
  await assert.rejects(publishAutoPr(adapter, input(current, 'closed-before'), async () => {
    if (++accesses === 6) await service.state(actor, repo, 'pulls', pullNumber, 'closed');
    return access();
  }, undefined, { executable: 'git' }), failure('AUTO_PR_CHANGED'));
  assert.ok(accesses >= 6); assert.equal(await head(branch), current);
  await service.state(actor, repo, 'pulls', pullNumber, 'open');
  let pushed = false;
  await assert.rejects(publishAutoPr(adapter, input(current, 'closed-after'), async () => {
    if (pushed) { pushed = false; await service.state(actor, repo, 'pulls', pullNumber, 'closed'); }
    return access();
  }, event => { if (event === 'auto-pr.append.created') pushed = true; }, { executable: 'git' }), failure('WRITE_OUTCOME_UNKNOWN'));
  assert.notEqual(await head(branch), current); current = await head(branch);
  assert.equal((await page.request.get(`${root}/auto-pr`)).status(), 200);
  const closed = await page.request.post(`${root}/auto-pr`, { headers, data: input(current, 'closed-recovery') }); assert.equal(closed.status(), 409);
  await service.state(actor, repo, 'pulls', pullNumber, 'open');
  checks.push('PR closed immediately before push prevents writes; closure after push is explicitly uncertain with branch preserved; closed history cannot create replacement PR');
  await service.setMember(actor, repo, reader.user.login, 'write');
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  try {
    const tab = await context.newPage(); await tab.goto(`${portal}/auth/login`);
    await tab.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(reader.user.login);
    await tab.getByLabel(/^(密码|Password)$/).fill(password);
    await tab.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    await tab.waitForURL(url => url.href === `${portal}/` || url.pathname === '/login/oauth/authorize');
    if (tab.url() !== `${portal}/`) await tab.getByRole('button', { name: /授权|Authorize/ }).click();
    await tab.waitForURL(`${portal}/`);
    const writer = { ...reader, accessToken: takeOAuth() }, writerMe = await (await tab.request.get(`${portal}/api/portal/v1/me`)).json();
    const writerHeaders = { Origin: portal, 'X-CSRF-Token': writerMe.csrfToken };
    const writerInitial = await tab.request.post(`${root}/auto-pr`, { headers: writerHeaders, data: first });
    assert.equal(writerInitial.status(), 201, await writerInitial.text());
    const writerResult = await writerInitial.json() as AutoPrResult;
    const writerAppend = await tab.request.post(`${root}/auto-pr`, { headers: writerHeaders, data: input(writerResult.change.commitSha, 'writer-append') });
    assert.equal(writerAppend.status(), 201, await writerAppend.text());
    const writerNext = await writerAppend.json() as AutoPrResult;
    assert.equal(writerNext.pull.number, writerResult.pull.number); assert.equal(writerNext.pull.author.id, writer.user.id);
    const writerHead = writerNext.change.commitSha, writerBranch = writerNext.change.branch;
    await send('/branch_protections', { rule_name: writerBranch, enable_push: false, enable_force_push: false, block_admin_merge_override: true });
    const protectedWrite = await tab.request.post(`${root}/auto-pr`, { headers: writerHeaders, data: input(writerHead, 'protected') });
    assert.equal(protectedWrite.status(), 409, await protectedWrite.text()); assert.equal((await protectedWrite.json()).error.code, 'GIT_WRITE_REJECTED');
    assert.equal(await head(writerBranch), writerHead);
    checks.push('ordinary non-admin OAuth collaborator appends to their own same PR; native branch protection refuses Git update with no ref movement');
    const writerAccess = async () => ({ identity: writer, repo: await adapter.repo(writer, repo.id) });
    await assert.rejects(appendGitChanges(adapter, { branch: writerBranch, expectedSha: writerHead, baseBranch: 'main', baseSha: baseline, message: 'revocation immediately before push', files: [{ operation: 'create', path: 'revoked.txt', content: 'blocked\n' }] }, writerAccess, async () => { await service.setMember(actor, repo, writer.user.login, 'read'); }, { executable: 'git' }), failure('INSUFFICIENT_PERMISSION'));
    assert.equal(await head(writerBranch), writerHead);
    const readonlyState = await tab.request.get(`${root}/auto-pr`); assert.equal((await readonlyState.json()).appendSupported, false);
    assert.equal((await tab.request.post(`${root}/auto-pr`, { headers: writerHeaders, data: input(writerHead, 'readonly') })).status(), 403);
    await service.setMember(actor, repo, reader.user.login, null);
    assert.equal((await tab.request.get(`${root}/auto-pr`)).status(), 404);
    checks.push('permission downgrade immediately before push blocks ref update; readonly capability false and writes 403; revoked private access 404');
  } finally { await context.close(); }
  assert.equal(await head('main'), baseline);
  assert.equal((await service.list(actor, repo, 'pulls', 'all', 1)).items.length, 2);
  writeFileSync(path.join(work, 'auto-pr-append-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: true, realGitHTTP: true, appendEnabledOnlyInFixture: true, baseline, branch, pullNumber, checks }, null, 2));
  return `B auto PR append: ${checks.length} real OAuth/Git portal checks`;
}
