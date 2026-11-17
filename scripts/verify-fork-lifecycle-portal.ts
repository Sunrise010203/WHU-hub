// Real original-four-scope OAuth against disposable private repositories only.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';
import { withBareGit } from '../server/git-process';

export async function verifyForkLifecyclePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, middleOwner: Identity, actor: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], requests: Array<{ path: string; method: string }> = [], pageErrors: string[] = [], evidence: Record<string, any> = {};
  let completed = false, phase = 'setup', revokeAfterPull = false;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const native = async (r: Repository, suffix = '', who = actor, data?: unknown, method = data === undefined ? 'GET' : 'POST') => (await adapter.request<any>(root(r) + suffix, who, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
  const status = async (r: Repository, suffix = '') => { const response = await fetch(adapter.config.giteaUrl + root(r) + suffix, { headers: { Authorization: 'Bearer ' + actor.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); await response.body?.cancel(); return response.status; };
  const head = async (r: Repository, branch = 'main') => (await native(r, '/branches/' + encodeURIComponent(branch))).commit.id as string;
  const primaryRefs = async (r: Repository) => (await native(r, '/git/refs')).filter((x: any) => /^refs\/(heads|tags)\//.test(x.ref)).sort((a: any, b: any) => a.ref.localeCompare(b.ref));
  const add = async (r: Repository, file: string, text: string, who = actor, branch = 'main') => native(r, '/contents/' + file, who, { branch, message: 'Synthetic lifecycle fixture', content: Buffer.from(text).toString('base64') });
  const upstream = await service.create(owner, { name: 'lifecycle-root', description: 'Disposable ancestor contribution lifecycle', visibility: 'private' });
  await service.setMember(owner, upstream, middleOwner.user.login, 'read'); await service.setMember(owner, upstream, actor.user.login, 'read');
  const accepted = await native(upstream, '/forks', middleOwner, { name: 'lifecycle-middle' }); let middle = await adapter.repo(middleOwner, accepted.id);
  for (let i = 0; i < 40 && middle.empty; i++) { await new Promise(resolve => setTimeout(resolve, 250)); middle = await adapter.repo(middleOwner, accepted.id); }
  assert.equal(middle.empty, false); await service.setMember(middleOwner, middle, actor.user.login, 'read'); await add(middle, 'middle.txt', 'PRIVATE-MIDDLE\n', middleOwner);
  const dbPath = path.join(work, 'fork-lifecycle-security.sqlite');
  const audits = () => { const db = new DatabaseSync(dbPath, { readOnly: true }); try { return db.prepare("SELECT event,actor,detail FROM security_audit WHERE event LIKE 'fork.create.%' OR event LIKE 'fork.pull.%' ORDER BY id").all() as Array<{ event: string; actor: string; detail: string }>; } finally { db.close(); } };
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Fork lifecycle acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_FORKS_ENABLED: 'true', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; if (p.startsWith('/api/')) requests.push({ path: p, method });
    const response = await fetch(url, init);
    if (revokeAfterPull && method === 'POST' && p === root(upstream) + '/pulls' && response.status === 201) {
      revokeAfterPull = false; evidence.appliedBeforeRevoke = await response.clone().json();
      await service.setMember(middleOwner, middle, actor.user.login, null); assert.equal(await status(middle), 404); evidence.intermediateActuallyRevokedAfterCreate = true;
    }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Fork lifecycle OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(25000); page.on('pageerror', error => pageErrors.push(error.message));
    const login = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(login.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); const headers = { Origin: origin, 'X-CSRF-Token': me.csrfToken };
    const get = async (url: string, expected = 200) => { const response = await page.request.get(api + url, { headers }); assert.equal(response.status(), expected, (await response.text()).slice(0, 300)); assert.equal(response.headers()['cache-control'], 'no-store, private'); return response.json(); };
    const post = async (url: string, data: unknown, expected: number) => { const response = await page.request.post(api + url, { headers, data }); assert.equal(response.status(), expected, (await response.text()).slice(0, 300)); return response.json(); };
    const productPosts = () => requests.filter(r => r.method === 'POST').length;
    let source!: Repository;
    const select = async (base: Repository, branch = 'main') => ({ title: 'PRIVATE-PROPOSAL', body: 'PRIVATE-BODY', baseBranch: 'main', baseSha: await head(base), headRepoId: source.id, headBranch: branch, headSha: await head(source, branch) });
    await step('ordinary original-four-scope reader creates a personal Fork of the selected Fork exactly once', async () => {
      const before = [await primaryRefs(upstream), await primaryRefs(middle)]; assert.equal((await adapter.repo(actor, middle.id)).permissions.write, false);
      const result = await post(`/repos/${middle.id}/forks`, { name: 'lifecycle-leaf' }, 202); source = await adapter.repo(actor, result.forkRepoId);
      assert.equal(result.sourceRepoId, middle.id); assert.equal(source.parentId, middle.id); assert.equal(source.ownerId, actor.user.id); assert.equal(source.ownerType, 'individual'); assert.equal(source.visibility, 'private'); assert.equal(productPosts(), 1);
      assert.deepEqual([await primaryRefs(upstream), await primaryRefs(middle)], before); evidence.created = result;
    });
    await step('ID-only ready status proves both the original ancestor and selected intermediate target', async () => {
      let ready: any; for (let i = 0; i < 40; i++) { ready = await get(`/repos/${middle.id}/forks/${source.id}`); if (ready.state === 'ready') break; await new Promise(resolve => setTimeout(resolve, 250)); }
      assert.equal(ready.state, 'ready'); assert.equal(ready.headSha, await head(middle)); const rootReady = await get(`/repos/${upstream.id}/forks/${source.id}`); assert.equal(rootReady.headSha, ready.headSha); assert.equal(rootReady.state, 'ready');
      assert.equal(Buffer.from((await native(source, '/contents/middle.txt')).content.replace(/\s/g, ''), 'base64').toString(), 'PRIVATE-MIDDLE\n'); evidence.ready = { intermediate: ready, original: rootReady };
      await service.setMember(actor, source, owner.user.login, 'read'); await service.setMember(actor, source, middleOwner.user.login, 'read'); await add(source, 'leaf.txt', 'PRIVATE-LEAF\n');
    });
    await step('indirect contribution creates real exact-identity PRs to the original and Fork target without moving heads', async () => {
      const refs = [await primaryRefs(upstream), await primaryRefs(middle), await primaryRefs(source)], results = [];
      for (const base of [upstream, middle]) { const input = await select(base), result = await post(`/repos/${base.id}/fork-pulls`, input, 201); assert.equal(result.baseRepoId, base.id); assert.equal(result.headRepoId, source.id); assert.equal(result.baseSha, input.baseSha); assert.equal(result.headSha, input.headSha); assert.equal(result.author.id, actor.user.id); const actual = await native(base, '/pulls/' + result.number); assert.equal(actual.head.repo.id, source.id); assert.equal(actual.base.repo.id, base.id); assert.equal(actual.allow_maintainer_edit, false); results.push(result); }
      assert.deepEqual([await primaryRefs(upstream), await primaryRefs(middle), await primaryRefs(source)], refs); assert.equal(productPosts(), 3); evidence.pulls = results;
    });
    await step('actual intermediate read revocation denies saved PR inputs and status without another POST', async () => {
      const input = await select(upstream), before = productPosts(), count = audits().length; await service.setMember(middleOwner, middle, actor.user.login, null); assert.equal(await status(middle), 404);
      await get(`/repos/${upstream.id}/forks/${source.id}`, 404); await post(`/repos/${upstream.id}/fork-pulls`, input, 404); assert.equal(productPosts(), before); assert.equal(audits().length, count); await service.setMember(middleOwner, middle, actor.user.login, 'read');
    });
    await step('deleted source branch remains absent even when an existing native PR retains its old head', async () => {
      await native(source, '/branches', actor, { new_branch_name: 'deleted', old_branch_name: 'main' }); const input = await select(upstream, 'deleted'), cached = await native(upstream, '/pulls', actor, { title: 'Synthetic deleted PR', base: 'main', head: `${source.owner}:deleted` });
      await native(source, '/branches/deleted', actor, undefined, 'DELETE'); assert.equal(await status(source, '/branches/deleted'), 404); assert.equal((await native(upstream, '/pulls/' + cached.number)).head.sha, input.headSha);
      const before = productPosts(); await post(`/repos/${upstream.id}/fork-pulls`, input, 404); assert.equal(productPosts(), before); assert.equal(await status(source, '/branches/deleted'), 404); evidence.deleted = { pull: cached.number, oldHead: input.headSha };
    });
    await step('actual exact-lease source rewrite rejects the old PR input without restoring or overwriting the winner', async () => {
      await native(source, '/branches', actor, { new_branch_name: 'rewritten', old_branch_name: 'main' }); const input = await select(upstream, 'rewritten'), before = productPosts();
      await withBareGit({ origin: adapter.config.giteaUrl, token: actor.accessToken! }, async git => { const run = async (args: string[]) => { const r = await git.run(args); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); }; const remote = `${adapter.config.giteaUrl}/${source.owner}/${source.name}.git`; await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', remote, 'refs/heads/rewritten']); assert.equal(await run(['rev-parse', 'FETCH_HEAD']), input.headSha); const previous = await run(['rev-parse', 'FETCH_HEAD~1']); await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/rewritten:${input.headSha}`, remote, `${previous}:refs/heads/rewritten`]); evidence.actualRewriteHead = previous; });
      await post(`/repos/${upstream.id}/fork-pulls`, input, 409); assert.equal(await head(source, 'rewritten'), evidence.actualRewriteHead); assert.equal(productPosts(), before);
    });
    await step('actually created PR followed by intermediate revocation stays503 unknown with one retained PR and no replay', async () => {
      await native(source, '/branches', actor, { new_branch_name: 'post-revoke', old_branch_name: 'main' }); const input = await select(upstream, 'post-revoke'), before = productPosts(); revokeAfterPull = true;
      const result = await post(`/repos/${upstream.id}/fork-pulls`, input, 503); assert.equal(result.error.code, 'WRITE_OUTCOME_UNKNOWN'); assert.equal(revokeAfterPull, false); assert.equal(evidence.intermediateActuallyRevokedAfterCreate, true); assert.equal(productPosts(), before + 1);
      const actual = await native(upstream, '/pulls/' + evidence.appliedBeforeRevoke.number); assert.equal(actual.head.repo.id, source.id); assert.equal(actual.head.sha, input.headSha); assert.equal(await head(source, input.headBranch), input.headSha); assert.equal(audits().at(-1)?.event, 'fork.pull.uncertain'); await service.setMember(middleOwner, middle, actor.user.login, 'read');
      const all = await native(upstream, '/pulls?state=open&limit=50'); assert.equal(all.filter((p: any) => p.head.ref === 'post-revoke' && p.head.repo.id === source.id).length, 1);
    });
    await step('CSRF, logout, original-actor audit and exact native mutation allowlist remain intact', async () => {
      const rows = audits(); assert.ok(rows.every(r => r.actor === String(actor.user.id))); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|fake-|http:|access_token/);
      const counts = Object.fromEntries(['fork.create.started', 'fork.create.created', 'fork.pull.started', 'fork.pull.created', 'fork.pull.uncertain'].map(event => [event, rows.filter(r => r.event === event).length])); assert.deepEqual(counts, { 'fork.create.started': 1, 'fork.create.created': 1, 'fork.pull.started': 3, 'fork.pull.created': 2, 'fork.pull.uncertain': 1 }); evidence.auditCounts = counts;
      const mutations = requests.filter(r => r.method !== 'GET'); assert.equal(mutations.length, 4); assert.ok(mutations.every(r => r.method === 'POST' && (r.path === root(middle) + '/forks' || [root(upstream), root(middle)].some(base => r.path === base + '/pulls')))); assert.deepEqual(pageErrors, []);
      assert.equal((await page.request.post(api + `/repos/${upstream.id}/fork-pulls`, { data: await select(upstream) })).status(), 403); assert.equal((await page.request.post(origin + '/auth/logout', { headers })).status(), 200); await get(`/repos/${upstream.id}/forks/${source.id}`, 401); assert.equal(productPosts(), 4);
    });
    completed = true; return `Fork ancestor creation/status/PR lifecycle: ${checks.length} real four-scope OAuth groups; NOT full R01.6`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'fork-lifecycle-portal.json'), JSON.stringify({ completed, phase, checks, evidence, requests, pageErrors, realOAuth: true, originalScopes: OAUTH_SCOPES, sourceCodeExecuted: false, modelOrRunnerUsed: false, fullR01_6: false }, null, 2)); }
}
