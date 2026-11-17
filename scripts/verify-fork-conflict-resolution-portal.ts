// Real original-four-scope OAuth product calls. Fixture writes use separate PATs.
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
import type { ForkConflictChoice, ForkConflictRead } from '../shared/fork-conflict-resolution';

export async function verifyForkConflictResolutionPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, actor: Identity, recipient: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], requests: Array<{ path: string; method: string }> = [], evidence: Record<string, any> = {};
  let completed = false, phase = 'setup', inject: '' | 'lease' | 'source-revoke' | 'target-downgrade' = '', startedBefore = 0, injectionFailure: unknown;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const native = async (r: Repository, suffix: string, identity: Identity, method = 'GET', body?: unknown) => (await adapter.request<any>(root(r) + suffix, identity, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const head = async (r: Repository, identity = actor) => (await native(r, '/branches/main', identity)).commit.id as string;
  const file = (name: string) => '/contents/' + name.split('/').map(encodeURIComponent).join('/');
  const put = async (r: Repository, name: string, bytes: string | Buffer, identity: Identity, existing = false) => {
    const sha = existing ? (await native(r, file(name) + '?ref=main', identity)).sha : undefined;
    return native(r, file(name), identity, existing ? 'PUT' : 'POST', { branch: 'main', message: 'Synthetic conflict fixture', ...(sha ? { sha } : {}), content: Buffer.from(bytes).toString('base64') });
  };
  const upstream = await service.create(owner, { name: 'conflict-oauth-upstream', description: 'Disposable explicit conflict resolution', visibility: 'private' });
  await service.setMember(owner, upstream, actor.user.login, 'read'); await service.setMember(owner, upstream, recipient.user.login, 'read');
  const textPath = '目录/设计.txt';
  for (const [name, text] of [[textPath, 'BASE\r\n'], ['delete-modify.txt', 'BASE-DELETE\r\n'], ['keep.txt', 'KEEP-UNCHANGED\r\n'], ['.gitattributes', '*.txt merge=union\n']]) await put(upstream, name, text, owner);
  const accepted = await native(upstream, '/forks', actor, 'POST', { name: 'conflict-oauth-source' }); let fork = await adapter.repo(actor, accepted.id);
  for (let n = 0; n < 40 && fork.empty; n++) { await new Promise(r => setTimeout(r, 250)); fork = await adapter.repo(actor, accepted.id); }
  assert.equal(fork.ownerId, actor.user.id); assert.equal(fork.parentId, upstream.id); assert.equal((await adapter.repo(actor, upstream.id)).permissions.write, false); await service.setMember(actor, fork, owner.user.login, 'read');
  await put(upstream, textPath, 'UPSTREAM-PRIVATE\r\n', owner, true); await put(fork, textPath, 'FORK-PRIVATE\r\n', actor, true);
  await put(upstream, 'binary.bin', Buffer.from([0, 2]), owner); await put(fork, 'binary.bin', Buffer.from([0, 3]), actor);
  const deleted = await native(upstream, file('delete-modify.txt'), owner); await native(upstream, file('delete-modify.txt'), owner, 'DELETE', { branch: 'main', message: 'Synthetic deletion', sha: deleted.sha }); await put(fork, 'delete-modify.txt', 'FORK-MODIFIED\r\n', actor, true);
  await put(upstream, 'upstream-only.txt', 'UPSTREAM-ONLY', owner); await put(fork, 'fork-only.txt', 'FORK-ONLY', actor);
  const pull = await native(upstream, '/pulls', actor, 'POST', { title: 'Synthetic source conflict PR', base: 'main', head: `${fork.owner}:main`, allow_maintainer_edit: false });
  const endpoint = `/repos/${upstream.id}/forks/${fork.id}`, dbPath = path.join(work, 'fork-conflict-security.sqlite');
  const audits = (repoId = fork.id) => { const db = new DatabaseSync(dbPath, { readOnly: true }); try { return db.prepare("SELECT event,actor,detail FROM security_audit WHERE repo=? AND event LIKE 'fork.conflict.%' ORDER BY id").all(repoId) as Array<{ event: string; actor: string; detail: string }>; } finally { db.close(); } };
  const started = () => audits().filter(r => r.event === 'fork.conflict.started').length;
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Conflict resolution acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_FORK_CONFLICT_RESOLUTION_ENABLED: 'true', WEB_FORK_SYNC_WRITE_ENABLED: 'true', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; if (p.startsWith('/api/') || p.endsWith('/info/refs')) requests.push({ path: p, method });
    const response = await fetch(url, init);
    if (inject === 'lease' && p === root(fork) + '/branches/main' && response.status === 200 && started() > startedBefore) { inject = ''; await put(fork, 'race.txt', 'PRIVATE-CONCURRENT-WINNER', actor); evidence.concurrentHead = await head(fork); }
    if (inject === 'source-revoke' && p.startsWith(root(fork) + '/git/commits/') && response.status === 200) { inject = ''; await service.setMember(owner, upstream, actor.user.login, null); evidence.sourceActuallyRevoked = true; }
    if (inject === 'target-downgrade' && p.startsWith(root(fork) + '/git/commits/') && response.status === 200) {
      inject = ''; try {
        await response.clone().arrayBuffer(); await new Promise(r => setTimeout(r, 1000));
        await native(fork, '/transfer', actor, 'POST', { new_owner: recipient.user.login }); await native(fork, '/transfer/accept', recipient, 'POST');
        const transferred = await adapter.repo(recipient, fork.id); assert.equal(transferred.ownerId, recipient.user.id); await service.setMember(recipient, transferred, actor.user.login, 'read');
        const current = await adapter.repo(actor, fork.id); assert.equal(current.permissions.read, true); assert.equal(current.permissions.write, false); evidence.actualTargetDowngrade = { repoId: fork.id, newOwnerId: recipient.user.id, actorRead: true, actorWrite: false };
      } catch (e) { injectionFailure = e; const error = e as { name?: string; code?: string; status?: number }; evidence.targetFixtureFailure = { name: error.name, code: error.code, status: error.status }; throw e; }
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
  const selection = async (): Promise<ForkSyncSelection> => ({ upstreamBranch: 'main', upstream: await head(upstream), forkBranch: 'main', fork: await head(fork) });
  const selected = (v: ForkSyncSelection): ForkSyncSelection => ({ upstreamBranch: v.upstreamBranch, upstream: v.upstream, forkBranch: v.forkBranch, fork: v.fork });
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS conflict resolution OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const session = await login(actor), other = await login(owner);
    const read = async (input: ForkSyncSelection, status = 200, s = session) => { const r = await s.page.request.get(api + endpoint + '/conflicts?' + new URLSearchParams({ ...selected(input) }), { headers: s.headers }); assert.equal(r.status(), status, (await r.text()).slice(0, 300)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
    const plan = async (input: ForkSyncSelection, resolutions: ForkConflictChoice[], status = 200) => { const r = await session.page.request.post(api + endpoint + '/conflict-plan', { headers: session.headers, data: { ...selected(input), resolutions } }); assert.equal(r.status(), status, (await r.text()).slice(0, 300)); return r.json(); };
    const write = async (candidate: any, resolutions: ForkConflictChoice[], status = 200) => { const r = await session.page.request.post(api + endpoint + '/conflict-resolution', { headers: session.headers, data: { ...selected(candidate), resolutions, expectedRevision: candidate.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true } }); assert.equal(r.status(), status, (await r.text()).slice(0, 300)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
    const decisions = (r: ForkConflictRead): ForkConflictChoice[] => r.conflicts.map(c => c.path === textPath ? { path: c.path, action: 'content', mode: '100644', contentBase64: Buffer.from('EXPLICIT-RESOLVED-中文\r\n').toString('base64') } : c.path === 'binary.bin' ? { path: c.path, action: 'upstream' } : { path: c.path, action: 'delete' });
    await step('actual original-four-scope upstream reader sees exact private Unicode/text/binary/delete stages; old previews cannot authorize explicit resolution', async () => {
      const input = await selection(), readOnly = await read(input) as ForkConflictRead; assert.equal(readOnly.state, 'conflict'); assert.equal(readOnly.treeSha, undefined); assert.equal(readOnly.conflicts.length, 3);
      const text = readOnly.conflicts.find(c => c.path === textPath)!; assert.equal(Buffer.from(text.fork!.contentBase64!, 'base64').toString(), 'FORK-PRIVATE\r\n'); assert.equal(Buffer.from(text.upstream!.contentBase64!, 'base64').toString(), 'UPSTREAM-PRIVATE\r\n');
      assert.equal((await write(readOnly, decisions(readOnly), 409)).error.code, 'FORK_CONFLICT_CHANGED');
      const candidate = await plan(input, decisions(readOnly)); const legacy = await session.page.request.post(api + endpoint + '/sync', { headers: session.headers, data: { ...selected(input), expectedRevision: candidate.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true } }); assert.equal(legacy.status(), 409); assert.equal(started(), 0);
      assert.equal((await plan(input, [], 400)).error.code, 'INVALID_FORK_CONFLICT_CHOICE'); await read(input, 422, other); evidence.initial = { ...input, conflictPaths: readOnly.conflicts.map(c => c.path) };
    });
    await step('actual source revocation and native archive refuse candidate or publish before dispatch', async () => {
      const input = await selection(), r = await read(input), choices = decisions(r), candidate = await plan(input, choices);
      await service.setMember(owner, upstream, actor.user.login, null); await read(input, 404); await write(candidate, choices, 404); await service.setMember(owner, upstream, actor.user.login, 'read');
      await native(fork, '', actor, 'PATCH', { archived: true }); await read(input, 422); await native(fork, '', actor, 'PATCH', { archived: false }); assert.equal(started(), 0);
    });
    await step('explicit choices create a normal two-parent source child, retain all clean files and update only the native PR ref, not upstream heads/tags', async () => {
      const input = await selection(), r = await read(input), choices = decisions(r), candidate = await plan(input, choices), refs = await native(upstream, '/git/refs', owner), result = await write(candidate, choices);
      assert.equal(candidate.pullPublicationPossible, true); assert.equal(result.pullPublicationPossible, true); assert.equal(result.method, 'conflict-resolution'); assert.equal(result.treeSha, candidate.treeSha); assert.equal(await head(fork), result.commitSha);
      const primaryRefs = (list: any[]) => list.filter(r => !r.ref.startsWith('refs/pull/')); assert.deepEqual(primaryRefs(await native(upstream, '/git/refs', owner)), primaryRefs(refs));
      const actual = await native(fork, '/git/commits/' + result.commitSha + '?stat=false&verification=false&files=false', actor); assert.deepEqual(actual.parents.map((p: any) => p.sha), [input.fork, input.upstream]); assert.equal(actual.commit.tree.sha, result.treeSha);
      for (const [name, bytes] of [[textPath, Buffer.from('EXPLICIT-RESOLVED-中文\r\n')], ['binary.bin', Buffer.from([0, 2])], ['keep.txt', Buffer.from('KEEP-UNCHANGED\r\n')], ['upstream-only.txt', Buffer.from('UPSTREAM-ONLY')], ['fork-only.txt', Buffer.from('FORK-ONLY')]] as const) assert.equal((await native(fork, file(name) + '?ref=' + result.commitSha, actor)).content, bytes.toString('base64'));
      const absent = await fetch(adapter.config.giteaUrl + root(fork) + file('delete-modify.txt') + '?ref=' + result.commitSha, { headers: { Authorization: 'Bearer ' + actor.accessToken }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); assert.equal(absent.status, 404); await absent.body?.cancel();
      let pullHead = ''; for (let n = 0; n < 40 && pullHead !== result.commitSha; n++) { pullHead = (await native(upstream, '/pulls/' + pull.number, owner)).head.sha; if (pullHead !== result.commitSha) await new Promise(r => setTimeout(r, 100)); } assert.equal(pullHead, result.commitSha);
      const pullRef = (await native(upstream, '/git/refs', owner)).find((r: any) => r.ref === `refs/pull/${pull.number}/head`); assert.equal(pullRef?.object?.sha, result.commitSha);
      // Existing native PRs legitimately import source objects. This is a publication
      // side effect requiring explicit confirmation, not a promise of object isolation.
      const published = await native(upstream, '/git/commits/' + result.commitSha + '?stat=false&verification=false&files=false', owner); assert.equal(published.sha, result.commitSha); evidence.nativePullPublication = { pullNumber: pull.number, head: pullHead, upstreamCommitReadable: true, upstreamPrimaryRefsUnchanged: true };
      assert.equal((await read(await selection(), 422)).error.code, 'FORK_CONFLICT_NOT_PRESENT'); evidence.applied = result;
    });
    await step('ordinary sync also requires explicit existing-PR publication consent and preserves upstream heads/tags while updating that PR', async () => {
      await put(upstream, 'sync-after-resolution.txt', 'SYNTHETIC-SYNC-AFTER-RESOLUTION', owner);
      const input = await selection(), response = await session.page.request.get(api + endpoint + '/sync-plan?' + new URLSearchParams({ ...input }), { headers: session.headers }); assert.equal(response.status(), 200);
      const plan = await response.json(); assert.equal(plan.pullPublicationPossible, true);
      const data = { ...input, expectedRevision: plan.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true };
      assert.equal((await session.page.request.post(api + endpoint + '/sync', { headers: session.headers, data })).status(), 400);
      const primaryRefs = (list: any[]) => list.filter(r => !r.ref.startsWith('refs/pull/')), before = primaryRefs(await native(upstream, '/git/refs', owner));
      const applied = await session.page.request.post(api + endpoint + '/sync', { headers: session.headers, data: { ...data, confirmPullPublication: true } }); assert.equal(applied.status(), 200, (await applied.text()).slice(0, 300)); const result = await applied.json();
      assert.equal(result.pullPublicationPossible, true); assert.equal(await head(fork), result.commitSha); assert.deepEqual(primaryRefs(await native(upstream, '/git/refs', owner)), before);
      assert.equal((await native(upstream, '/pulls/' + pull.number, owner)).head.sha, result.commitSha); assert.equal((await native(upstream, '/git/commits/' + result.commitSha + '?stat=false&verification=false&files=false', owner)).sha, result.commitSha); evidence.ordinarySyncExistingPull = result;
    });
    await step('a current non-owner writer resolves a real same-repository PR source while its selected base branch stays fixed', async () => {
      await service.setMember(owner, upstream, actor.user.login, 'write'); assert.notEqual(actor.user.id, upstream.ownerId); assert.equal((await adapter.repo(actor, upstream.id)).permissions.write, true);
      const branch = 'same/协作'; await native(upstream, '/branches', actor, 'POST', { new_branch_name: branch, old_branch_name: 'main' });
      await put(upstream, textPath, 'SAME-BASE-ADVANCED\r\n', owner, true);
      const sourceFile = await native(upstream, file(textPath) + '?ref=' + encodeURIComponent(branch), actor);
      await native(upstream, file(textPath), actor, 'PUT', { branch, sha: sourceFile.sha, message: 'Synthetic same-repository conflict', content: Buffer.from('SAME-SOURCE-ADVANCED\r\n').toString('base64') });
      const samePull = await native(upstream, '/pulls', actor, 'POST', { title: 'Synthetic same repository source PR', base: 'main', head: branch });
      const input = { upstreamBranch: 'main', upstream: await head(upstream), forkBranch: branch, fork: (await native(upstream, '/branches/' + encodeURIComponent(branch), actor)).commit.id as string }, sameEndpoint = `/repos/${upstream.id}/forks/${upstream.id}`;
      const r = await session.page.request.get(api + sameEndpoint + '/conflicts?' + new URLSearchParams(input), { headers: session.headers }); assert.equal(r.status(), 200, (await r.text()).slice(0, 300)); const readOnly = await r.json(); assert.equal(readOnly.conflicts.length, 1);
      const resolutions = [{ path: textPath, action: 'content', mode: '100644', contentBase64: Buffer.from('SAME-EXPLICIT-RESOLUTION\r\n').toString('base64') }];
      const planned = await session.page.request.post(api + sameEndpoint + '/conflict-plan', { headers: session.headers, data: { ...input, resolutions } }); assert.equal(planned.status(), 200, (await planned.text()).slice(0, 300)); const candidate = await planned.json();
      const published = await session.page.request.post(api + sameEndpoint + '/conflict-resolution', { headers: session.headers, data: { ...input, resolutions, expectedRevision: candidate.revision, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true } }); assert.equal(published.status(), 200, (await published.text()).slice(0, 300)); const result = await published.json();
      assert.equal(result.upstreamRepoId, upstream.id); assert.equal(result.forkRepoId, upstream.id); assert.equal(await head(upstream), input.upstream);
      assert.deepEqual((await native(upstream, '/git/commits/' + result.commitSha + '?stat=false&verification=false&files=false', actor)).parents.map((p: any) => p.sha), [input.fork, input.upstream]);
      assert.equal((await native(upstream, '/branches/' + encodeURIComponent(branch), actor)).commit.id, result.commitSha); assert.equal((await native(upstream, '/pulls/' + samePull.number, actor)).head.sha, result.commitSha); assert.equal((await native(upstream, file(textPath) + '?ref=' + result.commitSha, actor)).content, resolutions[0].contentBase64);
      const rows = audits(upstream.id); assert.deepEqual(rows.map(r => r.event), ['fork.conflict.started', 'fork.conflict.completed']); assert.ok(rows.every(r => r.actor === String(actor.user.id))); assert.ok(rows.every(r => !r.detail.includes(branch) && !r.detail.includes(textPath) && !r.detail.includes(resolutions[0].contentBase64)));
      const unchangedLegacy = await session.page.request.get(api + sameEndpoint + '/sync-plan?' + new URLSearchParams(input), { headers: session.headers }); assert.equal(unchangedLegacy.status(), 400);
      await service.setMember(owner, upstream, actor.user.login, 'read'); evidence.sameRepositorySource = { ...result, pullNumber: samePull.number, nonOwnerWriter: true, baseUnchanged: true };
    });
    await put(upstream, textPath, 'SECOND-UPSTREAM\r\n', owner, true); await put(fork, textPath, 'SECOND-FORK\r\n', actor, true);
    await step('native source protection rejects one exact-lease resolution push without bypass or head changes', async () => {
      const input = await selection(), choices = decisions(await read(input)), candidate = await plan(input, choices);
      await native(fork, '/branch_protections', actor, 'POST', { rule_name: 'main', enable_push: false, enable_force_push: false, block_admin_merge_override: true });
      assert.equal((await write(candidate, choices, 409)).error.code, 'FORK_CONFLICT_REJECTED'); assert.deepEqual(await selection(), input); await native(fork, '/branch_protections/main', actor, 'DELETE');
    });
    await step('actual source concurrency after final head observation rejects the stale lease and preserves the winning commit', async () => {
      const input = await selection(), choices = decisions(await read(input)), candidate = await plan(input, choices); startedBefore = started(); inject = 'lease';
      assert.equal((await write(candidate, choices, 409)).error.code, 'FORK_CONFLICT_CHANGED'); assert.equal(inject, ''); assert.equal(await head(fork), evidence.concurrentHead); assert.equal(started(), startedBefore + 1);
    });
    await step('actually applied resolution followed by upstream revocation is503 unknown and leaves the source child intact without replay or rollback', async () => {
      const input = await selection(), choices = decisions(await read(input)), candidate = await plan(input, choices); startedBefore = started(); inject = 'source-revoke';
      assert.equal((await write(candidate, choices, 503)).error.code, 'FORK_CONFLICT_UNCERTAIN'); assert.equal(inject, ''); assert.equal(evidence.sourceActuallyRevoked, true); assert.equal(started(), startedBefore + 1);
      const retained = await head(fork), actual = await native(fork, '/git/commits/' + retained + '?stat=false&verification=false&files=false', actor); assert.notEqual(retained, input.fork); assert.deepEqual(actual.parents.map((p: any) => p.sha), [input.fork, input.upstream]); assert.equal((await native(fork, file(textPath) + '?ref=' + retained, actor)).content, Buffer.from('EXPLICIT-RESOLVED-中文\r\n').toString('base64'));
      assert.equal(audits().at(-1)?.event, 'fork.conflict.uncertain'); await service.setMember(owner, upstream, actor.user.login, 'read'); evidence.sourceUnknown = { retained, previousFork: input.fork, parents: [input.fork, input.upstream] };
    });
    await put(upstream, textPath, 'THIRD-UPSTREAM\r\n', owner, true); await put(fork, textPath, 'THIRD-FORK\r\n', actor, true);
    await step('actual post-push target transfer downgrades the original actor to read and returns503 unknown without a compensating write', async () => {
      const input = await selection(), choices = decisions(await read(input)), candidate = await plan(input, choices); startedBefore = started(); inject = 'target-downgrade';
      assert.equal((await write(candidate, choices, 503)).error.code, 'FORK_CONFLICT_UNCERTAIN'); assert.equal(inject, ''); assert.equal(injectionFailure, undefined, 'fixture transfer/downgrade must really finish'); assert.equal(started(), startedBefore + 1); assert.ok(evidence.actualTargetDowngrade);
      const target = await adapter.repo(recipient, fork.id), retained = await head(target, recipient); assert.notEqual(retained, input.fork); assert.deepEqual((await native(target, '/git/commits/' + retained + '?stat=false&verification=false&files=false', recipient)).parents.map((p: any) => p.sha), [input.fork, input.upstream]); evidence.targetUnknown = { retained, previousFork: input.fork };
    });
    await step('CSRF, session and content-free audit remain intact; every product native request is GET and no page exception occurred', async () => {
      const denied = await session.page.request.post(api + endpoint + '/conflict-resolution', { data: {} }); assert.equal(denied.status(), 403);
      const events = audits(); assert.equal(events.filter(r => r.event.endsWith('.started')).length, 5); assert.equal(events.filter(r => r.event.endsWith('.completed')).length, 1); assert.equal(events.filter(r => r.event.endsWith('.uncertain')).length, 2);
      for (const e of events) { assert.ok(!e.detail.includes(textPath)); assert.ok(!e.detail.includes('PRIVATE')); assert.ok(!e.detail.includes(Buffer.from('EXPLICIT-RESOLVED-中文\r\n').toString('base64'))); assert.match(JSON.parse(e.detail).resolutionHash, /^[a-f0-9]{64}$/); }
      assert.ok(requests.every(r => r.method === 'GET')); assert.ok(requests.every(r => !r.path.includes('/compare/'))); assert.deepEqual(errors, []);
      const logout = await session.page.request.post(origin + '/auth/logout', { headers: session.headers }); assert.equal(logout.status(), 200); await read(evidence.initial, 401); evidence.auditCounts = { started: 5, completed: 1, uncertain: 2 }; evidence.productNativeRequests = requests.length;
    });
    completed = true; return `Fork conflict resolution real original-four-scope OAuth: ${checks.length} groups; explicit source merge/lease/real revocation/unknown, NOT full R01`;
  } finally {
    writeFileSync(path.join(work, 'fork-conflict-resolution-portal.json'), JSON.stringify({ completed, phase, realOAuth: true, originalScopes: OAUTH_SCOPES, checks, evidence, nativeRequests: requests, pageErrors: errors, sourceCodeExecuted: false, modelOrRunnerUsed: false }, null, 2));
    await browser.close(); await app.close();
  }
}
