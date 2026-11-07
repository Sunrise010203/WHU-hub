// Disposable fixture only. OAuth is captured in memory by the test harness, never saved.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { withBareGit, type BareGit } from '../server/git-process';

export async function verifyGitLease(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, password: string, work: string, takeOAuth: () => string) {
  const checks: string[] = []; let decision = 'NO_GO', filterAdvertised = false;
  const actor = { ...owner, accessToken: takeOAuth() };
  assert.equal((await adapter.currentUser(actor)).id, owner.user.id);
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  let writer: Identity;
  try {
    const tab = await context.newPage(); await tab.goto(`${portal}/auth/login`);
    await tab.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(contributor.user.login);
    await tab.getByLabel(/^(密码|Password)$/).fill(password);
    await tab.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    await tab.waitForURL(url => url.href === `${portal}/` || url.pathname === '/login/oauth/authorize');
    if (tab.url() !== `${portal}/`) await tab.getByRole('button', { name: /授权|Authorize/ }).click();
    await tab.waitForURL(`${portal}/`);
    writer = { ...contributor, accessToken: takeOAuth() };
    assert.equal((await adapter.currentUser(writer)).id, contributor.user.id);
  } finally { await context.close(); }
  try {
    const repo = await service.create(actor, { name: 'isolated-git-lease', description: 'Tiny disposable Git protocol probe', visibility: 'private' });
    await service.setMember(actor, repo, writer.user.login, 'write');
    const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${repo.name}`, remote = `${adapter.config.giteaUrl}/${encodeURIComponent(repo.owner)}/${repo.name}.git`;
    const send = async <T>(suffix: string, body?: unknown) => (await adapter.request<T>(root + suffix, actor, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).data;
    const baseline = (await adapter.tree(actor, repo.id, 'main', '')).commitSha, branch = `auto-pr/${writer.user.login}`, ref = `refs/heads/${branch}`;
    await send('/branches', { new_branch_name: branch, old_ref_name: baseline });
    const pull = await service.open(writer, repo, 'pulls', { title: 'Explicit lease probe', body: '', base: 'main', head: branch });
    const head = async (name = branch) => (await send<{ name: string; commit: { id: string } }>(`/branches/${encodeURIComponent(name)}`)).commit.id;
    const capability = await fetch(`${remote}/info/refs?service=git-upload-pack`, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${writer.accessToken}`, 'Git-Protocol': 'version=2' } });
    assert.equal(capability.status, 200);
    const advertised = await capability.text();
    filterAdvertised = /fetch=[^\n]*\bfilter\b/.test(advertised);
    await withBareGit({ origin: adapter.config.giteaUrl, token: writer.accessToken! }, async first => {
      await withBareGit({ origin: adapter.config.giteaUrl, token: writer.accessToken! }, async second => {
        for (const git of [first, second]) {
          const listing = await git.run(['ls-remote', remote, ref]); assert.equal(listing.code, 0); assert.ok(listing.out.toString().includes(baseline));
          // Known tiny fixture only. Production must require partial fetch capability instead.
          assert.equal((await git.run(['fetch', '--quiet', '--no-tags', '--depth=1', remote, ref])).code, 0);
        }
        checks.push('real current-user OAuth bearer token authorizes Git HTTP read/fetch without passwords or admin tokens');
        const prepare = async (git: BareGit, parent: string, file: string) => {
          assert.equal((await git.run(['read-tree', parent])).code, 0);
          const blob = await git.run(['hash-object', '-w', '--stdin'], Buffer.from(file + '\n')); assert.equal(blob.code, 0);
          assert.equal((await git.run(['update-index', '-z', '--index-info'], Buffer.from(`100644 ${blob.out.toString().trim()}\t${file}\0`))).code, 0);
          const tree = await git.run(['write-tree']); assert.equal(tree.code, 0);
          const commit = await git.run(['-c', `user.name=${writer.user.login}`, '-c', `user.email=${writer.user.login}@example.invalid`, 'commit-tree', tree.out.toString().trim(), '-p', parent], Buffer.from('Lease fixture\n')); assert.equal(commit.code, 0);
          const sha = commit.out.toString().trim(); assert.match(sha, /^[a-f0-9]{40}$/);
          assert.equal((await git.run(['rev-list', '--parents', '-n', '1', sha])).out.toString().trim(), `${sha} ${parent}`);
          return sha;
        };
        const a = await prepare(first, baseline, 'first.txt'), b = await prepare(second, baseline, 'second.txt');
        const push = (git: BareGit, sha: string, expected: string, target = ref) => git.run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=${target}:${expected}`, remote, `${sha}:${target}`]);
        const results = await Promise.all([push(first, a, baseline), push(second, b, baseline)]);
        assert.equal(results.filter(result => result.code === 0).length, 1);
        const winner = await head(); assert.ok(winner === a || winner === b);
        checks.push('two concurrent different-file commits sharing one expected head have exactly one native receive-pack winner');
        // An already-equal destination is a no-op, not a lease update. Test a genuinely different candidate.
        const stale = await push(winner === a ? second : first, winner === a ? b : a, baseline); assert.notEqual(stale.code, 0); assert.equal(await head(), winner);
        checks.push('explicit old-head lease rejects stale upload even when the changed file was not concurrently edited');
        const winningGit = winner === a ? first : second, next = await prepare(winningGit, winner, '第三份.txt');
        assert.equal((await push(winningGit, next, winner)).code, 0); assert.equal(await head(), next);
        const current = await service.detail(actor, repo, 'pulls', pull.number);
        assert.equal('headSha' in current && current.headSha, next); assert.equal((await service.list(actor, repo, 'pulls', 'open', 1)).items.length, 1);
        checks.push('fast-forward exact-parent lease appends on the same branch and same native PR; main unchanged');
        await send('/branch_protections', { rule_name: branch, enable_push: false, enable_force_push: false, block_admin_merge_override: true });
        const protectedSha = await prepare(winningGit, next, 'blocked.txt');
        assert.notEqual((await push(winningGit, protectedSha, next)).code, 0); assert.equal(await head(), next);
        checks.push('native branch protection rejects the ordinary OAuth writer without moving the protected ref');
        const permissionRef = 'refs/heads/lease-permissions';
        await send('/branches', { new_branch_name: 'lease-permissions', old_ref_name: next });
        await service.setMember(actor, repo, writer.user.login, 'read');
        assert.notEqual((await push(winningGit, protectedSha, next, permissionRef)).code, 0); assert.equal(await head('lease-permissions'), next);
        await service.setMember(actor, repo, writer.user.login, null);
        assert.notEqual((await winningGit.run(['ls-remote', remote, permissionRef])).code, 0);
        assert.equal(await head('lease-permissions'), next);
        checks.push('read-only cannot push to an unprotected ref; revoked OAuth identity cannot read the private Git remote');
        assert.equal(await head('main'), baseline);
      });
    });
    decision = filterAdvertised ? 'GO' : 'NO_GO_MISSING_FETCH_FILTER';
    return `B Git OAuth lease: ${checks.length} real checks; decision=${decision}`;
  } finally {
    writeFileSync(path.join(work, 'git-lease-capabilities.json'), JSON.stringify({ timestamp: new Date().toISOString(), isolated: true, realOAuth: true, realGitHTTP: true, decision, filterAdvertised, checks, scope: 'NATIVE_CAPABILITY_ONLY_NOT_APPEND_ENABLEMENT' }, null, 2));
  }
}
