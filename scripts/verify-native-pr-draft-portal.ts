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
import { verifyIsolatedReviewPortal } from './verify-isolated-review-portal';
import { verifyForkLifecyclePortal } from './verify-fork-lifecycle-portal';
import { verifyForkReadLineagePortal } from './verify-fork-read-lineage-portal';
import { verifyForkFeedbackLineagePortal } from './verify-fork-feedback-lineage-portal';
import { verifyForkMergeLineagePortal } from './verify-fork-merge-lineage-portal';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), source = path.join(root, '.runtime/native-gitea-source/829b49c1ae96');
const nativeCommit = '6eaf51071b302cf68d77458f80c04fbdc3e83f55', binarySha256 = '7002cceef394a7bb8c1d5de4584032753874be497e30866429d2961e5c1d0ecf';
const exe = path.join(root, '.runtime/native-gitea-extensions/r01-pr-draft-api/gitea-pr-draft-api.exe');
const digest = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
assert.equal(digest(readFileSync(exe)), binarySha256);
for (const [args, expected] of [[['rev-parse', 'HEAD'], nativeCommit], [['status', '--porcelain'], '']] as const) {
  const r = spawnSync('git', ['-C', source, ...args], { encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0); assert.equal(r.stdout.trim(), expected);
}
const port = Number(process.env.NATIVE_DRAFT_TEST_PORT || 4696), portalPort = Number(process.env.NATIVE_DRAFT_PORTAL_TEST_PORT || 4496);
for (const p of [port, portalPort]) assert.ok(Number.isInteger(p) && p >= 1024 && p <= 65535); assert.notEqual(port, portalPort);
const listening = (p: number) => new Promise<boolean>(resolve => { const s = net.connect(p, '127.0.0.1'); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); });
for (const p of [port, portalPort]) assert.equal(await listening(p), false, 'Occupied test port; existing process untouched');
const work = path.join(root, '.runtime', `native-pr-draft-portal-${Date.now()}-${randomBytes(4).toString('hex')}`); mkdirSync(work); console.log('Disposable artifacts: ' + work);
const origin = `http://127.0.0.1:${port}`, portalOrigin = `http://127.0.0.1:${portalPort}`, ini = path.join(work, 'app.ini'), unix = (v: string) => v.replaceAll('\\', '/');
const git = spawnSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/)[0]; assert.ok(existsSync(git));
const childEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GITEA|GIT_)/i.test(key))), PATH: `${path.resolve(path.dirname(git), '../bin')};${process.env.PATH}`, GIT_TERMINAL_PROMPT: '0' };
writeFileSync(ini, `APP_NAME = Disposable native draft portal\nRUN_MODE = prod\nWORK_PATH = ${unix(work)}\n[database]\nDB_TYPE = sqlite3\nPATH = ${unix(path.join(work, 'data/gitea.db'))}\n[repository]\nROOT = ${unix(path.join(work, 'repositories'))}\nDEFAULT_PRIVATE = private\nSCRIPT_TYPE = sh\n[server]\nHTTP_ADDR = 127.0.0.1\nHTTP_PORT = ${port}\nROOT_URL = ${origin}/\nAPP_DATA_PATH = ${unix(path.join(work, 'data'))}\nSTATIC_ROOT_PATH = ${unix(source)}\nDISABLE_SSH = true\nSSH_ROOT_PATH = ${unix(path.join(work, 'ssh'))}\nSSH_CREATE_AUTHORIZED_KEYS_FILE = false\nOFFLINE_MODE = true\n[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${randomBytes(32).toString('hex')}\nINTERNAL_TOKEN = ${randomBytes(32).toString('hex')}\n[service]\nDISABLE_REGISTRATION = true\nREQUIRE_SIGNIN_VIEW = true\n[actions]\nENABLED = false\n[git]\nPATH = ${unix(git)}\n[log]\nMODE = console\nLEVEL = Warn\n`, { mode: 0o600 });
const common = ['--work-path', work, '--config', ini];
const cli = (args: string[]) => { const r = spawnSync(exe, [...args, ...common], { cwd: work, env: childEnv, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, 'Disposable CLI failed; credentials withheld'); return r.stdout.trim(); };
const sql = <T>(run: (db: DatabaseSync) => T, writable = false) => { const db = new DatabaseSync(path.join(work, 'data/gitea.db'), { readOnly: !writable }); try { db.exec('PRAGMA busy_timeout=5000'); return run(db); } finally { db.close(); } };
const checks: string[] = [], processes: Array<{ pid?: number; stopped?: boolean }> = [], requests: Array<{ path: string; method: string; status: number | null }> = [];
const evidence: Record<string, unknown> = {}, adjacent: string[] = [];
let child: ChildProcess | undefined, browser: Browser | undefined, app: Awaited<ReturnType<typeof createApp>> | undefined, completed = false, realOAuth = false;
let loseNextDraftResponse = false;
let afterNextDraftResponse: undefined | (() => Promise<void>);
const contexts: BrowserContext[] = [];
const save = () => writeFileSync(path.join(work, 'receipt.json'), JSON.stringify({ completed, nativeCommit, binarySha256, verifierSha256: digest(readFileSync(fileURLToPath(import.meta.url))), realOAuth, standaloneServer: processes.length > 0, scopes: OAUTH_SCOPES, checks, adjacent, evidence, processes, requests, productionEnabled: false, workspaceMainPushed: false, workspaceMainMerged: false, fullR01_4: false }, null, 2));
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
    const login = 'draft-' + name, password = randomBytes(24).toString('base64url') + 'Aa1!'; passwords.set(login, password);
    cli(['admin', 'user', 'create', '--username', login, '--password', password, '--email', login + '@example.invalid', '--must-change-password=false']);
    const accessToken = cli(['admin', 'user', 'generate-access-token', '--username', login, '--token-name', 'disposable-provisioning', '--scopes', OAUTH_SCOPES.join(','), '--raw']).split(/\r?\n/).at(-1)!;
    return { user: { id: 0, login, name: login }, accessToken, oauthScopes: [...OAUTH_SCOPES] } satisfies Identity;
  });
  const [owner, author, reviewer, reader, outsider] = actors; await start(owner);
  for (const who of actors) { who.user = await adapter.currentUser(who); assert.equal((await adapter.request<any>('/api/v1/user', who)).data.is_admin, false); }
  const target = await service.create(owner, { name: 'native-draft-root', description: 'Synthetic independent draft acceptance', visibility: 'private' });
  for (const who of [author, reader]) await service.setMember(owner, target, who.user.login, 'read'); await service.setMember(owner, target, reviewer.user.login, 'write');
  const fork = async (who: Identity, repo: Repository, name: string) => { const accepted = await native(who, repo, '/forks', { name }); let value = await adapter.repo(who, accepted.id); await until('Fork ready', async () => { value = await adapter.repo(who, accepted.id); return !value.empty; }); return value; };
  const middle = await fork(reader, target, 'native-draft-middle'); for (const who of [author, owner, reviewer]) await service.setMember(reader, middle, who.user.login, 'read');
  const sourceRepo = await fork(author, middle, 'native-draft-source'); for (const who of [owner, reader, reviewer]) await service.setMember(author, sourceRepo, who.user.login, 'read');
  await native(author, sourceRepo, '/contents/draft.txt', { branch: 'main', message: 'Synthetic draft content', content: Buffer.from('first\nsecond\n').toString('base64') });
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Native draft portal acceptance', confidential_client: true, redirect_uris: [portalOrigin + '/auth/callback'] }) })).data;
  const oauthTokens: string[] = [], oauthActors = new Map<number, Identity>();
  app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: portalOrigin, GITEA_URL: origin, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_NATIVE_PR_DRAFTS_ENABLED: 'true', WEB_ISOLATED_PULL_REVIEWS_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'portal-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'portal-campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET', request = { path: p, method, status: null as number | null };
    if (p.startsWith('/api/v1/repos/')) requests.push(request);
    const response = await fetch(url, init); request.status = response.status;
    if (p === '/login/oauth/access_token' && response.ok) { const grant = await response.clone().json(); if (grant.scope !== undefined) assert.deepEqual(grant.scope.split(' ').sort(), [...OAUTH_SCOPES].sort()); oauthTokens.push(grant.access_token); }
    if (afterNextDraftResponse && method === 'POST' && /\/(?:draft-state|pulls\/drafts)$/.test(p) && [200, 201].includes(response.status)) { const after = afterNextDraftResponse; afterNextDraftResponse = undefined; await after(); }
    if (loseNextDraftResponse && method === 'POST' && /\/(?:draft-state|pulls\/drafts)$/.test(p) && [200, 201].includes(response.status)) {
      loseNextDraftResponse = false; await response.body?.cancel(); evidence.actualCommittedDraftResponseLost = true; throw Error('Synthetic transport loss after actual native commit');
    }
    return response;
  }, staticRoot: false });
  await app.listen({ host: '127.0.0.1', port: portalPort }); browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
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
  const preview = async (who: Identity, route: string, input: unknown) => { const p = await post(who, route + '/preview', input); return { input, expectedPreview: p.revision, confirm: true, nonAtomic: true }; };
  const submit = async (who: Identity, route: string, input: unknown, expected = 200) => post(who, route, await preview(who, route, input), expected);
  const stateRoute = (index: number) => `/api/portal/v1/repos/${target.id}/pulls/${index}/draft-state`, createRoute = `/api/portal/v1/repos/${target.id}/pull-drafts`;
  const creationContext = () => createRoute + `/context?headRepoId=${sourceRepo.id}&baseBranch=main&headBranch=main`;
  const conversion = (s: any, draft: boolean) => ({ selection: s.selection, expected_context_id: s.context_id, expected_draft: s.draft, expected_revision: s.draft_revision, draft, head_commit_id: s.head_commit_id, base_commit_id: s.base_commit_id });
  let draft: any;
  await step('fresh client initializes and atomically creates an indirect-fork draft only through the portal', async () => {
    const before = requests.filter(r => r.method !== 'GET').length, c = await get(author, creationContext());
    await get(outsider, creationContext(), 404); await get(author, creationContext() + '&force=true', 400);
    assert.equal(requests.filter(r => r.method !== 'GET').length, before);
    draft = await submit(author, createRoute, { headRepoId: c.headRepoId, baseBranch: c.baseBranch, headBranch: c.headBranch, baseSha: c.baseSha, headSha: c.headSha, title: 'Explicit independent draft', body: 'PRIVATE-EXPLICIT-DRAFT-CONTENT', draft: true }, 201);
    assert.equal(draft.draft, true); assert.equal(draft.draft_revision, 0); assert.equal(draft.selection.head_repo_id, sourceRepo.id);
    const row: any = sql(db => db.prepare('SELECT is_draft,draft_revision FROM pull_request WHERE id=?').get(draft.selection.pull_request_id)); assert.equal(row.is_draft, 1); assert.equal(row.draft_revision, 0);
    assert.equal(requests.filter(r => r.method !== 'GET').length, before + 1); evidence.atomicDraftId = draft.selection.pull_request_id;
  });
  const realOwner = oauthActors.get(owner.user.id)!, realReviewer = oauthActors.get(reviewer.user.id)!;
  // A genuine draft deliberately projects mergeable=false even after conflict calculation.
  await until('draft conflict calculation ready', async () => (sql(db => db.prepare('SELECT status FROM pull_request WHERE id=?').get(draft.selection.pull_request_id)) as any).status === 2);
  const hidden = await native(realReviewer, target, `/pulls/${draft.index}/reviews`, { event: 'PENDING', commit_id: draft.head_commit_id, body: 'PRIVATE-HIDDEN-PENDING-DRAFT', comments: [{ path: 'draft.txt', new_position: 1, old_position: 0, body: 'PRIVATE-HIDDEN-PENDING-LINE' }] });
  const hiddenRows = () => sql(db => ({ review: db.prepare('SELECT * FROM review WHERE id=?').get(hidden.id), comments: db.prepare('SELECT * FROM comment WHERE review_id=? ORDER BY id').all(hidden.id) }));
  const hiddenBefore = digest(JSON.stringify(hiddenRows()));
  await step('title edit cannot clear persisted draft; manual, force and auto native OAuth merges remain blocked', async () => {
    await native(realOwner, target, `/pulls/${draft.index}`, { title: 'Ordinary title with no WIP prefix' }, 'PATCH');
    await native(realOwner, target, '', { allow_manual_merge: true }, 'PATCH');
    const state = await get(author, stateRoute(draft.index)); assert.equal(state.draft, true); assert.equal(state.legacy_wip, false); assert.equal(state.merge_blocked, true);
    let refusals = 0;
    for (const actor of [realOwner, realReviewer]) for (const doMerge of ['merge', 'squash', 'rebase', 'rebase-merge', 'manually-merged', 'fast-forward-only']) for (const force of [false, true]) for (const merge_when_checks_succeed of [false, true]) {
      const r = await fetch(`${origin}/api/v1/repos/${target.owner}/${target.name}/pulls/${draft.index}/merge`, { method: 'POST', headers: { Authorization: `Bearer ${actor.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ do: doMerge, head_commit_id: state.head_commit_id, merge_commit_id: state.base_commit_id, force_merge: force, merge_when_checks_succeed }) });
      assert.equal(r.status, 405, doMerge); assert.match((await r.json()).message, /Work in progress PRs cannot be merged/); refusals++;
    }
    assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore); evidence.actualDraftMerge405s = refusals;
  });
  await step('author and target writer convert independently; readonly actor and stale/ABA previews never dispatch', async () => {
    const readonly = await get(reader, stateRoute(draft.index)); assert.equal(readonly.can_transition, false);
    const before = requests.filter(r => r.method !== 'GET').length; await post(reader, stateRoute(draft.index) + '/preview', conversion(readonly, false), 422); assert.equal(requests.filter(r => r.method !== 'GET').length, before);
    const initial = await get(author, stateRoute(draft.index)), old = await preview(author, stateRoute(draft.index), conversion(initial, false));
    const ready = await submit(author, stateRoute(draft.index), conversion(initial, false)); assert.equal(ready.draft, false); assert.equal(ready.draft_revision, 1);
    const again = await submit(reviewer, stateRoute(draft.index), conversion(await get(reviewer, stateRoute(draft.index)), true)); assert.equal(again.draft_revision, 2);
    const beforeOld = requests.filter(r => r.method !== 'GET').length; await post(author, stateRoute(draft.index), old, 409); assert.equal(requests.filter(r => r.method !== 'GET').length, beforeOld);
    assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore);
  });
  await step('actual intermediate permission revocation rejects saved conversion before native dispatch', async () => {
    const s = await get(reviewer, stateRoute(draft.index)), saved = await preview(reviewer, stateRoute(draft.index), conversion(s, false));
    await service.setMember(reader, middle, reviewer.user.login, null);
    const before = requests.filter(r => r.method !== 'GET').length; await post(reviewer, stateRoute(draft.index), saved, 404); assert.equal(requests.filter(r => r.method !== 'GET').length, before);
    await service.setMember(reader, middle, reviewer.user.login, 'read');
  });
  await step('actually committed conversion followed by actual ancestor revocation stays UNKNOWN without replay', async () => {
    const route = stateRoute(draft.index), state = await get(author, route), saved = await preview(author, route, conversion(state, false)), before = requests.filter(r => r.method !== 'GET').length;
    afterNextDraftResponse = () => service.setMember(reader, middle, author.user.login, null);
    const r = await post(author, route, saved, 503); assert.equal(r.outcome, 'UNKNOWN'); assert.equal(afterNextDraftResponse, undefined);
    assert.equal(requests.filter(r => r.method !== 'GET').length, before + 1);
    await service.setMember(reader, middle, author.user.login, 'read');
    const reconciled = await get(author, route); assert.equal(reconciled.draft, false); assert.equal(reconciled.draft_revision, state.draft_revision + 1);
    assert.equal(requests.filter(r => r.method !== 'GET').length, before + 1); assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore);
    await submit(reviewer, route, conversion(await get(reviewer, route), true)); evidence.actualPostCommitAncestorRevocationUnknown = true;
  });
  await step('actual committed response loss is UNKNOWN once; native restart and read-only reconciliation preserve draft revision', async () => {
    const s = await get(author, stateRoute(draft.index)), input = conversion(s, false), saved = await preview(author, stateRoute(draft.index), input), before = requests.filter(r => r.method !== 'GET').length;
    loseNextDraftResponse = true; const r = await post(author, stateRoute(draft.index), saved, 503); assert.equal(r.outcome, 'UNKNOWN'); assert.equal(loseNextDraftResponse, false);
    assert.equal(requests.filter(r => r.method !== 'GET').length, before + 1);
    await stop(); await start(owner);
    const persisted = await get(author, stateRoute(draft.index)); assert.equal(persisted.draft, false); assert.equal(persisted.draft_revision, s.draft_revision + 1);
    assert.equal(requests.filter(r => r.method !== 'GET').length, before + 1); assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore); evidence.responseLossRestartReconciled = true;
  });
  await step('fresh fixed-head isolated OAuth approval permits protected native OAuth merge only after explicit ready conversion', async () => {
    await native(realOwner, target, '/branch_protections', { rule_name: 'main', enable_push: false, required_approvals: 1, block_admin_merge_override: true });
    await assert.rejects(() => native(realOwner, target, `/pulls/${draft.index}/merge`, { Do: 'merge', head_commit_id: draft.head_commit_id }), (e: any) => e.upstreamStatus === 405);
    const route = stateRoute(draft.index).replace('/draft-state', '/isolated-review'), c = await get(reviewer, route + '/context');
    const input = { pullRequestId: c.pullRequestId, headRepoId: c.headRepoId, baseBranch: c.baseBranch, headBranch: c.headBranch, baseSha: c.baseSha, headSha: c.headSha, event: 'APPROVED', body: 'Explicit fixed-head approval', comments: [] };
    const p = await post(reviewer, route + '/preview', input), reviewed = await post(reviewer, route, { ...input, expectedRevision: p.revision, confirm: true, nonAtomic: true }, 201); assert.equal(reviewed.commitBound, true);
    await native(realOwner, target, `/pulls/${draft.index}/merge`, { Do: 'merge', head_commit_id: c.headSha });
    assert.equal((await native(realOwner, target, `/pulls/${draft.index}`)).merged, true); assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore); evidence.protectedOAuthMerged = true;
  });
  let secondDraft: any;
  await step('actual atomic-create response loss creates one draft and survives restart without replay or compensation', async () => {
    const realAuthor = oauthActors.get(author.user.id)!;
    await native(realAuthor, sourceRepo, '/branches', { new_branch_name: 'lost-create', old_branch_name: 'main' });
    await native(realAuthor, sourceRepo, '/contents/lost.txt', { branch: 'lost-create', message: 'Synthetic lost-create fixture', content: Buffer.from('explicit second contribution\n').toString('base64') });
    const c = await get(author, creationContext().replace('headBranch=main', 'headBranch=lost-create'));
    const input = { headRepoId: c.headRepoId, baseBranch: c.baseBranch, headBranch: c.headBranch, baseSha: c.baseSha, headSha: c.headSha, title: 'Explicit response-loss draft', body: 'PRIVATE-LOSS-CREATE-BODY', draft: true }, saved = await preview(author, createRoute, input), before = requests.filter(r => r.method !== 'GET').length;
    loseNextDraftResponse = true; const r = await post(author, createRoute, saved, 503); assert.equal(r.outcome, 'UNKNOWN'); assert.equal(loseNextDraftResponse, false);
    assert.equal(requests.filter(r => r.method !== 'GET').length, before + 1);
    await stop(); await start(owner);
    const candidates = (await native(realAuthor, target, '/pulls?state=open')).filter((pr: any) => pr.head.repo.id === sourceRepo.id && pr.head.ref === 'lost-create'); assert.equal(candidates.length, 1);
    secondDraft = await get(author, stateRoute(candidates[0].number)); assert.equal(secondDraft.draft, true); assert.equal(secondDraft.draft_revision, 0);
    assert.equal(requests.filter(r => r.method !== 'GET').length, before + 1); evidence.createLossRestartReconciled = true;
  });
  await step('two real OAuth contenders commit only one same-version conversion', async () => {
    const route = stateRoute(secondDraft.index), authorState = await get(author, route), reviewerState = await get(reviewer, route);
    const authorSaved = await preview(author, route, conversion(authorState, false)), reviewerSaved = await preview(reviewer, route, conversion(reviewerState, false));
    const compete = async (who: Identity, saved: unknown) => { const s = sessions.get(who.user.id)!, r = await s.page.request.post(portalOrigin + route, { headers: s.headers, data: saved, timeout: 90000 }); return { status: r.status(), data: await r.json() }; };
    const results = await Promise.all([compete(author, authorSaved), compete(reviewer, reviewerSaved)]);
    assert.equal(results.filter(r => r.status === 200).length, 1); assert.ok(results.every(r => [200, 409, 503].includes(r.status)));
    for (const r of results) if (r.status === 503) assert.equal(r.data.outcome, 'UNKNOWN');
    const end = await get(author, route); assert.equal(end.draft, false); assert.equal(end.draft_revision, 1); evidence.oauthContenderStatuses = results.map(r => r.status);
    assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore);
  });
  await step('actual published merge with failed receipt retains intent and forbids draft conversion through restart', async () => {
    const state = await get(reviewer, stateRoute(secondDraft.index)), route = stateRoute(secondDraft.index).replace('/draft-state', '/isolated-review'), c = await get(reviewer, route + '/context');
    const input = { pullRequestId: c.pullRequestId, headRepoId: c.headRepoId, baseBranch: c.baseBranch, headBranch: c.headBranch, baseSha: c.baseSha, headSha: c.headSha, event: 'APPROVED', body: 'Explicit second fixed-head approval', comments: [] };
    const p = await post(reviewer, route + '/preview', input); await post(reviewer, route, { ...input, expectedRevision: p.revision, confirm: true, nonAtomic: true }, 201);
    await until('second ready PR', async () => (await native(realOwner, target, `/pulls/${secondDraft.index}`)).mergeable === true);
    sql(db => db.exec(`CREATE TRIGGER fail_draft_merge_receipt BEFORE UPDATE OF has_merged ON pull_request WHEN NEW.has_merged=1 AND NEW.id=${state.selection.pull_request_id} BEGIN SELECT RAISE(ABORT, 'synthetic draft acceptance receipt failure'); END`), true);
    const r = await fetch(`${origin}/api/v1/repos/${target.owner}/${target.name}/pulls/${secondDraft.index}/merge`, { method: 'POST', headers: { Authorization: `Bearer ${realOwner.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ do: 'merge', head_commit_id: state.head_commit_id }) });
    assert.equal(r.status, 500); await r.body?.cancel();
    const published = (await native(realOwner, target, '/branches/main')).commit.id; assert.notEqual(published, state.base_commit_id);
    const before = requests.filter(r => r.method !== 'GET').length, uncertain = await get(reviewer, stateRoute(secondDraft.index));
    assert.equal(uncertain.merge_intent_pending, true); assert.equal(uncertain.can_transition, false); assert.equal(uncertain.draft_revision, state.draft_revision);
    await post(reviewer, stateRoute(secondDraft.index) + '/preview', conversion(uncertain, true), 422);
    await stop(); await start(owner);
    const restarted = await get(reviewer, stateRoute(secondDraft.index)); assert.equal(restarted.merge_intent_pending, true); assert.equal(restarted.draft_revision, state.draft_revision);
    await post(reviewer, stateRoute(secondDraft.index) + '/preview', conversion(restarted, true), 422); assert.equal(requests.filter(r => r.method !== 'GET').length, before);
    await stop(); sql(db => db.exec('DROP TRIGGER fail_draft_merge_receipt'), true); await start(owner);
    await until('startup merge receipt recovery', async () => (await native(realOwner, target, `/pulls/${secondDraft.index}`)).merged === true);
    assert.equal((await native(realOwner, target, '/branches/main')).commit.id, published);
    const recovered = await get(reviewer, stateRoute(secondDraft.index)); assert.equal(recovered.has_merged, true); assert.equal(recovered.draft, false); assert.equal(recovered.draft_revision, state.draft_revision);
    assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore); evidence.actualMergeIntentRestartRecoveredWithoutReplay = true;
  });
  await step('metadata-only portal audit and exact mutation allowlist exclude hidden PENDING and legacy draft writes', async () => {
    const db = new DatabaseSync(path.join(work, 'portal-security.sqlite'), { readOnly: true });
    try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'native-pr-draft.%'").all(); assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|Bearer|access_token/); evidence.auditEvents = rows.length; } finally { db.close(); }
    assert.ok(requests.filter(r => r.method !== 'GET').every(r => r.method === 'POST' && /\/(?:pulls\/drafts|pulls\/\d+\/(?:draft-state|reviews\/isolated))$/.test(r.path)));
    await post(author, '/auth/logout', {}); await get(author, stateRoute(draft.index), 401);
    assert.equal(digest(JSON.stringify(hiddenRows())), hiddenBefore); evidence.hiddenPendingUnchangedSha256 = hiddenBefore;
  });
  for (const c of contexts) await c.close(); contexts.length = 0; await browser.close(); browser = undefined; await app.close(); app = undefined;
  adjacent.push(await verifyIsolatedReviewPortal(adapter, service, owner, author, reviewer, reader, outsider, passwords, work));
  adjacent.push(await verifyForkLifecyclePortal(adapter, service, owner, author, reviewer, passwords, work));
  adjacent.push(await verifyForkReadLineagePortal(adapter, service, owner, author, reviewer, reader, passwords, work));
  adjacent.push(await verifyForkFeedbackLineagePortal(adapter, service, owner, author, reviewer, reader, outsider, passwords, work));
  adjacent.push(await verifyForkMergeLineagePortal(adapter, service, owner, author, reviewer, reader, outsider, passwords, work));
  completed = true;
} finally {
  for (const c of contexts) await c.close(); await browser?.close(); await app?.close(); await stop(); save();
  console.log('Receipt: ' + path.join(work, 'receipt.json'));
}
