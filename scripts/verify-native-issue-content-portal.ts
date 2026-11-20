// Disposable standalone server + real non-admin OAuth. Never opens existing instances or .env.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { chromium, type Browser, type BrowserContext } from '@playwright/test';
import { createApp } from '../server/app';
import { GiteaAdapter, OAUTH_SCOPES } from '../server/gitea';
import { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';
import { withBareGit } from '../server/git-process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), source = path.join(root, '.runtime/native-gitea-source/829b49c1ae96');
const nativeCommit = 'fcef0eaf5bc6707f421cda873e148d3ec58a59dd', binarySha256 = '7c8912bf7feb36e190e25ed8048b77a8d05191fc5ab52766ae316736b281a937';
const exe = path.join(root, '.runtime/native-gitea-extensions/r01-text-contract/gitea-text-contract.exe');
const digest = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
assert.equal(digest(readFileSync(exe)), binarySha256);
for (const [args, expected] of [[['rev-parse', 'HEAD'], nativeCommit], [['status', '--porcelain'], '']] as const) {
  const r = spawnSync('git', ['-C', source, ...args], { encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0); assert.equal(r.stdout.trim(), expected);
}
const port = Number(process.env.NATIVE_TEXT_TEST_PORT || 4700), portalPort = Number(process.env.NATIVE_TEXT_PORTAL_TEST_PORT || 4500);
for (const p of [port, portalPort]) assert.ok(Number.isInteger(p) && p >= 1024 && p <= 65535); assert.notEqual(port, portalPort);
const listening = (p: number) => new Promise<boolean>(resolve => { const s = net.connect(p, '127.0.0.1'); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); });
for (const p of [port, portalPort]) assert.equal(await listening(p), false, 'Occupied test port; existing process untouched');
const work = path.join(root, '.runtime', `native-issue-text-portal-${Date.now()}-${randomBytes(4).toString('hex')}`); mkdirSync(work); console.log('Disposable artifacts: ' + work);
const origin = `http://127.0.0.1:${port}`, portalOrigin = `http://127.0.0.1:${portalPort}`, ini = path.join(work, 'app.ini'), unix = (v: string) => v.replaceAll('\\', '/');
const git = spawnSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/)[0]; assert.ok(existsSync(git));
const childEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GITEA|GIT_)/i.test(key))), PATH: `${path.resolve(path.dirname(git), '../bin')};${process.env.PATH}`, GIT_TERMINAL_PROMPT: '0' };
writeFileSync(ini, `APP_NAME = Disposable native text portal\nRUN_MODE = prod\nWORK_PATH = ${unix(work)}\n[database]\nDB_TYPE = sqlite3\nPATH = ${unix(path.join(work, 'data/gitea.db'))}\n[repository]\nROOT = ${unix(path.join(work, 'repositories'))}\nDEFAULT_PRIVATE = private\nSCRIPT_TYPE = sh\n[server]\nHTTP_ADDR = 127.0.0.1\nHTTP_PORT = ${port}\nROOT_URL = ${origin}/\nAPP_DATA_PATH = ${unix(path.join(work, 'data'))}\nSTATIC_ROOT_PATH = ${unix(source)}\nDISABLE_SSH = true\nSSH_ROOT_PATH = ${unix(path.join(work, 'ssh'))}\nSSH_CREATE_AUTHORIZED_KEYS_FILE = false\nOFFLINE_MODE = true\n[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${randomBytes(32).toString('hex')}\nINTERNAL_TOKEN = ${randomBytes(32).toString('hex')}\n[service]\nDISABLE_REGISTRATION = true\nREQUIRE_SIGNIN_VIEW = true\n[actions]\nENABLED = false\n[git]\nPATH = ${unix(git)}\n[log]\nMODE = console\nLEVEL = Warn\n`, { mode: 0o600 });
const common = ['--work-path', work, '--config', ini];
const cli = (args: string[]) => { const r = spawnSync(exe, [...args, ...common], { cwd: work, env: childEnv, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, 'Disposable CLI failed; credentials withheld'); return r.stdout.trim(); };
const sql = <T>(run: (db: DatabaseSync) => T, writable = false) => { const db = new DatabaseSync(path.join(work, 'data/gitea.db'), { readOnly: !writable }); try { db.exec('PRAGMA busy_timeout=5000'); return run(db); } finally { db.close(); } };
const checks: string[] = [], processes: Array<{ pid?: number; stopped?: boolean }> = [], requests: Array<{ path: string; method: string; status: number | null; pull?: unknown }> = [];
const evidence: Record<string, unknown> = {}, adjacent: string[] = [];
let child: ChildProcess | undefined, browser: Browser | undefined, app: Awaited<ReturnType<typeof createApp>> | undefined, completed = false, realOAuth = false;
let loseNextTextResponse = false;
let afterNextTextResponse: undefined | (() => Promise<void>);
const contexts: BrowserContext[] = [];
const save = () => writeFileSync(path.join(work, 'receipt.json'), JSON.stringify({ completed, nativeCommit, binarySha256, verifierSha256: digest(readFileSync(fileURLToPath(import.meta.url))), realOAuth, standaloneServer: processes.length > 0, scopes: OAUTH_SCOPES, checks, adjacent, evidence, processes, requests, productionEnabled: false, workspaceMainPushed: false, workspaceMainMerged: false, fullR01_6: false }, null, 2));
const until = async (label: string, check: () => Promise<boolean>) => { const end = Date.now() + 90000; while (Date.now() < end) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 200)); } throw Error('Timed out: ' + label); };
async function stop() { if (!child || child.exitCode !== null || child.signalCode !== null) return; const done = once(child, 'exit'); assert.equal(child.kill(), true); await done; await until('native stopped', async () => !await listening(port)); processes.at(-1)!.stopped = true; }
const adapter = new GiteaAdapter({ giteaUrl: origin, clientId: '', clientSecret: '', portalOrigin }), service = new GiteaCollaboration(adapter);
async function start(who: Identity) {
  assert.equal(await listening(port), false); const fd = openSync(path.join(work, `native-${processes.length + 1}.log`), 'wx');
  child = spawn(exe, ['web', ...common], { cwd: work, env: childEnv, stdio: ['ignore', fd, fd], windowsHide: true }); closeSync(fd); processes.push({ pid: child.pid });
  await until('native ready', async () => { assert.equal(child!.exitCode, null); try { who.user = await adapter.currentUser(who); return true; } catch { return false; } });
}
const native = async (who: Identity, repo: Repository, suffix: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => (await adapter.request<any>(`/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}` + suffix, who, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
const step = async (label: string, run: () => Promise<void>) => { await run(); checks.push(label); save(); console.log('PASS native portal: ' + label); };
try {
  cli(['migrate']); const passwords = new Map<string, string>();
  const actors = ['owner', 'author', 'reviewer', 'reader', 'outsider'].map(name => {
    const login = 'text-' + name, password = randomBytes(24).toString('base64url') + 'Aa1!'; passwords.set(login, password);
    cli(['admin', 'user', 'create', '--username', login, '--password', password, '--email', login + '@example.invalid', '--must-change-password=false']);
    const accessToken = cli(['admin', 'user', 'generate-access-token', '--username', login, '--token-name', 'disposable-provisioning', '--scopes', OAUTH_SCOPES.join(','), '--raw']).split(/\r?\n/).at(-1)!;
    return { user: { id: 0, login, name: login }, accessToken, oauthScopes: [...OAUTH_SCOPES] } satisfies Identity;
  });
  const [owner, author, reviewer, reader, outsider] = actors; await start(owner);
  for (const who of actors) { who.user = await adapter.currentUser(who); assert.equal((await adapter.request<any>('/api/v1/user', who)).data.is_admin, false); }
  const target = await service.create(owner, { name: 'native-text-root', description: 'Synthetic text CAS acceptance', visibility: 'private' });
  for (const who of [author, reader]) await service.setMember(owner, target, who.user.login, 'read'); await service.setMember(owner, target, reviewer.user.login, 'write');
  const fork = async (who: Identity, repo: Repository, name: string) => { const accepted = await native(who, repo, '/forks', { name }); let value = await adapter.repo(who, accepted.id); await until('Fork ready', async () => { value = await adapter.repo(who, accepted.id); return !value.empty; }); return value; };
  const middle = await fork(reader, target, 'native-text-middle'); for (const who of [author, owner, reviewer]) await service.setMember(reader, middle, who.user.login, 'read');
  const sourceRepo = await fork(author, middle, 'native-text-source'); for (const who of [owner, reader, reviewer]) await service.setMember(author, sourceRepo, who.user.login, 'read');
  await native(author, sourceRepo, '/contents/draft.txt', { branch: 'main', message: 'Synthetic text content', content: Buffer.from('first\nsecond\n').toString('base64') });
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Native text portal acceptance', confidential_client: true, redirect_uris: [portalOrigin + '/auth/callback'] }) })).data;
  const oauthTokens: string[] = [], oauthActors = new Map<number, Identity>();
  const createPortal = () => createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: portalOrigin, GITEA_URL: origin, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_NATIVE_ISSUE_TEXT_ENABLED: 'true', WEB_NATIVE_PR_DRAFTS_ENABLED: 'true', WEB_NATIVE_REVIEW_THREADS_ENABLED: 'true', WEB_ISOLATED_PULL_REVIEWS_ENABLED: 'true', WEB_FORK_DIFF_ENABLED: 'true', WEB_FORK_MERGE_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'portal-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'portal-campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET', request = { path: p, method, status: null as number | null };
    if (p.startsWith('/api/v1/repos/')) requests.push(request);
    const response = await fetch(url, init); request.status = response.status;
    if (method === 'GET' && /\/pulls\/\d+$/.test(p) && response.ok) { const v = await response.clone().json(); Object.assign(request, { pull: { id: v.id, number: v.number, state: v.state, merged: v.merged, draft: v.draft, mergeable: v.mergeable, base: { id: v.base?.repo?.id, ref: v.base?.ref, sha: v.base?.sha }, head: { id: v.head?.repo?.id, ref: v.head?.ref, sha: v.head?.sha } } }); }
    if (p === '/login/oauth/access_token' && response.ok) { const grant = await response.clone().json(); if (grant.scope !== undefined) assert.deepEqual(grant.scope.split(' ').sort(), [...OAUTH_SCOPES].sort()); oauthTokens.push(grant.access_token); }
    if (afterNextTextResponse && method === 'PATCH' && /\/(?:issues|pulls)\/\d+$/.test(p) && response.status === 201) { const after = afterNextTextResponse; afterNextTextResponse = undefined; await after(); }
    if (loseNextTextResponse && method === 'PATCH' && /\/(?:issues|pulls)\/\d+$/.test(p) && response.status === 201) {
      loseNextTextResponse = false; await response.body?.cancel(); evidence.actualCommittedTextResponseLost = true; throw Error('Synthetic transport loss after actual native commit');
    }
    return response;
  }, staticRoot: false });
  app = await createPortal(); await app.listen({ host: '127.0.0.1', port: portalPort }); browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (who: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage(); contexts.push(context);
    const initial = await page.request.get(portalOrigin + '/auth/login', { maxRedirects: 0 }), url = new URL(initial.headers().location); assert.deepEqual(url.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(portalOrigin + '/auth/callback?')); await page.goto(url.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(who.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(who.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(portalOrigin + '/');
    const me = await (await page.request.get(portalOrigin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, who.user.id);
    const oauthIdentity = { ...who, accessToken: oauthTokens.at(-1)! }; assert.ok(oauthIdentity.accessToken); assert.equal((await adapter.currentUser(oauthIdentity)).id, who.user.id); oauthActors.set(who.user.id, oauthIdentity);
    return { page, headers: { Origin: portalOrigin, 'X-CSRF-Token': me.csrfToken } };
  };
  const sessions = new Map<number, Awaited<ReturnType<typeof login>>>();
  await step('five non-admin actors authenticate with real exact four-scope OAuth', async () => { for (const who of actors) sessions.set(who.user.id, await login(who)); evidence.oauthActorIds = [...sessions.keys()]; realOAuth = true; });
  const get = async (who: Identity, route: string, expected = 200) => { const r = await sessions.get(who.user.id)!.page.request.get(portalOrigin + route, { timeout: 90000 }); assert.equal(r.status(), expected, (await r.text()).slice(0, 400)); return r.json(); };
  const post = async (who: Identity, route: string, input: unknown, expected = 200) => { const s = sessions.get(who.user.id)!, r = await s.page.request.post(portalOrigin + route, { headers: s.headers, data: input, timeout: 90000 }); assert.equal(r.status(), expected, (await r.text()).slice(0, 400)); return r.json(); };
  const realOwner = oauthActors.get(owner.user.id)!, realAuthor = oauthActors.get(author.user.id)!, realReviewer = oauthActors.get(reviewer.user.id)!;
  const submitVersioned = async (who: Identity, route: string, input: unknown, expected = 200) => { const p = await post(who, route + '/preview', input); return post(who, route, { input, expectedPreview: p.revision, confirm: true, nonAtomic: true }, expected); };
  const createRoute = `/api/portal/v1/repos/${target.id}/pull-drafts`, creation = await get(author, createRoute + `/context?headRepoId=${sourceRepo.id}&baseBranch=main&headBranch=main`);
  const createdDraft = await submitVersioned(author, createRoute, { headRepoId: creation.headRepoId, baseBranch: creation.baseBranch, headBranch: creation.headBranch, baseSha: creation.baseSha, headSha: creation.headSha, title: 'Text CAS contribution', body: 'PRIVATE-INITIAL-TEXT', draft: true }, 201);
  const pr = await native(realAuthor, target, `/pulls/${createdDraft.index}`); assert.equal(pr.draft, true); assert.equal(pr.id, createdDraft.selection.pull_request_id);
  const issue = await native(realAuthor, target, '/issues', { title: 'Text CAS issue', body: 'PRIVATE-INITIAL-ISSUE' });
  const route = `/api/portal/v1/repos/${target.id}/pulls/${pr.number}/native-content`, issueRoute = `/api/portal/v1/repos/${target.id}/issues/${issue.number}/native-content`;
  const edit = (s: any, title = 'Explicit new title', body = 'PRIVATE-EXPLICIT-NEW-BODY') => ({ expectedRevision: s.revision, contentVersion: s.contentVersion, title, body, confirm: true, nonAtomic: true });
  const patch = async (who: Identity, route: string, input: unknown, expected = 200) => { const s = sessions.get(who.user.id)!, r = await s.page.request.patch(portalOrigin + route, { headers: s.headers, data: input, timeout: 90000 }); assert.equal(r.status(), expected, (await r.text()).slice(0, 400)); return r.json(); };
  const mutations = () => requests.filter(r => r.method !== 'GET').length;
  const head = async (r: Repository, branch = 'main') => (await native(realOwner, r, '/branches/' + branch)).commit.id;
  const refsBefore = [await head(target), await head(middle), await head(sourceRepo)];
  let expectedFinalRefs = refsBefore;
  const hidden = await native(realReviewer, target, `/pulls/${pr.number}/reviews`, { event: 'PENDING', commit_id: pr.head.sha, body: 'PRIVATE-HIDDEN-TEXT-REVIEW', comments: [{ path: 'draft.txt', new_position: 1, old_position: 0, body: 'PRIVATE-HIDDEN-TEXT-LINE' }] });
  const hiddenRows = () => sql(db => ({ review: db.prepare('SELECT * FROM review WHERE id=?').get(hidden.id), comments: db.prepare('SELECT * FROM comment WHERE review_id=? ORDER BY id').all(hidden.id) }));
  const initialHidden = JSON.parse(JSON.stringify(hiddenRows())), hiddenBefore = digest(JSON.stringify(initialHidden));
  let finalHiddenSha256 = hiddenBefore;
  await step('explicit capability and indirect ancestry permit one atomic Issue and PR text edit without touching refs or private reviews', async () => {
    const c = await native(realAuthor, target, '/issue-text-capabilities'); assert.equal(c.capability, 'issue-text-cas-v1'); assert.equal(c.legacy_omitted_version, 'request-snapshot-only');
    for (const r of [issueRoute, route]) { const s = await get(author, r), before = mutations(), out = await patch(author, r, edit(s)); assert.equal(out.contentVersion, s.contentVersion + 1); assert.equal(mutations(), before + 1); }
    const readonly = await get(reader, route); assert.equal(readonly.canEdit, false); const before = mutations(); await patch(reader, route, edit(readonly), 403); await get(outsider, route, 404); assert.equal(mutations(), before);
    assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore); assert.deepEqual([await head(target), await head(middle), await head(sourceRepo)], refsBefore);
  });
  await step('native Issue alias and legacy title-only APIs consume the shared proof including ABA; stale portal never dispatches', async () => {
    const saved = await get(author, route), before = mutations();
    await native(realReviewer, target, `/issues/${pr.number}`, { title: 'Native title-only' }, 'PATCH');
    await native(realReviewer, target, `/pulls/${pr.number}`, { title: saved.discussion.title }, 'PATCH');
    const current = await get(author, route); assert.equal(current.contentVersion, saved.contentVersion + 2); assert.equal(current.discussion.title, saved.discussion.title);
    await patch(author, route, edit(saved), 409); assert.equal(mutations(), before); evidence.nativeLegacyTitleABAConsumed = true;
  });
  await step('real native browser title save invalidates portal proof; portal body save invalidates old webpage proof', async () => {
    const saved = await get(author, route), session = sessions.get(author.user.id)!;
    await session.page.goto(`${origin}/${target.owner}/${target.name}/pulls/${pr.number}`);
    assert.equal(Number(await session.page.locator('#issue-title-editor').getAttribute('data-content-version')), saved.contentVersion);
    await session.page.locator('#issue-title-edit-show').click(); await session.page.locator('#issue-title-editor input[name="title"]').fill('Actual native browser title');
    const response = session.page.waitForResponse(r => r.url().endsWith(`/issues/${pr.number}/title`) && r.request().method() === 'POST');
    await session.page.locator('#issue-title-editor button[type="submit"]').click(); assert.equal((await response).status(), 200);
    const before = mutations(); await patch(author, route, edit(saved), 409); assert.equal(mutations(), before);
    const current = await get(author, route); assert.equal(current.contentVersion, saved.contentVersion + 1); assert.equal(current.discussion.title, 'Actual native browser title');
    await patch(author, route, edit(current, current.discussion.title, 'PRIVATE-PORTAL-BODY-AFTER-WEB'));
    const stale = await session.page.request.post(`${origin}/${target.owner}/${target.name}/issues/${pr.number}/title`, { headers: { Origin: origin }, form: { title: 'Must not overwrite', content_version: String(current.contentVersion) } }); assert.equal(stale.status(), 409);
    evidence.realNativeBrowserAndPortalMutuallyInvalidate = true;
  });
  await step('same-version mixed native OAuth and portal HTTP contention has one database winner', async () => {
    const s = await get(author, route), before = s.contentVersion;
    const attempts = await Promise.all(Array.from({ length: 8 }, async (_, n) => {
      if (n % 2) { const actor = sessions.get(author.user.id)!, r = await actor.page.request.patch(portalOrigin + route, { headers: actor.headers, data: edit(s, 'Portal contender ' + n), timeout: 90000 }); return { channel: 'portal', status: r.status() }; }
      const r = await fetch(`${origin}/api/v1/repos/${target.owner}/${target.name}/pulls/${pr.number}`, { method: 'PATCH', headers: { Authorization: `Bearer ${realReviewer.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Native contender ' + n, content_version: before }) }); await r.body?.cancel(); return { channel: 'native', status: r.status };
    }));
    assert.ok(attempts.every(r => r.channel === 'native' ? [201, 409].includes(r.status) : [200, 409, 503].includes(r.status)));
    assert.equal(attempts.filter(r => r.channel === 'native' && r.status === 201 || r.channel === 'portal' && r.status === 200).length, 1);
    assert.equal((await get(author, route)).contentVersion, before + 1); evidence.mixedOAuthContention = attempts;
  });
  await step('actual committed response loss stays UNKNOWN once; restart and current reader reconcile without attribution or replay', async () => {
    const s = await get(author, route), before = mutations(); loseNextTextResponse = true;
    const r = await patch(author, route, edit(s, 'Lost response title'), 503); assert.equal(r.outcome, 'UNKNOWN'); assert.equal(loseNextTextResponse, false); assert.equal(mutations(), before + 1);
    await stop(); await start(owner);
    await app!.close(); app = await createPortal(); await app.listen({ host: '127.0.0.1', port: portalPort });
    for (const who of actors) sessions.set(who.user.id, await login(who));
    const current = await get(reader, route); assert.equal(current.discussion.title, 'Lost response title'); assert.equal(current.contentVersion, s.contentVersion + 1); assert.equal(current.canEdit, false); assert.equal(Object.hasOwn(current, 'outcome'), false); assert.equal(mutations(), before + 1);
    evidence.lossRestartReadOnlyReconciled = true; evidence.portalRecreatedAndOAuthReauthenticated = true;
  });
  await step('actual middle revocation and target downgrade reject before dispatch; read-only reconciliation remains available', async () => {
    const saved = await get(reviewer, route), before = mutations(); await service.setMember(reader, middle, reviewer.user.login, null); await patch(reviewer, route, edit(saved), 404); assert.equal(mutations(), before); await service.setMember(reader, middle, reviewer.user.login, 'read');
    const next = await get(reviewer, route); await service.setMember(owner, target, reviewer.user.login, 'read'); await patch(reviewer, route, edit(next), 403); assert.equal(mutations(), before); assert.equal((await get(reviewer, route)).canEdit, false); await service.setMember(owner, target, reviewer.user.login, 'write');
    evidence.realRevokeAndDowngrade = true;
  });
  await step('actual post-apply middle revocation discards the result as UNKNOWN with no compensation', async () => {
    const s = await get(reviewer, route), before = mutations(); afterNextTextResponse = async () => { await service.setMember(reader, middle, reviewer.user.login, null); };
    const r = await patch(reviewer, route, edit(s, 'Applied before actual revoke'), 503); assert.equal(r.outcome, 'UNKNOWN'); assert.equal(mutations(), before + 1);
    assert.equal((await native(realAuthor, target, `/pulls/${pr.number}`)).title, 'Applied before actual revoke');
    await service.setMember(reader, middle, reviewer.user.login, 'read'); assert.equal((await get(reviewer, route)).contentVersion, s.contentVersion + 1); assert.equal(mutations(), before + 1); evidence.actualAppliedThenRevoked = true;
  });
  await step('actual source deletion and exact-lease rewrite invalidate saved content without portal dispatch', async () => {
    for (const branch of ['deleted', 'rewritten']) {
      await native(realAuthor, sourceRepo, '/branches', { new_branch_name: branch, old_branch_name: 'main' });
      const p = await native(realAuthor, target, '/pulls', { head: `${sourceRepo.owner}/${sourceRepo.name}:${branch}`, base: 'main', title: 'Source lifecycle text', body: 'PRIVATE-SOURCE-LIFECYCLE' });
      const r = `/api/portal/v1/repos/${target.id}/pulls/${p.number}/native-content`, saved = await get(author, r), before = mutations();
      if (branch === 'deleted') await native(realAuthor, sourceRepo, '/branches/deleted', undefined, 'DELETE');
      else await withBareGit({ origin, token: realAuthor.accessToken! }, async git => {
        const run = async (args: string[]) => { const r = await git.run(args); assert.equal(r.code, 0, r.err.toString()); return r.out.toString().trim(); };
        const remote = `${origin}/${sourceRepo.owner}/${sourceRepo.name}.git`;
        await run(['fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--filter=blob:limit=65537', remote, 'refs/heads/rewritten']); assert.equal(await run(['rev-parse', 'FETCH_HEAD']), p.head.sha);
        const previous = await run(['rev-parse', 'FETCH_HEAD~1']); await run(['push', '--porcelain', '--no-verify', '--no-thin', `--force-with-lease=refs/heads/rewritten:${p.head.sha}`, remote, `${previous}:refs/heads/rewritten`]); evidence.actualRewrittenHead = previous;
      });
      const session = sessions.get(author.user.id)!, response = await session.page.request.patch(portalOrigin + r, { headers: session.headers, data: edit(saved), timeout: 90000 });
      assert.ok([409, 422].includes(response.status()), await response.text()); assert.equal(mutations(), before); assert.equal((await native(realAuthor, target, `/pulls/${p.number}`)).body, p.body);
    }
    evidence.actualSourceDeletedAndRewritten = true;
  });
  await step('same indirect draft completes thread feedback, exact suggestion, explicit text edit, ready state, isolated approval and protected portal merge', async () => {
    const threads = `/api/portal/v1/repos/${target.id}/pulls/${pr.number}/review-threads`, context = await get(reviewer, threads + '/context');
    const created = await submitVersioned(reviewer, threads, { selection: context.selection, event: 'REQUEST_CHANGES', body: 'Please revise the contribution', commit_id: context.commit_id, base_commit_id: context.base_commit_id, threads: [{ path: 'draft.txt', side: 'new', start_line: 1, end_line: 2, body: 'Revise these two lines' }] }, 201);
    const threadRoute = threads + '/' + created.threads[0].id;
    const binding = (s: any) => ({ selection: s.thread.selection, expected_revision: s.thread.revision, review_id: s.thread.review_id, comment_id: s.comments[0].id, content_version: s.comments[0].content_version, commit_id: s.thread.commit_id, blob_id: s.thread.blob_id, start_line: s.thread.start_line, end_line: s.thread.end_line });
    const s = await get(reviewer, threadRoute), suggestion = await submitVersioned(reviewer, threadRoute + '/suggestions', { binding: binding(s), replacement: 'first revised\nsecond revised\n' }, 201);
    assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore);
    const oldContent = await get(author, route), currentThread = await get(author, threadRoute), sourceChangeStarted = Math.floor(Date.now() / 1000);
    const applied = await submitVersioned(author, threadRoute + `/suggestions/${suggestion.id}/apply`, { binding: binding(currentThread) }); assert.equal(applied.state, 'APPLIED'); assert.equal(applied.old_head, refsBefore[2]);
    await until('updated contribution head ready', async () => (await native(realAuthor, target, `/pulls/${pr.number}`)).head.sha === applied.new_head && (sql(db => db.prepare('SELECT status FROM pull_request WHERE id=?').get(pr.id)) as any).status === 2);
    // A real source edit intentionally invalidates old native line anchors, including private drafts.
    // Preserve every other column and prohibit publication/reuse; isolated submit itself must change none.
    await until('native private draft anchor invalidated after actual source change', async () => { const rows = hiddenRows() as any; return rows.review.stale === 1 && rows.comments.filter((c: any) => c.type === 21).every((c: any) => c.invalidated === 1); });
    const afterSource = JSON.parse(JSON.stringify(hiddenRows())), expectedHidden = structuredClone(initialHidden);
    assert.equal(expectedHidden.review.type, 0); assert.equal(expectedHidden.review.stale, 0); expectedHidden.review.stale = 1;
    for (const c of expectedHidden.comments.filter((c: any) => c.type === 21)) {
      assert.equal(c.invalidated, 0); const actual = afterSource.comments.find((row: any) => row.id === c.id); assert.ok(actual.updated_unix >= sourceChangeStarted && actual.updated_unix <= Math.floor(Date.now() / 1000));
      c.invalidated = 1; c.updated_unix = actual.updated_unix;
    }
    assert.deepEqual(afterSource, expectedHidden); finalHiddenSha256 = digest(JSON.stringify(afterSource));
    evidence.privateDraftNativeHeadInvalidation = { before: initialHidden, after: afterSource, onlyChanges: ['review.stale', 'line-comment.invalidated', 'line-comment.updated_unix'] };
    const before = mutations(); await patch(author, route, edit(oldContent), 409); assert.equal(mutations(), before);
    const content = await get(author, route); await patch(author, route, edit(content, 'Revised contribution ready for review', 'PRIVATE-REVISED-CONTRIBUTION'));
    const stateRoute = `/api/portal/v1/repos/${target.id}/pulls/${pr.number}/draft-state`, draft = await get(author, stateRoute);
    const ready = await submitVersioned(author, stateRoute, { selection: draft.selection, expected_context_id: draft.context_id, expected_draft: true, expected_revision: draft.draft_revision, draft: false, head_commit_id: draft.head_commit_id, base_commit_id: draft.base_commit_id }); assert.equal(ready.draft, false);
    await native(realOwner, target, '/branch_protections', { rule_name: 'main', enable_push: false, required_approvals: 1, block_admin_merge_override: true });
    const mergeRoute = `/api/portal/v1/repos/${target.id}/pulls/${pr.number}/fork-merge`, mergeInput = { headRepoId: sourceRepo.id, baseSha: refsBefore[0], headSha: applied.new_head, baseBranch: 'main', headBranch: 'main', method: 'merge', confirm: true };
    evidence.mergeInput = mergeInput;
    const mergeReadiness: unknown[] = []; evidence.mergeReadiness = mergeReadiness;
    await until('protected contribution conflict check completes without changing selected heads', async () => {
      const current = await native(realReviewer, target, `/pulls/${pr.number}`), status = sql(db => db.prepare('SELECT status FROM pull_request WHERE id=?').get(pr.id));
      mergeReadiness.push({ mergeable: current.mergeable, draft: current.draft, status });
      assert.equal(current.state, 'open'); assert.equal(current.merged, false); assert.equal(current.draft, false); assert.equal(current.base.sha, mergeInput.baseSha); assert.equal(current.head.sha, mergeInput.headSha);
      return current.mergeable === true;
    }); save();
    const refused = await post(reviewer, mergeRoute, mergeInput, 409); assert.equal(refused.error.code, 'FORK_MERGE_UNCERTAIN');
    assert.deepEqual(requests.filter(r => r.path.endsWith(`/pulls/${pr.number}/merge`)).map(r => ({ method: r.method, status: r.status })), [{ method: 'POST', status: 405 }]);
    assert.equal(await head(target), refsBefore[0]); assert.equal((await native(realOwner, target, `/pulls/${pr.number}`)).merged, false); evidence.nativeProtectionRefusedAndReadOnlyReconciled = true;
    const reviewRoute = `/api/portal/v1/repos/${target.id}/pulls/${pr.number}/isolated-review`, c = await get(reviewer, reviewRoute + '/context');
    const input = { pullRequestId: c.pullRequestId, headRepoId: c.headRepoId, baseBranch: c.baseBranch, headBranch: c.headBranch, baseSha: c.baseSha, headSha: c.headSha, event: 'APPROVED', body: 'Explicit revised head approval', comments: [] }, preview = await post(reviewer, reviewRoute + '/preview', input);
    const approved = await post(reviewer, reviewRoute, { ...input, expectedRevision: preview.revision, confirm: true, nonAtomic: true }, 201); assert.equal(approved.commitBound, true); assert.equal(approved.headSha, applied.new_head);
    const fresh = await native(realReviewer, target, `/pulls/${pr.number}`); assert.equal(fresh.merged, false); assert.equal(fresh.mergeable, true); assert.equal(fresh.base.sha, mergeInput.baseSha); assert.equal(fresh.head.sha, mergeInput.headSha);
    assert.equal((await post(reviewer, mergeRoute, { ...mergeInput, baseSha: fresh.base.sha, headSha: fresh.head.sha })).merged, true);
    const merged = await native(realAuthor, target, `/pulls/${pr.number}`), commit = await native(realAuthor, target, '/git/commits/' + merged.merge_commit_sha);
    assert.equal(merged.merged, true); assert.deepEqual(commit.parents.map((p: any) => p.sha), [refsBefore[0], applied.new_head]);
    expectedFinalRefs = [merged.merge_commit_sha, refsBefore[1], applied.new_head]; assert.deepEqual([await head(target), await head(middle), await head(sourceRepo)], expectedFinalRefs);
    assert.equal(digest(JSON.stringify(hiddenRows())), finalHiddenSha256); evidence.sameContributionEndToEnd = { pullRequestId: pr.id, sourceOldHead: applied.old_head, sourceNewHead: applied.new_head, mergeCommit: merged.merge_commit_sha, parents: commit.parents.map((p: any) => p.sha), hiddenPendingPreservedExceptNativeHeadInvalidation: true };
  });
  await step('native text audit is metadata-only; private PENDING and exact intended refs remain intact', async () => {
    const db = new DatabaseSync(path.join(work, 'portal-security.sqlite'), { readOnly: true });
    try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'native-issue-text.%'").all(); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|Bearer|access_token|Explicit new title|Lost response title/); evidence.auditEvents = rows.length; } finally { db.close(); }
    assert.ok(requests.filter(r => r.method !== 'GET').every(r => r.method === 'PATCH' && /\/(?:issues|pulls)\/\d+$/.test(r.path) || r.method === 'POST' && /\/(?:pulls\/drafts|pulls\/\d+\/(?:draft-state|reviews\/isolated|merge|review-threads(?:\/\d+(?:\/suggestions(?:\/\d+\/apply)?)?)?))$/.test(r.path)));
    assert.equal(digest(JSON.stringify(hiddenRows())), finalHiddenSha256); assert.deepEqual([await head(target), await head(middle), await head(sourceRepo)], expectedFinalRefs); evidence.hiddenPendingFinalSha256 = finalHiddenSha256;
    await post(author, '/auth/logout', {}); await get(author, route, 401);
  });
  completed = true;
} finally {
  for (const c of contexts) await c.close(); await browser?.close(); await app?.close(); await stop(); save();
  console.log('Receipt: ' + path.join(work, 'receipt.json'));
}
