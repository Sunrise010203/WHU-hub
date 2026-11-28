// Product reads use real four-scope OAuth. Native mutations only prepare disposable fixtures.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';
import { withBareGit } from '../server/git-process';

export async function verifyForkReadLineagePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, middleOwner: Identity, leafOwner: Identity, reviewer: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], evidence: Record<string, any> = {}, requests: Array<{ path: string; search: string; method: string }> = [], pageErrors: string[] = [];
  let completed = false, phase = 'setup', revokeOn: 'diff' | 'reviews' | undefined;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const native = async (r: Repository, suffix: string, who = leafOwner, data?: unknown, method = data === undefined ? 'GET' : 'POST') => (await adapter.request<any>(root(r) + suffix, who, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
  const head = async (r: Repository, branch = 'main') => (await native(r, '/branches/' + encodeURIComponent(branch))).commit.id as string;
  const status = async (r: Repository, suffix = '') => { const response = await fetch(adapter.config.giteaUrl + root(r) + suffix, { headers: { Authorization: 'Bearer ' + reviewer.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); await response.body?.cancel(); return response.status; };
  const add = async (r: Repository, file: string, text: string, who = leafOwner) => native(r, '/contents/' + file, who, { branch: 'main', message: 'Synthetic read fixture', content: Buffer.from(text).toString('base64') });
  const upstream = await service.create(owner, { name: 'read-root', description: 'Disposable private ancestor reads', visibility: 'private' });
  for (const who of [middleOwner, leafOwner, reviewer]) await service.setMember(owner, upstream, who.user.login, 'read');
  const fork = async (base: Repository, who: Identity, name: string) => { const result = await native(base, '/forks', who, { name }); let repo = await adapter.repo(who, result.id); for (let i = 0; i < 40 && repo.empty; i++) { await new Promise(resolve => setTimeout(resolve, 250)); repo = await adapter.repo(who, result.id); } assert.equal(repo.empty, false); assert.equal(repo.parentId, base.id); return repo; };
  const middle = await fork(upstream, middleOwner, 'read-middle');
  for (const who of [leafOwner, reviewer]) await service.setMember(middleOwner, middle, who.user.login, 'read');
  await add(middle, 'middle.txt', 'PRIVATE-MIDDLE\n', middleOwner);
  const source = await fork(middle, leafOwner, 'read-leaf');
  await service.setMember(leafOwner, source, reviewer.user.login, 'read');
  await add(source, 'leaf.txt', 'PRIVATE-LEAF\n');
  const pulls = new Map<number, any>();
  for (const base of [upstream, middle]) {
    const pr = await native(base, '/pulls', leafOwner, { title: 'Synthetic ancestor read', base: 'main', head: `${source.owner}:main`, allow_maintainer_edit: false }); pulls.set(base.id, pr);
    const author = base.id === upstream.id ? owner : middleOwner;
    for (const event of ['APPROVED', 'REQUEST_CHANGES', 'COMMENT']) await native(base, `/pulls/${pr.number}/reviews`, author, { event, body: 'PRIVATE-REVIEW-' + event, commit_id: pr.head.sha });
  }
  const baseline = [await head(upstream), await head(middle), await head(source)];
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Fork ancestor read acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_FORK_DIFF_ENABLED: 'true', WEB_FORK_REVIEWS_ENABLED: 'true', WEB_FORK_REVIEW_WRITE_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'fork-read-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const u = new URL(String(url)), method = init?.method || 'GET'; if (u.pathname.startsWith('/api/')) requests.push({ path: u.pathname, search: u.search, method });
    const response = await fetch(url, init);
    if (revokeOn && response.status === 200 && (revokeOn === 'diff' ? u.pathname.includes('/compare/') : u.pathname.endsWith('/reviews'))) {
      const kind = revokeOn; revokeOn = undefined;
      const body = await response.clone().text(); assert.ok(body.includes(kind === 'diff' ? 'PRIVATE-LEAF' : 'PRIVATE-REVIEW'));
      await service.setMember(middleOwner, middle, reviewer.user.login, null); assert.equal(await status(middle), 404); evidence['revokedAfter' + kind] = true;
    }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); console.log('PASS Fork ancestor reads OAuth: ' + label); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(25000); page.on('pageerror', error => pageErrors.push(error.message));
    const login = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(login.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(reviewer.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(reviewer.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, reviewer.user.id); const headers = { Origin: origin, 'X-CSRF-Token': me.csrfToken };
    const endpoint = (base: Repository, kind: 'diff' | 'reviews', pr = pulls.get(base.id), sha = pr.head.sha, pageNo = 1) => `/repos/${base.id}/pulls/${pr.number}/${kind === 'diff' ? 'fork-diff' : 'fork-reviews'}?headRepoId=${source.id}&base=${pr.base.sha}&head=${sha}${kind === 'reviews' ? '&page=' + pageNo : ''}`;
    const get = async (url: string, expected = 200) => { const response = await page.request.get(api + url, { headers }); const body = await response.text(); assert.equal(response.status(), expected, body.slice(0, 300)); assert.equal(response.headers()['cache-control'], 'no-store, private'); if (expected !== 200) assert.doesNotMatch(body, /PRIVATE|SENTINEL/); return response.json(); };
    await step('independent read-only reviewer reads exact immutable three-dot Diff for original and intermediate targets', async () => {
      for (const repo of [upstream, middle, source]) { const access = await adapter.repo(reviewer, repo.id); assert.equal(access.permissions.read, true); assert.equal(access.permissions.write, false); assert.equal(access.permissions.admin, false); }
      for (const base of [upstream, middle]) {
        const pr = pulls.get(base.id), result = await get(endpoint(base, 'diff'));
        const raw = (await adapter.request<Buffer>(`${root(base)}/compare/${pr.base.sha}...${pr.head.sha}?output=diff`, reviewer, {}, 'bytes')).data.toString();
        assert.equal(result.text, raw); assert.ok(raw.includes('+PRIVATE-LEAF')); assert.equal(raw.includes('+PRIVATE-MIDDLE'), base.id === upstream.id);
        assert.deepEqual([result.baseRepoId, result.headRepoId, result.baseSha, result.headSha, result.comparison], [base.id, source.id, pr.base.sha, pr.head.sha, 'three-dot']);
      }
    });
    await step('both submitted review histories preserve every native flag and commit attribution without inferred validity', async () => {
      for (const base of [upstream, middle]) {
        const result = await get(endpoint(base, 'reviews')), pr = pulls.get(base.id), rows = await native(base, `/pulls/${pr.number}/reviews?page=1&limit=20`, reviewer);
        assert.equal(result.items.length, 3); assert.equal(result.context.baseRepoId, base.id); assert.equal(result.context.headRepoId, source.id);
        assert.deepEqual(new Set(result.items.map((r: any) => r.state)), new Set(['APPROVED', 'REQUEST_CHANGES', 'COMMENT']));
        for (const item of result.items) { const raw = rows.find((r: any) => r.id === item.id); for (const field of ['body', 'state', 'dismissed', 'stale', 'official']) assert.equal(item[field], raw[field]); assert.equal(item.commitSha, raw.commit_id); assert.equal(item.headMatches, raw.commit_id === pr.head.sha); }
      }
    });
    await step('real review pagination preserves all unique IDs and rejects duplicate version queries', async () => {
      const pr = pulls.get(upstream.id); for (let i = 0; i < 20; i++) await native(upstream, `/pulls/${pr.number}/reviews`, owner, { event: 'COMMENT', body: 'Synthetic pagination ' + i, commit_id: pr.head.sha });
      const p1 = await get(endpoint(upstream, 'reviews')), p2 = await get(endpoint(upstream, 'reviews', pr, pr.head.sha, 2));
      assert.equal(p1.items.length, 20); assert.equal(p1.hasMore, true); assert.equal(p2.items.length, 3); assert.equal(p2.hasMore, false); assert.equal(new Set([...p1.items, ...p2.items].map((r: any) => r.id)).size, 23);
      assert.deepEqual((await get(endpoint(upstream, 'reviews', pr, pr.head.sha, 3))).items, []);
      for (const kind of ['diff', 'reviews'] as const) await get(endpoint(upstream, kind) + '&head=' + pr.head.sha, 400);
    });
    await step('actual source, base and intermediate revocations deny both endpoints without exposing previously imported content', async () => {
      for (const [repo, repoOwner] of [[upstream, owner], [middle, middleOwner], [source, leafOwner]] as const) {
        await service.setMember(repoOwner, repo, reviewer.user.login, null); assert.equal(await status(repo), 404);
        for (const kind of ['diff', 'reviews'] as const) await get(endpoint(upstream, kind), 404);
        await service.setMember(repoOwner, repo, reviewer.user.login, 'read');
      }
      for (const kind of ['diff', 'reviews'] as const) await get(endpoint(upstream, kind));
    });
    await step('actual intermediate revocation after full native content retrieval suppresses Diff and review response bytes', async () => {
      for (const kind of ['diff', 'reviews'] as const) { revokeOn = kind; await get(endpoint(upstream, kind), 404); assert.equal(revokeOn, undefined); assert.equal(evidence['revokedAfter' + kind], true); await service.setMember(middleOwner, middle, reviewer.user.login, 'read'); await get(endpoint(upstream, kind)); }
    });
    await step('deleted source branch cannot be authorized by a retained PR head', async () => {
      await native(source, '/branches', leafOwner, { new_branch_name: 'deleted', old_branch_name: 'main' }); const pr = await native(upstream, '/pulls', leafOwner, { title: 'Deleted source fixture', base: 'main', head: `${source.owner}:deleted` });
      await native(source, '/branches/deleted', leafOwner, undefined, 'DELETE'); assert.equal(await status(source, '/branches/deleted'), 404); const retained = await native(upstream, '/pulls/' + pr.number, reviewer); assert.equal(retained.head.sha, pr.head.sha); evidence.deletedNativePull = retained; assert.equal(retained.state, 'open'); assert.equal(retained.head.ref, `refs/pull/${pr.number}/head`);
      // Native keeps an open PR with an internal refs/pull head after deletion. It is not a real source branch.
      for (const kind of ['diff', 'reviews'] as const) await get(endpoint(upstream, kind, pr), 422);
      assert.equal(await status(source, '/branches/deleted'), 404); evidence.deleted = { number: pr.number, retainedHead: pr.head.sha, nativeState: retained.state };
    });
    await step('exact-lease source rewrite rejects old dual-SHA reads without restoring the overwritten head', async () => {
      await native(source, '/branches', leafOwner, { new_branch_name: 'rewritten', old_branch_name: 'main' }); const pr = await native(upstream, '/pulls', leafOwner, { title: 'Rewritten source fixture', base: 'main', head: `${source.owner}:rewritten` });
      await withBareGit({ origin: adapter.config.giteaUrl, token: leafOwner.accessToken! }, async git => { const run = async (args: string[]) => { const r = await git.run(args); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); }; const remote = `${adapter.config.giteaUrl}/${source.owner}/${source.name}.git`; await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', remote, 'refs/heads/rewritten']); assert.equal(await run(['rev-parse', 'FETCH_HEAD']), pr.head.sha); const previous = await run(['rev-parse', 'FETCH_HEAD~1']); await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/rewritten:${pr.head.sha}`, remote, `${previous}:refs/heads/rewritten`]); evidence.actualRewriteHead = previous; });
      for (const kind of ['diff', 'reviews'] as const) await get(endpoint(upstream, kind, pr), 409);
      assert.equal(await head(source, 'rewritten'), evidence.actualRewriteHead);
    });
    await step('current head listing preserves historical review heads instead of marking them current', async () => {
      await add(source, 'later.txt', 'PRIVATE-LATER\n'); const next = await head(source), pr = pulls.get(upstream.id);
      for (const kind of ['diff', 'reviews'] as const) await get(endpoint(upstream, kind), 409);
      const current = await get(endpoint(upstream, 'reviews', pr, next)); assert.ok(current.items.every((r: any) => r.commitSha === pr.head.sha && !r.headMatches)); evidence.currentHead = next;
    });
    await step('both flags enabled still refuse review submission and leave existing hidden PENDING and comments unchanged', async () => {
      const pr = pulls.get(upstream.id), suffix = `/pulls/${pr.number}/reviews`, pending = await native(upstream, suffix, reviewer, { event: 'PENDING', body: 'HIDDEN-PENDING-SENTINEL', commit_id: evidence.currentHead, comments: [{ path: 'leaf.txt', new_position: 1, body: 'HIDDEN-LINE-SENTINEL' }] });
      const draft = await native(upstream, suffix + '/' + pending.id, reviewer), comments = await native(upstream, suffix + '/' + pending.id + '/comments', reviewer); assert.ok(comments.length > 0);
      await get(endpoint(upstream, 'reviews', pr, evidence.currentHead, 2), 422);
      const response = await page.request.post(api + `/repos/${upstream.id}/pulls/${pr.number}/fork-reviews`, { headers, data: { headRepoId: source.id, base: pr.base.sha, head: evidence.currentHead, event: 'COMMENT', body: 'MUST-NOT-PUBLISH' } }); assert.equal(response.status(), 422);
      assert.deepEqual(await native(upstream, suffix + '/' + pending.id, reviewer), draft); assert.deepEqual(await native(upstream, suffix + '/' + pending.id + '/comments', reviewer), comments); evidence.pendingUnchanged = true;
    });
    await step('product REST remains GET-only and logout denies saved read inputs without moving primary heads', async () => {
      assert.ok(requests.length > 0); assert.ok(requests.every(r => r.method === 'GET')); assert.deepEqual(pageErrors, []); assert.deepEqual([await head(upstream), await head(middle)], baseline.slice(0, 2)); assert.equal(await head(source), evidence.currentHead);
      assert.equal((await page.request.post(origin + '/auth/logout', { headers })).status(), 200); await get(endpoint(upstream, 'diff'), 401);
    });
    completed = true; return `Fork ancestor Diff/submitted review reads: ${checks.length} real original-four-scope OAuth groups; NOT full R01.6 or review writes`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'fork-read-lineage-portal.json'), JSON.stringify({ completed, phase, checks, evidence, requests, pageErrors, realOAuth: true, originalScopes: OAUTH_SCOPES, productReviewWrites: false, sourceCodeExecuted: false, modelOrRunnerUsed: false, fullR01_6: false }, null, 2)); }
}

