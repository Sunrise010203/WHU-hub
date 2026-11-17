// Real four-scope OAuth product routes; fixture mutations never replace responses.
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
import type { ForkSyncSelection } from '../shared/fork-sync-write';

export async function verifyForkSyncWritePortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, actor: Identity, recipient: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], requests: Array<{ path: string; method: string }> = [], evidence: Record<string, any> = {};
  let completed = false, phase = 'setup', inject: '' | 'stale-lease' | 'after-push-revoke' | 'after-push-target-downgrade' = '', startedBefore = 0;
  let injectionFailure: unknown;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const native = async (r: Repository, suffix = '', identity = actor, method = 'GET', data?: unknown) => (await adapter.request<any>(root(r) + suffix, identity, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
  const add = async (r: Repository, filename: string, body: string, identity = actor) => native(r, '/contents/' + filename, identity, 'POST', { branch: 'main', message: 'Synthetic sync fixture', content: Buffer.from(body).toString('base64') });
  const head = async (r: Repository) => (await native(r, '/branches/main')).commit.id as string;
  const upstream = await service.create(owner, { name: 'sync-write-oauth-upstream', description: 'Disposable controlled transfer', visibility: 'private' });
  await service.setMember(owner, upstream, actor.user.login, 'read');
  await service.setMember(owner, upstream, recipient.user.login, 'read');
  const accepted = await native(upstream, '/forks', actor, 'POST', { name: 'sync-write-oauth-owned' }); let fork = await adapter.repo(actor, accepted.id);
  for (let n = 0; n < 40 && fork.empty; n++) { await new Promise(r => setTimeout(r, 250)); fork = await adapter.repo(actor, accepted.id); }
  assert.equal(fork.ownerId, actor.user.id); assert.equal(fork.parentId, upstream.id); assert.equal((await adapter.repo(actor, upstream.id)).permissions.write, false);
  await service.setMember(actor, fork, owner.user.login, 'read');
  const endpoint = `/repos/${upstream.id}/forks/${fork.id}`, dbPath = path.join(work, 'fork-sync-write-security.sqlite');
  const audits = () => { const db = new DatabaseSync(dbPath, { readOnly: true }); try { return db.prepare("SELECT event,actor,detail FROM security_audit WHERE repo=? AND event LIKE 'fork.sync.%' ORDER BY id").all(fork.id) as Array<{ event: string; actor: string; detail: string }>; } finally { db.close(); } };
  const started = () => audits().filter(r => r.event === 'fork.sync.started').length;
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Fork sync write acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_FORK_SYNC_WRITE_ENABLED: 'true', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; if (p.startsWith('/api/') || p.endsWith('/info/refs')) requests.push({ path: p, method });
    const response = await fetch(url, init);
    if (inject === 'stale-lease' && p === root(fork) + '/branches/main' && response.status === 200 && started() > startedBefore) {
      inject = ''; await add(fork, 'NATIVE-RACE.txt', 'PRIVATE-CONCURRENT-FORK'); evidence.realLeaseRaceHead = await head(fork);
    }
    if (inject === 'after-push-revoke' && p.startsWith(root(fork) + '/git/commits/') && response.status === 200) {
      inject = ''; await service.setMember(owner, upstream, actor.user.login, null); evidence.revokedAfterPush = true;
    }
    if (inject === 'after-push-target-downgrade' && p.startsWith(root(fork) + '/git/commits/') && response.status === 200) {
      inject = ''; try {
      // Finish the real native response before asking Windows to rename its Git
      // directory; otherwise this fixture can race the handler's repository close.
      await response.clone().arrayBuffer(); await new Promise(r => setTimeout(r, 1000));
      await native(fork, '/transfer', actor, 'POST', { new_owner: recipient.user.login }); await native(fork, '/transfer/accept', recipient, 'POST');
      const transferred = await adapter.repo(recipient, fork.id); assert.equal(transferred.ownerId, recipient.user.id); await service.setMember(recipient, transferred, actor.user.login, 'read');
      const current = await adapter.repo(actor, fork.id); assert.equal(current.permissions.read, true); assert.equal(current.permissions.write, false); evidence.actualTargetDowngrade = { repoId: fork.id, newOwnerId: recipient.user.id, actorRead: true, actorWrite: false };
      } catch (error) { injectionFailure = error; const e = error as { name?: string; code?: string; status?: number; upstreamStatus?: number }; evidence.targetFixtureFailure = { name: e.name, code: e.code, status: e.status, upstreamStatus: e.upstreamStatus }; throw error; }
    }
    return response;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (identity: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(25000); page.on('pageerror', e => errors.push(e.message));
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(identity.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(identity.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, identity.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const select = async (): Promise<ForkSyncSelection> => ({ upstreamBranch: 'main', upstream: await head(upstream), forkBranch: 'main', fork: await head(fork) });
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); console.log('PASS Fork sync write OAuth: ' + label); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const s = await login(actor), other = await login(owner);
    const read = async (input: ForkSyncSelection, status = 200, session = s) => { const r = await session.page.request.get(api + endpoint + '/sync-plan?' + new URLSearchParams({ upstreamBranch: input.upstreamBranch, upstream: input.upstream, forkBranch: input.forkBranch, fork: input.fork }), { headers: session.headers }); assert.equal(r.status(), status, (await r.text()).slice(0, 300)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
    const write = async (plan: any, status = 200) => { const r = await s.page.request.post(api + endpoint + '/sync', { headers: s.headers, data: { upstreamBranch: plan.upstreamBranch, upstream: plan.upstream, forkBranch: plan.forkBranch, fork: plan.fork, expectedRevision: plan.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true } }); assert.equal(r.status(), status, (await r.text()).slice(0, 300)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
    await step('ordinary upstream reader uses real original-four-scope OAuth to fast-forward only own Fork and retains explicitly transferred private bytes', async () => {
      await add(upstream, 'UPSTREAM-FIRST.txt', 'PRIVATE-TRANSFER\r\n中文\r\n', owner);
      const input = await select(), plan = await read(input); assert.equal(plan.state, 'fast-forward'); const result = await write(plan); assert.equal(result.commitSha, input.upstream); assert.equal(result.method, 'fast-forward'); assert.equal(await head(fork), input.upstream); assert.equal(await head(upstream), input.upstream);
      assert.equal((await native(fork, '/contents/UPSTREAM-FIRST.txt?ref=' + result.commitSha)).content, Buffer.from('PRIVATE-TRANSFER\r\n中文\r\n').toString('base64')); evidence.fastForward = result;
      assert.equal((await write(await read(await select()), 422)).error.code, 'FORK_SYNC_NO_CHANGE');
    });
    await step('real divergent sync produces a normal two-parent Fork child with both private changes, without upstream object import or PR creation', async () => {
      await add(upstream, 'UPSTREAM-SECOND.txt', 'PRIVATE-UPSTREAM-SECOND', owner); await add(fork, 'FORK-ONLY.txt', 'PRIVATE-FORK-ONLY');
      const input = await select(), refs = await native(upstream, '/git/refs', owner), plan = await read(input); assert.equal(plan.state, 'merge'); const result = await write(plan), commit = await native(fork, '/git/commits/' + result.commitSha + '?stat=false&verification=false&files=false');
      assert.equal(result.method, 'merge'); assert.deepEqual(commit.parents.map((p: any) => p.sha), [input.fork, input.upstream]); assert.equal(commit.commit.tree.sha, result.treeSha);
      for (const [name, body] of [['UPSTREAM-SECOND.txt', 'PRIVATE-UPSTREAM-SECOND'], ['FORK-ONLY.txt', 'PRIVATE-FORK-ONLY']]) assert.equal((await native(fork, '/contents/' + name + '?ref=' + result.commitSha)).content, Buffer.from(body).toString('base64'));
      const hidden = await fetch(adapter.config.giteaUrl + root(upstream) + '/git/commits/' + result.commitSha, { headers: { Authorization: 'Bearer ' + owner.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); assert.equal(hidden.status, 404); await hidden.body?.cancel();
      assert.deepEqual(await native(upstream, '/git/refs', owner), refs); assert.deepEqual(await native(upstream, '/pulls?state=all', owner), []); evidence.merge = result;
    });
    await step('current nonowner, actual source revocation and native target archive prevent sync dispatch', async () => {
      await read(await select(), 422, other); const plan = await read(await select()), n = started();
      await service.setMember(owner, upstream, actor.user.login, null); await read(plan, 404); assert.equal((await write(plan, 404)).error.code, 'NOT_FOUND'); await service.setMember(owner, upstream, actor.user.login, 'read');
      await native(fork, '', actor, 'PATCH', { archived: true }); await read(await select(), 422); await native(fork, '', actor, 'PATCH', { archived: false }); assert.equal(started(), n);
    });
    await step('native protected Fork branch refuses product Git push without moving either head', async () => {
      await add(upstream, 'PROTECTED-SOURCE.txt', 'PROTECTED-SOURCE', owner); const input = await select();
      await native(fork, '/branch_protections', actor, 'POST', { rule_name: 'main', enable_push: false, enable_force_push: false, block_admin_merge_override: true });
      assert.equal((await write(await read(input), 409)).error.code, 'FORK_SYNC_REJECTED'); assert.equal(await head(fork), input.fork); assert.equal(await head(upstream), input.upstream);
      await native(fork, '/branch_protections/main', actor, 'DELETE');
    });
    await step('real native concurrent Fork update after final head observation makes exact old-head lease fail, preserving the winning commit', async () => {
      const plan = await read(await select()); startedBefore = started(); inject = 'stale-lease';
      assert.equal((await write(plan, 409)).error.code, 'FORK_SYNC_CHANGED'); assert.equal(inject, ''); assert.equal(await head(fork), evidence.realLeaseRaceHead); assert.notEqual(await head(fork), plan.upstream); assert.equal(started(), startedBefore + 1);
    });
    await step('real applied merge followed by source revocation returns503 unknown once, retains Fork history and never retries or rolls back', async () => {
      const plan = await read(await select()); assert.equal(plan.state, 'merge'); startedBefore = started(); inject = 'after-push-revoke';
      assert.equal((await write(plan, 503)).error.code, 'FORK_SYNC_UNCERTAIN'); assert.equal(inject, ''); assert.equal(evidence.revokedAfterPush, true); assert.equal(started(), startedBefore + 1);
      const retained = await head(fork); assert.notEqual(retained, plan.fork); const commit = await native(fork, '/git/commits/' + retained + '?stat=false&verification=false&files=false'); assert.deepEqual(commit.parents.map((p: any) => p.sha), [plan.fork, plan.upstream]); assert.equal((await native(fork, '/contents/UPSTREAM-FIRST.txt?ref=' + retained)).encoding, 'base64');
      assert.equal(audits().at(-1)?.event, 'fork.sync.uncertain'); await service.setMember(owner, upstream, actor.user.login, 'read'); evidence.unknownApplied = { previousFork: plan.fork, retained, parents: [plan.fork, plan.upstream], noReplay: true };
    });
    await step('actual conflicting add/add branches ignore union attribute, expose no candidate marker tree and leave both refs unchanged', async () => {
      for (const [repo, identity] of [[upstream, owner], [fork, actor]] as const) { await add(repo, '.gitattributes', '*.txt merge=union\n', identity); await add(repo, 'CONFLICT.txt', repo === upstream ? 'UPSTREAM\n' : 'FORK\n', identity); }
      const input = await select(), plan = await read(input), n = started(); assert.equal(plan.state, 'conflict'); assert.equal(plan.treeSha, undefined); assert.equal((await write(plan, 409)).error.code, 'FORK_SYNC_CONFLICT'); assert.equal(started(), n); assert.deepEqual(await select(), input);
      evidence.conflictDetectedNotResolved = true;
    });
    await step('explicit distinct Unicode slash branches use fixed refs and exact lease without changing either main branch', async () => {
      const before = await select(), upstreamBranch = '上游/同步', forkBranch = 'feature/同步';
      await native(upstream, '/branches', owner, 'POST', { new_branch_name: upstreamBranch, old_ref_name: before.upstream });
      await native(fork, '/branches', actor, 'POST', { new_branch_name: forkBranch, old_ref_name: evidence.fastForward.commitSha });
      const plan = await read({ upstreamBranch, upstream: before.upstream, forkBranch, fork: evidence.fastForward.commitSha }); assert.equal(plan.state, 'fast-forward');
      const result = await write(plan); assert.equal(result.commitSha, before.upstream); assert.deepEqual(await select(), before);
      assert.equal((await native(fork, '/branches/' + encodeURIComponent(forkBranch))).commit.id, before.upstream); evidence.unicodeBranchesVerified = true;
    });
    await step('strict CSRF denies writes; native product fetches are read-only and audits contain only IDs/hashes', async () => {
      const plan = await read(await select()); assert.equal((await s.page.request.post(api + endpoint + '/sync', { data: plan })).status(), 403);
      assert.equal((await s.page.request.get(api + endpoint + '/sync-plan?' + new URLSearchParams({ ...await select() }) + '&force=true', { headers: s.headers })).status(), 400);
      const rows = audits(); assert.ok(rows.length >= 8); assert.ok(rows.every(r => r.actor === String(actor.user.id))); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|http:|main|synthetic-oauth|CONFLICT/); assert.ok(requests.every(r => r.method === 'GET')); assert.ok(requests.every(r => !/compare|mirror/.test(r.path))); evidence.auditCounts = Object.fromEntries(['started', 'completed', 'uncertain'].map(suffix => [suffix, rows.filter(r => r.event === 'fork.sync.' + suffix).length]));
      assert.deepEqual(errors, []);
    });
    await step('real applied Unicode-branch push followed by target transfer and actual read-only downgrade stays503 unknown with retained commit and no replay', async () => {
      await add(upstream, 'TARGET-DOWNGRADE.txt', 'PRIVATE-TARGET-DOWNGRADE', owner);
      const upstreamSha = await head(upstream), oldForkSha = (await native(fork, '/branches/' + encodeURIComponent('feature/同步'))).commit.id;
      const plan = await read({ upstreamBranch: 'main', upstream: upstreamSha, forkBranch: 'feature/同步', fork: oldForkSha }); assert.equal(plan.state, 'fast-forward');
      startedBefore = started(); inject = 'after-push-target-downgrade'; assert.equal((await write(plan, 503)).error.code, 'FORK_SYNC_UNCERTAIN'); assert.equal(injectionFailure, undefined, 'target fixture injection must actually complete, not merely fail a fetch'); assert.equal(inject, ''); assert.equal(started(), startedBefore + 1); assert.equal(audits().at(-1)?.event, 'fork.sync.uncertain');
      const transferred = await adapter.repo(actor, fork.id); assert.equal((await native(transferred, '/branches/' + encodeURIComponent('feature/同步'))).commit.id, upstreamSha);
      const n = started(); await read(plan, 422); await write(plan, 422); assert.equal(started(), n); evidence.targetDowngradeRetainedSha = upstreamSha;
      assert.equal((await s.page.request.post(origin + '/auth/logout', { headers: s.headers })).status(), 200); await read(plan, 401); await read(plan, 422, other); assert.deepEqual(errors, []);
    });
    const rows = audits(); evidence.auditCounts = Object.fromEntries(['started', 'completed', 'uncertain'].map(suffix => [suffix, rows.filter(r => r.event === 'fork.sync.' + suffix).length])); assert.deepEqual(evidence.auditCounts, { started: 7, completed: 3, uncertain: 2 });
    completed = true; return `Fork sync write real OAuth: ${checks.length} groups; bounded direct-personal-Fork sync, not complete R01`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'fork-sync-write-portal.json'), JSON.stringify({ completed, phase, checks, evidence, requests, errors, realOAuth: true, exactScopes: OAUTH_SCOPES, fixtureMutationsAfterRealResponse: true, mockedResponses: false, seededBusinessRows: false, newUi: false, completeR01: false }, null, 2)); }
}
