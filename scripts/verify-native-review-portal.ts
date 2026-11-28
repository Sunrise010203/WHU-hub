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
import { verifyNativeReviewPublication } from './verify-native-review-publication';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), source = path.join(root, '.runtime/native-gitea-source/829b49c1ae96');
const nativeCommit = 'cc923bbb55d63489c850cd31a930add2cbfd1a57', binarySha256 = 'd20486a234c29459721ef8f7cfbb818204cac027119681e79db53e02ae43ff63';
const exe = path.join(root, '.runtime/native-gitea-extensions/r01-thread-context/gitea-thread-context.exe');
const digest = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
assert.equal(digest(readFileSync(exe)), binarySha256);
for (const [args, expected] of [[['rev-parse', 'HEAD'], nativeCommit], [['status', '--porcelain'], '']] as const) {
  const r = spawnSync('git', ['-C', source, ...args], { encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0); assert.equal(r.stdout.trim(), expected);
}
const port = Number(process.env.NATIVE_REVIEW_TEST_PORT || 4695), portalPort = Number(process.env.NATIVE_REVIEW_PORTAL_TEST_PORT || 4495);
for (const p of [port, portalPort]) assert.ok(Number.isInteger(p) && p >= 1024 && p <= 65535); assert.notEqual(port, portalPort);
const listening = (p: number) => new Promise<boolean>(resolve => { const s = net.connect(p, '127.0.0.1'); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); });
for (const p of [port, portalPort]) assert.equal(await listening(p), false, 'Occupied test port; existing process untouched');
const work = path.join(root, '.runtime', `native-review-portal-${Date.now()}-${randomBytes(4).toString('hex')}`); mkdirSync(work); console.log('Disposable artifacts: ' + work);
const origin = `http://127.0.0.1:${port}`, portalOrigin = `http://127.0.0.1:${portalPort}`, ini = path.join(work, 'app.ini'), unix = (v: string) => v.replaceAll('\\', '/');
const git = spawnSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/)[0]; assert.ok(existsSync(git));
const childEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GITEA|GIT_)/i.test(key))), PATH: `${path.resolve(path.dirname(git), '../bin')};${process.env.PATH}`, GIT_TERMINAL_PROMPT: '0' };
writeFileSync(ini, `APP_NAME = Disposable native thread portal\nRUN_MODE = prod\nWORK_PATH = ${unix(work)}\n[database]\nDB_TYPE = sqlite3\nPATH = ${unix(path.join(work, 'data/gitea.db'))}\n[repository]\nROOT = ${unix(path.join(work, 'repositories'))}\nDEFAULT_PRIVATE = private\nSCRIPT_TYPE = sh\n[server]\nHTTP_ADDR = 127.0.0.1\nHTTP_PORT = ${port}\nROOT_URL = ${origin}/\nAPP_DATA_PATH = ${unix(path.join(work, 'data'))}\nSTATIC_ROOT_PATH = ${unix(source)}\nDISABLE_SSH = true\nSSH_ROOT_PATH = ${unix(path.join(work, 'ssh'))}\nSSH_CREATE_AUTHORIZED_KEYS_FILE = false\nOFFLINE_MODE = true\n[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${randomBytes(32).toString('hex')}\nINTERNAL_TOKEN = ${randomBytes(32).toString('hex')}\n[service]\nDISABLE_REGISTRATION = true\nREQUIRE_SIGNIN_VIEW = true\n[actions]\nENABLED = false\n[git]\nPATH = ${unix(git)}\n[log]\nMODE = console\nLEVEL = Warn\n`, { mode: 0o600 });
const common = ['--work-path', work, '--config', ini];
const cli = (args: string[]) => { const r = spawnSync(exe, [...args, ...common], { cwd: work, env: childEnv, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, 'Disposable CLI failed; credentials withheld'); return r.stdout.trim(); };
const sql = <T>(run: (db: DatabaseSync) => T, writable = false) => { const db = new DatabaseSync(path.join(work, 'data/gitea.db'), { readOnly: !writable }); try { db.exec('PRAGMA busy_timeout=5000'); return run(db); } finally { db.close(); } };
const checks: string[] = [], processes: Array<{ pid?: number; stopped?: boolean }> = [], requests: Array<{ path: string; method: string; status: number | null }> = [];
const evidence: Record<string, unknown> = {}, adjacent: string[] = [];
let child: ChildProcess | undefined, browser: Browser | undefined, app: Awaited<ReturnType<typeof createApp>> | undefined, completed = false, realOAuth = false;
let loseNextSuggestionResponse = false;
const contexts: BrowserContext[] = [];
const save = () => writeFileSync(path.join(work, 'receipt.json'), JSON.stringify({ completed, nativeCommit, binarySha256, verifierSha256: digest(readFileSync(fileURLToPath(import.meta.url))), realOAuth, standaloneServer: processes.length > 0, scopes: OAUTH_SCOPES, checks, adjacent, evidence, processes, requests, productionEnabled: false, workspaceMainPushed: false, workspaceMainMerged: false, fullR01_3: false }, null, 2));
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
    const login = 'native-' + name, password = randomBytes(24).toString('base64url') + 'Aa1!'; passwords.set(login, password);
    cli(['admin', 'user', 'create', '--username', login, '--password', password, '--email', login + '@example.invalid', '--must-change-password=false']);
    const accessToken = cli(['admin', 'user', 'generate-access-token', '--username', login, '--token-name', 'disposable-provisioning', '--scopes', OAUTH_SCOPES.join(','), '--raw']).split(/\r?\n/).at(-1)!;
    return { user: { id: 0, login, name: login }, accessToken, oauthScopes: [...OAUTH_SCOPES] } satisfies Identity;
  });
  const [owner, author, reviewer, reader, outsider] = actors; await start(owner);
  for (const who of actors) { who.user = await adapter.currentUser(who); assert.equal((await adapter.request<any>('/api/v1/user', who)).data.is_admin, false); }
  const target = await service.create(owner, { name: 'native-thread-root', description: 'Synthetic native thread acceptance', visibility: 'private' });
  for (const who of [author, reader]) await service.setMember(owner, target, who.user.login, 'read'); await service.setMember(owner, target, reviewer.user.login, 'write');
  const fork = async (who: Identity, r: Repository, name: string) => { const accepted = await native(who, r, '/forks', { name }); let value = await adapter.repo(who, accepted.id); await until('Fork ready', async () => { value = await adapter.repo(who, accepted.id); return !value.empty; }); return value; };
  const middle = await fork(reader, target, 'native-thread-middle'); for (const who of [author, owner, reviewer]) await service.setMember(reader, middle, who.user.login, 'read');
  const sourceRepo = await fork(author, middle, 'native-thread-source'); for (const who of [owner, reader, reviewer]) await service.setMember(author, sourceRepo, who.user.login, 'read');
  await native(author, sourceRepo, '/contents/review.txt', { branch: 'main', message: 'Synthetic native thread content', content: Buffer.from('one\r\ntwo\r\nthree\n').toString('base64') });
  const pull = await native(author, target, '/pulls', { title: 'Native threaded contribution', base: 'main', head: `${sourceRepo.owner}:main` });
  await until('PR ready', async () => (await native(owner, target, `/pulls/${pull.number}`)).mergeable === true);
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Native thread portal acceptance', confidential_client: true, redirect_uris: [portalOrigin + '/auth/callback'] }) })).data;
  app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: portalOrigin, GITEA_URL: origin, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_NATIVE_REVIEW_THREADS_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'portal-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'portal-campus.sqlite') }, fetch: async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET', request = { path, method, status: null as number | null };
    if (path.startsWith('/api/v1/repos/')) requests.push(request);
    const response = await fetch(url, init); request.status = response.status;
    if (loseNextSuggestionResponse && method === 'POST' && path.endsWith('/apply') && response.status === 200) {
      loseNextSuggestionResponse = false; await response.body?.cancel(); evidence.actualNative200SuggestionResponseLost = true; throw Error('Synthetic transport loss after actual native200');
    }
    return response;
  }, staticRoot: false });
  await app.listen({ host: '127.0.0.1', port: portalPort }); browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (who: Identity) => {
    const context = await browser!.newContext(), page = await context.newPage(); contexts.push(context);
    const start = await page.request.get(portalOrigin + '/auth/login', { maxRedirects: 0 }), url = new URL(start.headers().location); assert.deepEqual(url.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(portalOrigin + '/auth/callback?')); await page.goto(url.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(who.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(who.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(portalOrigin + '/');
    const me = await (await page.request.get(portalOrigin + '/api/portal/v1/me')).json(); assert.equal(me.user.id, who.user.id);
    return { page, headers: { Origin: portalOrigin, 'X-CSRF-Token': me.csrfToken } };
  };
  const sessions = new Map<number, Awaited<ReturnType<typeof login>>>();
  await step('five non-admin actors authenticate with real exact four-scope OAuth', async () => { for (const who of actors) sessions.set(who.user.id, await login(who)); evidence.oauthActorIds = [...sessions.keys()]; realOAuth = true; });
  const route = `/api/portal/v1/repos/${target.id}/pulls/${pull.number}/review-threads`;
  const get = async (who: Identity, suffix = '', expected = 200) => { const r = await sessions.get(who.user.id)!.page.request.get(portalOrigin + route + suffix); assert.equal(r.status(), expected, (await r.text()).slice(0, 400)); return r.json(); };
  const post = async (who: Identity, suffix: string, input: unknown, expected = 200) => { const s = sessions.get(who.user.id)!, r = await s.page.request.post(portalOrigin + route + suffix, { headers: s.headers, data: input, timeout: 90000 }); assert.equal(r.status(), expected, (await r.text()).slice(0, 400)); return r.json(); };
  const submit = async (who: Identity, suffix: string, input: unknown, expected = 200) => { const p = await post(who, suffix + '/preview', input); return post(who, suffix, { input, expectedPreview: p.revision, confirm: true, nonAtomic: true }, expected); };
  await step('fresh client initializes native identity and exact heads only through authorized portal context', async () => {
    const before = requests.filter(r => r.method !== 'GET').length, c = await get(reviewer, '/context');
    assert.equal(c.selection.pull_request_id, pull.id); assert.equal(c.selection.base_repo_id, target.id); assert.equal(c.selection.head_repo_id, sourceRepo.id);
    assert.equal(c.commit_id, pull.head.sha); assert.equal(c.base_commit_id, pull.base.sha);
    assert.deepEqual(Object.keys(c).sort(), ['selection', 'commit_id', 'base_commit_id', 'number', 'state', 'merged', 'capability', 'suggestionsCapability', 'nonAtomic'].sort());
    await get(outsider, '/context', 404); await get(reviewer, '/context?force=true', 400); assert.equal(requests.filter(r => r.method !== 'GET').length, before);
    evidence.portalOnlyBootstrap = true;
  });
  const createInput = async () => {
    const c = await get(reviewer, '/context');
    return { selection: c.selection, event: 'COMMENT', body: 'Synthetic explicit review', commit_id: c.commit_id, base_commit_id: c.base_commit_id, threads: [{ path: 'review.txt', side: 'new', start_line: 1, end_line: 2, body: 'Synthetic multiline root' }, { path: 'README.md', side: 'old', start_line: 1, end_line: 1, body: 'Synthetic old-side root' }] };
  };
  let threadId = 0, suggestionId = 0, intentId = 0;
  await step('indirect Fork old/new multiline roots, ID pages, nested reply, edit, redaction and resolve loop', async () => {
    const created = await submit(reviewer, '', await createInput(), 201); assert.equal(created.threads.length, 2); threadId = created.threads[0].id;
    for (const action of ['REPLY', 'EDIT', 'RESOLVE', 'UNRESOLVE', 'DELETE']) {
      const snap = await get(reviewer, `/${threadId}`), comment = snap.comments[0];
      await submit(reviewer, `/${threadId}`, { selection: snap.thread.selection, expected_revision: snap.thread.revision, action, ...(['REPLY', 'EDIT'].includes(action) ? { body: 'Synthetic changed text' } : {}), ...(action === 'REPLY' ? { parent_id: comment.id } : ['EDIT', 'DELETE'].includes(action) ? { comment_id: comment.id } : {}) });
    }
    const first = await get(reader, `/${threadId}?limit=1`); assert.equal(first.comments[0].deleted, true); assert.equal(first.comments[0].body, ''); assert.equal(first.has_more, true);
    const next = await get(reader, `/${threadId}?after_id=${first.comments[0].id}&expected_revision=${first.thread.revision}&limit=1`); assert.equal(next.comments[0].parent_id, first.comments[0].id);
    await get(outsider, `/${threadId}`, 404);
  });
  const bind = (snap: any) => ({ selection: snap.thread.selection, expected_revision: snap.thread.revision, review_id: snap.thread.review_id, comment_id: snap.comments[0].id, content_version: snap.comments[0].content_version, commit_id: snap.thread.commit_id, blob_id: snap.thread.blob_id, start_line: snap.thread.start_line, end_line: snap.thread.end_line });
  await step('structured suggestion preview and exact-head publication use current source write, not PR write', async () => {
    const created = await submit(reviewer, '', await createInput(), 201); threadId = created.threads[0].id;
    const snap = await get(reviewer, `/${threadId}`), made = await submit(reviewer, `/${threadId}/suggestions`, { binding: bind(snap), replacement: 'replacement\n' }, 201); suggestionId = made.id;
    const current = await get(reviewer, `/${threadId}`); await post(reviewer, `/${threadId}/suggestions/${suggestionId}/apply/preview`, { binding: bind(current) }, 403);
    await service.setMember(author, sourceRepo, reviewer.user.login, 'write');
  });
  await step('real native push with failed terminal DB receipt stays publishing and is discovered read-only', async () => {
    sql(db => db.exec("CREATE TRIGGER fail_native_receipt BEFORE UPDATE OF state ON review_suggestion_intent WHEN NEW.state='APPLIED' BEGIN SELECT RAISE(ABORT, 'synthetic receipt outage'); END"), true);
    const snap = await get(reviewer, `/${threadId}`), before = requests.filter(r => r.method !== 'GET').length;
    const unknown = await submit(reviewer, `/${threadId}/suggestions/${suggestionId}/apply`, { binding: bind(snap) }, 503); assert.equal(unknown.outcome, 'UNKNOWN');
    const found = await get(reader, `/${threadId}/suggestions/${suggestionId}`); assert.equal(found.intent.state, 'PUBLISHING'); intentId = found.intent.id;
    assert.equal(requests.filter(r => r.method !== 'GET').length, before + 1); assert.doesNotMatch(JSON.stringify(found), /token|tree_id|blob_id/);
    const actual = await native(author, sourceRepo, '/branches/main'); assert.equal(actual.commit.id, found.intent.new_head); assert.notEqual(actual.commit.id, found.intent.old_head); evidence.publishedHead = actual.commit.id; evidence.intentId = intentId;
  });
  await step('standalone process restart preserves intent; closed/archived reader proof-only recovery moves no refs', async () => {
    await stop(); sql(db => db.exec('DROP TRIGGER fail_native_receipt'), true); await start(owner);
    await service.setMember(author, sourceRepo, reviewer.user.login, 'read'); await native(owner, target, `/pulls/${pull.number}`, { state: 'closed' }, 'PATCH');
    await native(author, sourceRepo, '', { archived: true }, 'PATCH'); await native(owner, target, '', { archived: true }, 'PATCH');
    const before = sql(db => db.prepare('SELECT * FROM review_suggestion_intent WHERE id=?').get(intentId)); assert.equal((before as any).state, 'PUBLISHING');
    const headBefore = (await native(author, sourceRepo, '/branches/main')).commit.id;
    const got = await get(reader, `/${threadId}/suggestion-intents/${intentId}`); assert.equal(got.state, 'PUBLISHING');
    const historical = await get(reader, '/context'); assert.equal(historical.state, 'closed'); assert.equal(historical.commit_id, headBefore);
    const receipt = await submit(reader, `/${threadId}/suggestion-intents/${intentId}/recover`, {}); assert.equal(receipt.state, 'APPLIED'); assert.equal(receipt.new_head, headBefore);
    assert.equal((await native(author, sourceRepo, '/branches/main')).commit.id, headBefore); assert.equal((await get(reader, `/${threadId}`)).thread.outdated, true);
    assert.equal(requests.filter(r => r.path.endsWith('/apply') && r.method === 'POST').length, 1); evidence.recoveryReaderId = reader.user.id;
  });
  adjacent.push(await verifyNativeReviewPublication({ adapter, service, owner, author, reviewer, reader, work, sessions, requests, loseNextResponse: () => { loseNextSuggestionResponse = true; } }));
  assert.equal(loseNextSuggestionResponse, false);
  await step('metadata-only audit and mutation allowlist; GET never recovers', async () => {
    const db = new DatabaseSync(path.join(work, 'portal-security.sqlite'), { readOnly: true });
    try { const rows = db.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'native-review.%'").all(); assert.doesNotMatch(JSON.stringify(rows), /Synthetic|replacement|Bearer|access_token|ownership/); evidence.auditEvents = rows.length; } finally { db.close(); }
    assert.ok(requests.filter(r => r.method !== 'GET').every(r => r.method === 'POST' && /\/review-threads(?:\/\d+(?:\/suggestions(?:\/\d+\/apply)?|\/suggestion-intents\/\d+\/recover)?)?$/.test(r.path)));
  });
  for (const context of contexts) await context.close(); contexts.length = 0; await browser.close(); browser = undefined; await app.close(); app = undefined;
  // Separate existing v2 acceptance, still using this exact clean native binary.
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
