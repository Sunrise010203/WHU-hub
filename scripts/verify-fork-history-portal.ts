// Real original-four-scope OAuth; all repositories and Git bytes are fictional.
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

export async function verifyForkHistoryPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, middleOwner: Identity, actor: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], pageErrors: string[] = [], requests: Array<{ path: string; method: string }> = [], evidence: Record<string, any> = {};
  let completed = false, phase = 'setup', revokeAfterPush = false;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const remote = (r: Repository) => `${adapter.config.giteaUrl}/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}.git`;
  const native = async (r: Repository, suffix: string, who = actor, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>(root(r) + suffix, who, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const status = async (r: Repository, suffix: string, who = actor) => { const response = await fetch(adapter.config.giteaUrl + root(r) + suffix, { headers: { Authorization: 'Bearer ' + who.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); await response.body?.cancel(); return response.status; };
  const head = async (r: Repository, branch = 'main') => (await native(r, '/branches/' + encodeURIComponent(branch))).commit.id as string;
  const add = (r: Repository, filename: string, text: string, who: Identity, branch = 'main') => native(r, '/contents/' + filename, who, { branch, message: 'Synthetic history fixture', content: Buffer.from(text).toString('base64') });
  const primaryRefs = async (r: Repository) => (await native(r, '/git/refs')).filter((x: any) => /^refs\/(heads|tags)\//.test(x.ref)).sort((a: any, b: any) => a.ref.localeCompare(b.ref));
  const forkOf = async (r: Repository, who: Identity, name: string) => { const accepted = await native(r, '/forks', who, { name }); let fork = await adapter.repo(who, accepted.id); for (let i = 0; i < 40 && fork.empty; i++) { await new Promise(resolve => setTimeout(resolve, 250)); fork = await adapter.repo(who, accepted.id); } assert.equal(fork.empty, false); return fork; };
  const upstream = await service.create(owner, { name: 'history-oauth-root', description: 'Disposable full bounded parent closure', visibility: 'private' });
  await service.setMember(owner, upstream, middleOwner.user.login, 'read'); await service.setMember(owner, upstream, actor.user.login, 'read');
  await add(upstream, 'a.txt', 'BASE\n', owner);
  const middle = await forkOf(upstream, middleOwner, 'history-oauth-middle'); await service.setMember(middleOwner, middle, actor.user.login, 'read');
  await add(middle, 'middle.txt', 'PRIVATE-MIDDLE\n', middleOwner);
  const source = await forkOf(middle, actor, 'history-oauth-leaf'); assert.equal(source.parentId, middle.id); assert.equal(middle.parentId, upstream.id);
  await service.setMember(actor, source, owner.user.login, 'read'); await service.setMember(actor, source, middleOwner.user.login, 'read'); await add(source, 'leaf.txt', 'PRIVATE-LEAF\n', actor);
  await withBareGit({ origin: adapter.config.giteaUrl, token: owner.accessToken! }, async git => {
    const run = async (args: string[], bytes?: Buffer) => { const r = await git.run(args, bytes); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); };
    const previous = await head(upstream); await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', remote(upstream), 'refs/heads/main']); assert.equal(await run(['rev-parse', 'FETCH_HEAD']), previous);
    const chunks: string[] = [];
    for (let i = 1; i <= 1000; i++) { const message = `Synthetic history ${i}\n`, body = `history ${i}\n`; chunks.push(`commit refs/heads/fixture-history\ncommitter fixture <fixture@example.invalid> ${1700000000 + i} +0000\ndata ${Buffer.byteLength(message)}\n${message}${i === 1 ? `from ${previous}\n` : ''}M 100644 inline history.txt\ndata ${Buffer.byteLength(body)}\n${body}\n`); }
    await run(['fast-import', '--quiet'], Buffer.from(chunks.join(''))); const next = await run(['rev-parse', 'refs/heads/fixture-history']);
    evidence.history = { previous, selected: next, completeCommits: Number(await run(['rev-list', '--count', next])) }; assert.ok(evidence.history.completeCommits > 1000);
    await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/main:${previous}`, remote(upstream), `${next}:refs/heads/main`]); assert.equal(await head(upstream), next);
  });
  const pull = await native(upstream, '/pulls', actor, { title: 'Indirect long history contribution', base: 'main', head: `${source.owner}:main` }); assert.equal(pull.head.repo.id, source.id);
  const security = path.join(work, 'fork-history-security.sqlite');
  const audits = (prefix = 'fork.sync.') => { const db = new DatabaseSync(security, { readOnly: true }); try { return db.prepare('SELECT event,actor,detail FROM security_audit WHERE repo=? AND event LIKE ? ORDER BY id').all(source.id, prefix + '%') as Array<{ event: string; actor: string; detail: string }>; } finally { db.close(); } };
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Fork complete history acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_FORK_SYNC_WRITE_ENABLED: 'true', WEB_FORK_CONFLICT_RESOLUTION_ENABLED: 'true', SECURITY_DB_PATH: security, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname; if (p.startsWith('/api/') || p.endsWith('/info/refs')) requests.push({ path: p, method: init?.method || 'GET' });
    const response = await fetch(url, init);
    if (revokeAfterPush && p.startsWith(root(source) + '/git/commits/') && response.status === 200) { revokeAfterPush = false; await service.setMember(middleOwner, middle, actor.user.login, null); assert.equal(await status(middle, ''), 404); evidence.ancestorActuallyRevokedAfterPush = true; }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS Fork history OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(25000); page.on('pageerror', error => pageErrors.push(error.message));
    const login = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(login.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); const headers = { Origin: origin, 'X-CSRF-Token': me.csrfToken };
    const select = async (r = upstream, branch = 'main') => ({ upstreamBranch: 'main', upstream: await head(r), forkBranch: branch, fork: await head(source, branch) });
    const read = async (r: Repository, input: Awaited<ReturnType<typeof select>>, expected = 200) => { const response = await page.request.get(api + `/repos/${r.id}/forks/${source.id}/sync-plan?` + new URLSearchParams(input), { headers }); assert.equal(response.status(), expected, (await response.text()).slice(0, 300)); assert.equal(response.headers()['cache-control'], 'no-store, private'); return response.json(); };
    const write = async (r: Repository, plan: any, expected = 200) => { const response = await page.request.post(api + `/repos/${r.id}/forks/${source.id}/sync`, { headers, data: { upstreamBranch: plan.upstreamBranch, upstream: plan.upstream, forkBranch: plan.forkBranch, fork: plan.fork, expectedRevision: plan.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true } }); assert.equal(response.status(), expected, (await response.text()).slice(0, 300)); return response.json(); };
    await step('complete long-history fast-forward advances only the explicitly selected indirect Fork branch', async () => {
      await native(source, '/branches', actor, { new_branch_name: 'ff-long', old_ref_name: evidence.history.previous }); const before = await head(source), refs = await primaryRefs(upstream), input = await select(upstream, 'ff-long'); assert.equal(input.fork, evidence.history.previous);
      const plan = await read(upstream, input); assert.equal(plan.state, 'fast-forward'); const result = await write(upstream, plan); assert.equal(result.commitSha, input.upstream); assert.equal(await head(source, 'ff-long'), input.upstream); assert.equal(await head(source), before); assert.deepEqual(await primaryRefs(upstream), refs); assert.equal((await native(upstream, '/pulls/' + pull.number)).head.sha, before); evidence.longFastForward = result;
    });
    await step('1000 new ancestors and an indirect personally owned Fork merge under actual four-scope OAuth', async () => {
      const input = await select(), refs = await primaryRefs(upstream), plan = await read(upstream, input); assert.equal(plan.state, 'merge'); const result = await write(upstream, plan); const commit = await native(source, '/git/commits/' + result.commitSha);
      assert.deepEqual(commit.parents.map((p: any) => p.sha), [input.fork, input.upstream]); assert.equal(await head(source), result.commitSha); assert.deepEqual(await primaryRefs(upstream), refs);
      for (const [file, text] of [['history.txt', 'history 1000\n'], ['middle.txt', 'PRIVATE-MIDDLE\n'], ['leaf.txt', 'PRIVATE-LEAF\n']]) assert.equal(Buffer.from((await native(source, '/contents/' + file + '?ref=' + result.commitSha)).content.replace(/\s/g, ''), 'base64').toString(), text);
      assert.equal((await native(upstream, '/pulls/' + pull.number)).head.sha, result.commitSha); evidence.indirectMerge = result;
    });
    await step('selected upstream may itself be a Fork, with native PR publication but unchanged base heads', async () => {
      await add(middle, 'middle-later.txt', 'MIDDLE-LATER\n', middleOwner); const middlePull = await native(middle, '/pulls', actor, { title: 'Selected intermediate target', base: 'main', head: `${source.owner}:main` });
      const input = await select(middle), rootRefs = await primaryRefs(upstream), middleRefs = await primaryRefs(middle), plan = await read(middle, input); assert.equal(plan.state, 'merge'); const result = await write(middle, plan);
      assert.deepEqual(await primaryRefs(upstream), rootRefs); assert.deepEqual(await primaryRefs(middle), middleRefs); assert.equal((await native(middle, '/pulls/' + middlePull.number)).head.sha, result.commitSha); assert.equal((await native(upstream, '/pulls/' + pull.number)).head.sha, result.commitSha); evidence.forkTargetMerge = result;
    });
    await step('explicit conflict choices publish a normal child through an indirect 1000-commit history', async () => {
      for (const [repo, who, text] of [[upstream, owner, 'PRIVATE-UPSTREAM-CONFLICT\n'], [source, actor, 'PRIVATE-SOURCE-CONFLICT\n']] as const) { const old = await native(repo, '/contents/a.txt?ref=main', who); await native(repo, '/contents/a.txt', who, { branch: 'main', sha: old.sha, message: 'Synthetic bounded history conflict', content: Buffer.from(text).toString('base64') }, 'PUT'); }
      const input = await select(), plan = await read(upstream, input); assert.equal(plan.state, 'conflict'); assert.equal((await write(upstream, plan, 409)).error.code, 'FORK_SYNC_CONFLICT');
      const endpoint = api + `/repos/${upstream.id}/forks/${source.id}`, response = await page.request.get(endpoint + '/conflicts?' + new URLSearchParams(input), { headers }); assert.equal(response.status(), 200, (await response.text()).slice(0, 300)); const conflict = await response.json(); assert.deepEqual(conflict.conflicts.map((c: any) => c.path), ['a.txt']);
      const resolutions = [{ path: 'a.txt', action: 'content', mode: '100644', contentBase64: Buffer.from('PRIVATE-RESOLVED-LONG-HISTORY\n').toString('base64') }], candidateResponse = await page.request.post(endpoint + '/conflict-plan', { headers, data: { ...input, resolutions } }); assert.equal(candidateResponse.status(), 200, (await candidateResponse.text()).slice(0, 300)); const candidate = await candidateResponse.json(), refs = await primaryRefs(upstream);
      const resultResponse = await page.request.post(endpoint + '/conflict-resolution', { headers, data: { ...input, resolutions, expectedRevision: candidate.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true } }); assert.equal(resultResponse.status(), 200, (await resultResponse.text()).slice(0, 300)); const result = await resultResponse.json();
      assert.deepEqual((await native(source, '/git/commits/' + result.commitSha)).parents.map((p: any) => p.sha), [input.fork, input.upstream]); assert.deepEqual(await primaryRefs(upstream), refs); assert.equal((await native(upstream, '/pulls/' + pull.number)).head.sha, result.commitSha);
      for (const [file, text] of [['a.txt', 'PRIVATE-RESOLVED-LONG-HISTORY\n'], ['history.txt', 'history 1000\n'], ['middle.txt', 'PRIVATE-MIDDLE\n'], ['leaf.txt', 'PRIVATE-LEAF\n'], ['middle-later.txt', 'MIDDLE-LATER\n']]) assert.equal(Buffer.from((await native(source, '/contents/' + file + '?ref=' + result.commitSha)).content.replace(/\s/g, ''), 'base64').toString(), text);
      evidence.longConflictResolution = result;
    });
    await add(upstream, 'root-later.txt', 'ROOT-LATER\n', owner);
    await step('actual intermediate revocation refuses a saved plan without changing the source branch', async () => {
      const plan = await read(upstream, await select()), before = await head(source), count = audits().length; await service.setMember(middleOwner, middle, actor.user.login, null); assert.equal(await status(middle, ''), 404);
      await write(upstream, plan, 404); assert.equal(await head(source), before); assert.equal(audits().length, count); await service.setMember(middleOwner, middle, actor.user.login, 'read');
    });
    await step('a deleted source branch cannot be recovered from the cached native PR head or recreated by sync', async () => {
      await native(source, '/branches', actor, { new_branch_name: 'deletable', old_branch_name: 'main' }); const deletedPull = await native(upstream, '/pulls', actor, { title: 'Deleted source fixture', base: 'main', head: `${source.owner}:deletable` });
      const plan = await read(upstream, await select(upstream, 'deletable')), before = await head(source), count = audits().length; await native(source, '/branches/deletable', actor, undefined, 'DELETE'); assert.equal(await status(source, '/branches/deletable'), 404);
      assert.equal((await native(upstream, '/pulls/' + deletedPull.number)).head.sha, plan.fork); await write(upstream, plan, 404); assert.equal(await head(source), before); assert.equal(await status(source, '/branches/deletable'), 404); assert.equal(audits().length, count);
    });
    await step('an actual exact-lease source rewrite invalidates its saved full-history plan without replay', async () => {
      await native(source, '/branches', actor, { new_branch_name: 'rewritten', old_branch_name: 'main' }); const plan = await read(upstream, await select(upstream, 'rewritten')), count = audits().length;
      await withBareGit({ origin: adapter.config.giteaUrl, token: actor.accessToken! }, async git => { const run = async (args: string[]) => { const r = await git.run(args); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); }; await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', remote(source), 'refs/heads/rewritten']); assert.equal(await run(['rev-parse', 'FETCH_HEAD']), plan.fork); const next = await run(['rev-parse', 'FETCH_HEAD~1']); await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/rewritten:${plan.fork}`, remote(source), `${next}:refs/heads/rewritten`]); evidence.actualRewriteHead = next; });
      await write(upstream, plan, 409); assert.equal(await head(source, 'rewritten'), evidence.actualRewriteHead); assert.equal(audits().length, count);
    });
    await step('actual ancestor revocation after the applied push stays503 unknown and retains one child', async () => {
      const input = await select(), plan = await read(upstream, input), started = audits().filter(r => r.event === 'fork.sync.started').length; revokeAfterPush = true; assert.equal((await write(upstream, plan, 503)).error.code, 'FORK_SYNC_UNCERTAIN'); assert.equal(revokeAfterPush, false); assert.equal(evidence.ancestorActuallyRevokedAfterPush, true);
      const current = await head(source); assert.notEqual(current, input.fork); assert.deepEqual((await native(source, '/git/commits/' + current)).parents.map((p: any) => p.sha), [input.fork, input.upstream]); assert.equal(audits().filter(r => r.event === 'fork.sync.started').length, started + 1); assert.equal(audits().at(-1)?.event, 'fork.sync.uncertain'); evidence.unknownRetainedHead = current; await service.setMember(middleOwner, middle, actor.user.login, 'read');
    });
    await step('session, CSRF and content-free original-actor audit remain intact without product native REST writes', async () => {
      const rows = audits(), conflictRows = audits('fork.conflict.'); assert.ok([...rows, ...conflictRows].every(r => r.actor === String(actor.user.id))); assert.doesNotMatch(JSON.stringify([...rows, ...conflictRows]), /PRIVATE|http:|main|history\.txt|middle\.txt/); assert.deepEqual(conflictRows.map(r => r.event), ['fork.conflict.started', 'fork.conflict.completed']); assert.ok(requests.every(r => r.method === 'GET')); assert.deepEqual(pageErrors, []);
      const endpoint = api + `/repos/${upstream.id}/forks/${source.id}/sync`; assert.equal((await page.request.post(endpoint, { data: {} })).status(), 403); assert.equal((await page.request.post(origin + '/auth/logout', { headers })).status(), 200); await read(upstream, await select(), 401); evidence.auditCounts = Object.fromEntries(['started', 'completed', 'uncertain'].map(suffix => [suffix, rows.filter(r => r.event === 'fork.sync.' + suffix).length])); assert.deepEqual(evidence.auditCounts, { started: 4, completed: 3, uncertain: 1 }); evidence.conflictAuditCount = conflictRows.length;
    });
    completed = true; return `Fork complete bounded history and indirect sync: ${checks.length} real four-scope OAuth groups; NOT full R01.6`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'fork-history-portal.json'), JSON.stringify({ completed, phase, checks, evidence, requests, pageErrors, realOAuth: true, originalScopes: OAUTH_SCOPES, sourceCodeExecuted: false, modelOrRunnerUsed: false, fullR01_6: false }, null, 2)); }
}
