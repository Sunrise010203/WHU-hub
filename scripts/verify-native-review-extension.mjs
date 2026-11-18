// Disposable native prerequisite; never reads existing credentials or business databases.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, '.runtime/native-gitea-source/829b49c1ae96');
const exe = path.join(root, '.runtime/native-gitea-extensions/r01-review-selection/gitea-review-selection.exe');
const revision = '8d48362f15f29ffc351961a1efa377e220ecc536';
const digest = 'fda1481627871aee1726efd9de1684b9f1c9e7630d528ac9a2db34e567064bc5';
const verifierSha256 = createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex');
assert.equal(createHash('sha256').update(readFileSync(exe)).digest('hex'), digest);
const sourceGit = (...args) => spawnSync('git', ['-C', source, ...args], { encoding: 'utf8', windowsHide: true });
assert.equal(sourceGit('rev-parse', 'HEAD').stdout.trim(), revision);
assert.equal(sourceGit('status', '--porcelain').stdout.trim(), '');
const port = Number(process.env.ISOLATED_REVIEW_PORT || 4683), origin = `http://127.0.0.1:${port}`;
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
const listening = () => new Promise(resolve => {
  const socket = net.connect(port, '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
assert.equal(await listening(), false, 'Occupied port; existing service left untouched');
const work = path.join(root, '.runtime', `native-review-standalone-${Date.now()}-${randomBytes(4).toString('hex')}`);
mkdirSync(work);
console.log('Disposable artifacts: ' + work);
const git = spawnSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/)[0];
assert.ok(existsSync(git));
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GITEA|GIT_)/i.test(key)));
const childEnv = { ...cleanEnv, PATH: `${path.resolve(path.dirname(git), '../bin')};${process.env.PATH}`, GIT_TERMINAL_PROMPT: '0' };
const ini = path.join(work, 'app.ini'), unix = value => value.replaceAll('\\', '/');
writeFileSync(ini, `APP_NAME = Disposable native review extension\nRUN_MODE = prod\nWORK_PATH = ${unix(work)}\n[database]\nDB_TYPE = sqlite3\nPATH = ${unix(path.join(work, 'data/gitea.db'))}\n[repository]\nROOT = ${unix(path.join(work, 'repositories'))}\nDEFAULT_PRIVATE = private\nSCRIPT_TYPE = sh\n[server]\nHTTP_ADDR = 127.0.0.1\nHTTP_PORT = ${port}\nROOT_URL = ${origin}/\nAPP_DATA_PATH = ${unix(path.join(work, 'data'))}\nSTATIC_ROOT_PATH = ${unix(source)}\nDISABLE_SSH = true\nSSH_ROOT_PATH = ${unix(path.join(work, 'ssh'))}\nSSH_CREATE_AUTHORIZED_KEYS_FILE = false\nOFFLINE_MODE = true\n[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${randomBytes(32).toString('hex')}\nINTERNAL_TOKEN = ${randomBytes(32).toString('hex')}\n[service]\nDISABLE_REGISTRATION = true\nREQUIRE_SIGNIN_VIEW = true\n[actions]\nENABLED = false\n[git]\nPATH = ${unix(git)}\n[log]\nMODE = console\nLEVEL = Info\n`, { mode: 0o600 });
const common = ['--work-path', work, '--config', ini];
const cli = args => {
  const result = spawnSync(exe, [...args, ...common], { cwd: work, env: childEnv, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, `Disposable CLI ${args.slice(0, 3).join(' ')} failed; credentials not printed`);
  return result.stdout.trim();
};
const report = { revision, verifierSha256, binarySha256: digest, port, work, checks: [], requests: [], processes: [], completed: false, realPortalOAuth: false, fullR01_2: false };
const save = () => writeFileSync(path.join(work, 'receipt.json'), JSON.stringify(report, null, 2));
let child, stage = 0;
async function request(actor, route, method = 'GET', body, expected = 200) {
  const response = await fetch(origin + '/api/v1' + route, {
    method, headers: { Authorization: 'Bearer ' + actor.token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'manual', signal: AbortSignal.timeout(30000),
  });
  const bytes = await response.arrayBuffer();
  assert.ok(bytes.byteLength < 4 * 1024 * 1024);
  report.requests.push({ route, method, status: response.status, bytes: bytes.byteLength });
  assert.ok([expected].flat().includes(response.status), `${method} ${route}: expected ${expected}, received ${response.status}`);
  return bytes.byteLength ? JSON.parse(Buffer.from(bytes).toString('utf8')) : undefined;
}
async function until(label, check) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('Timed out: ' + label);
}
async function start(actor) {
  assert.equal(await listening(), false);
  const fd = openSync(path.join(work, `native-process-${++stage}.log`), 'wx');
  child = spawn(exe, ['web', ...common], { cwd: work, env: childEnv, stdio: ['ignore', fd, fd], windowsHide: true });
  closeSync(fd);
  child.on('error', error => { report.processError = error.message; });
  report.processes.push({ pid: child.pid, stage });
  await until('native readiness', async () => {
    assert.equal(child.exitCode, null, 'Native server exited; inspect disposable process log');
    try { return (await request(actor, '/user')).login === actor.login; } catch { return false; }
  });
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  assert.equal(child.kill(), true);
  const [exitCode, signal] = await exited;
  await until('native stopped', async () => !await listening());
  report.processes.at(-1).stopped = true;
  report.processes.at(-1).termination = { exitCode, signal, mode: 'explicit process termination, not graceful shutdown' };
}
function sql(run, writable = false) {
  const db = new DatabaseSync(path.join(work, 'data/gitea.db'), { readOnly: !writable });
  try { db.exec('PRAGMA busy_timeout=5000'); return run(db); } finally { db.close(); }
}
async function check(label, run) { await run(); report.checks.push(label); save(); console.log('PASS ' + label); }
try {
  cli(['migrate']);
  const actors = ['owner', 'author', 'reviewer', 'outsider'].map(name => {
    const login = 'review-' + name;
    cli(['admin', 'user', 'create', '--username', login, '--password', randomBytes(24).toString('base64url') + 'Aa1!', '--email', login + '@example.invalid', '--must-change-password=false']);
    const token = cli(['admin', 'user', 'generate-access-token', '--username', login, '--token-name', 'disposable-review', '--scopes', 'write:user,write:repository,write:issue,read:organization', '--raw']).split(/\r?\n/).at(-1);
    return { login, token };
  });
  const [owner, author, reviewer, outsider] = actors;
  await start(owner);
  for (const actor of actors) { const user = await request(actor, '/user'); actor.id = user.id; assert.equal(user.is_admin, false); }
  assert.match((await request(owner, '/version')).version, /^28\.2\.0\+r01-review-selection/);
  const target = await request(owner, '/user/repos', 'POST', { name: 'synthetic-target', private: true, auto_init: true, default_branch: 'main' }, 201);
  const repo = `/repos/${owner.login}/${target.name}`;
  const member = (login, permission, method = 'PUT') => request(owner, `${repo}/collaborators/${login}`, method, permission ? { permission } : undefined, 204);
  await member(author.login, 'read'); await member(reviewer.login, 'write');
  const fork = await request(author, repo + '/forks', 'POST', { name: 'synthetic-source' }, 202);
  const sourceRepo = `/repos/${author.login}/${fork.name}`;
  await until('fork initialization', async () => !(await request(author, sourceRepo)).empty);
  for (const actor of [owner, reviewer]) await request(author, `${sourceRepo}/collaborators/${actor.login}`, 'PUT', { permission: 'read' }, 204);
  await request(author, sourceRepo + '/contents/review.txt', 'POST', { branch: 'main', message: 'Synthetic review fixture', content: Buffer.from('selected line\nsecond line\n').toString('base64') }, 201);
  const pull = await request(author, repo + '/pulls', 'POST', { title: 'Synthetic isolated review', base: 'main', head: `${author.login}:main` }, 201);
  const pr = `${repo}/pulls/${pull.number}`, isolated = pr + '/reviews/isolated';
  let current = await request(reviewer, pr);
  const payload = p => ({ event: 'APPROVED', body: 'Only explicitly selected review', commit_id: p.head.sha, base_commit_id: p.base.sha, selection: { pull_request_id: p.id, base_repo_id: p.base.repo_id, head_repo_id: p.head.repo_id, base_branch: p.base.ref, head_branch: p.head.ref }, comments: [{ path: 'review.txt', new_position: 1, old_position: 0, body: 'Only explicitly selected line' }] });
  const hidden = await request(reviewer, pr + '/reviews', 'POST', { event: 'PENDING', commit_id: current.head.sha, body: 'SYNTHETIC-HIDDEN-BODY', comments: [{ path: 'review.txt', new_position: 2, old_position: 0, body: 'SYNTHETIC-HIDDEN-LINE' }] }, 200);
  const hiddenRows = () => sql(db => ({ review: db.prepare('SELECT * FROM review WHERE id=?').get(hidden.id), lines: db.prepare('SELECT * FROM comment WHERE review_id=? ORDER BY id').all(hidden.id) }));
  const hiddenBefore = hiddenRows();
  assert.equal(hidden.state, 'PENDING'); assert.equal(hidden.comments_count, 1);
  assert.equal(hiddenBefore.lines.filter(row => row.tree_path === 'review.txt' && row.content === 'SYNTHETIC-HIDDEN-LINE').length, 1);
  const rowHash = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  report.hiddenDraft = { reviewId: hidden.id, beforeSha256: rowHash(hiddenBefore), unchangedAssertions: 0 };
  const storedPull = () => sql(db => db.prepare('SELECT * FROM pull_request WHERE id=?').get(pull.id));
  const issueId = storedPull().issue_id;
  report.rejectedWriteCountScope = 'all issue reviews; code/review comments (types 21/22) or any review-associated comment; excludes asynchronous pull-push timeline events';
  const counts = () => sql(db => [db.prepare('SELECT count(*) AS n FROM review WHERE issue_id=?').get(issueId).n, db.prepare('SELECT count(*) AS n FROM comment WHERE issue_id=? AND (type IN (21,22) OR review_id>0)').get(issueId).n]);
  const unchangedHidden = () => {
    const after = hiddenRows(); assert.deepEqual(after, hiddenBefore);
    report.hiddenDraft.afterSha256 = rowHash(after); report.hiddenDraft.unchangedAssertions++;
  };
  await check('v2 capability, strict payload rejection and unchanged hidden draft', async () => {
    assert.equal((await request(reviewer, isolated)).capability, 'isolated-review-v2');
    const before = counts(), valid = payload(current), { selection, ...legacy } = valid;
    await request(reviewer, isolated, 'POST', legacy, 400);
    await request(reviewer, isolated, 'POST', { ...valid, selection: { ...selection, publish_pending: true } }, 400);
    await request(reviewer, isolated, 'POST', { ...valid, selection: { ...selection, pull_request_id: selection.pull_request_id + 999 } }, 409);
    await request(author, isolated, 'POST', valid, 400);
    await request(outsider, isolated, 'POST', valid, 404);
    assert.deepEqual(counts(), before); unchangedHidden();
  });
  await check('public same-SHA retarget rejects stale selection, fresh explicit submission succeeds', async () => {
    const stale = payload(current);
    await request(owner, repo + '/branches', 'POST', { new_branch_name: 'alternate', old_ref_name: current.base.sha }, 201);
    await request(owner, pr, 'PATCH', { base: 'alternate' }, 201);
    current = await request(reviewer, pr);
    assert.equal(current.base.sha, stale.base_commit_id); assert.equal(current.head.sha, stale.commit_id);
    assert.equal(current.base.ref, 'alternate');
    report.retarget = { viaPublicApi: true, before: stale.selection, after: payload(current).selection, unchangedBaseSha: current.base.sha, unchangedHeadSha: current.head.sha, parallelRequestClaimed: false };
    const before = counts();
    await request(reviewer, isolated, 'POST', stale, 409);
    assert.deepEqual(counts(), before);
    const accepted = await request(reviewer, isolated, 'POST', payload(current), 201);
    assert.notEqual(accepted.id, hidden.id); assert.equal(accepted.commit_id, current.head.sha);
    assert.equal(accepted.commit_bound, true); assert.equal(accepted.official, true); unchangedHidden();
  });
  await check('committed private-source revocation rejects submission without residual writes', async () => {
    const before = counts();
    await request(author, `${sourceRepo}/collaborators/${reviewer.login}`, 'DELETE', undefined, 204);
    await request(reviewer, isolated, 'POST', payload(current), 403);
    assert.deepEqual(counts(), before); unchangedHidden();
    await request(author, `${sourceRepo}/collaborators/${reviewer.login}`, 'PUT', { permission: 'read' }, 204);
  });
  await request(owner, repo + '/branch_protections', 'POST', { rule_name: 'alternate', enable_push: false, required_approvals: 1, block_admin_merge_override: true }, 201);
  const gitEnv = { ...childEnv, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from(author.login + ':' + author.token).toString('base64'), GIT_AUTHOR_NAME: 'Synthetic fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Synthetic fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' };
  const local = path.join(work, 'synthetic.git');
  function runGit(args, input, bare = true) {
    const result = spawnSync(git, [...(bare ? ['--git-dir', local] : []), ...args], { cwd: work, env: gitEnv, encoding: 'utf8', input, windowsHide: true });
    assert.equal(result.status, 0, 'Synthetic Git command failed: ' + args[0]); return result.stdout.trim();
  }
  await check('same-tree new head cannot reuse old approval or stale review payload', async () => {
    const old = payload(current);
    runGit(['init', '--bare', local], undefined, false);
    const remote = origin + `/${author.login}/${fork.name}.git`;
    runGit(['fetch', '--quiet', remote, 'refs/heads/main']);
    const tree = runGit(['rev-parse', old.commit_id + '^{tree}']);
    const next = runGit(['commit-tree', tree, '-p', old.commit_id], 'Synthetic same-tree head\n');
    assert.notEqual(next, old.commit_id); assert.equal(runGit(['rev-parse', next + '^{tree}']), tree);
    runGit(['push', '--porcelain', '--force-with-lease=refs/heads/main:' + old.commit_id, remote, next + ':refs/heads/main']);
    await until('new head and conflict check', async () => { current = await request(reviewer, pr); return current.head.sha === next && current.mergeable === true; });
    const before = counts();
    await request(reviewer, isolated, 'POST', old, 409);
    await request(owner, pr + '/merge', 'POST', { Do: 'merge', head_commit_id: next }, 405);
    assert.equal((await request(owner, repo + '/branches/alternate')).commit.id, old.base_commit_id);
    assert.deepEqual(counts(), before); unchangedHidden();
    const approved = await request(reviewer, isolated, 'POST', payload(current), 201);
    assert.equal(approved.commit_id, next); assert.equal(approved.commit_bound, true); assert.equal(approved.official, true);
    await until('native conflict checker ready after approval', async () => {
      const ready = await request(owner, pr);
      return ready.head.sha === next && ready.mergeable === true && storedPull().status === 2;
    });
  });
  await check('actual protected push survives finalization failure and real process restart', async () => {
    const base = current.base.sha, head = current.head.sha;
    sql(db => db.exec(`CREATE TRIGGER fail_review_fixture_finalization BEFORE UPDATE OF has_merged ON pull_request WHEN NEW.id=${pull.id} AND NEW.has_merged=1 BEGIN SELECT RAISE(ABORT, 'synthetic finalization failure'); END`), true);
    await request(owner, pr + '/merge', 'POST', { Do: 'merge', head_commit_id: head }, 500);
    const intent = storedPull(), candidate = (await request(owner, repo + '/branches/alternate')).commit.id;
    assert.equal(intent.has_merged, 0); assert.equal(intent.merge_intent_base_commit_id, base);
    assert.equal(intent.merged_commit_id, candidate); assert.notEqual(candidate, base);
    await stop();
    assert.equal(storedPull().has_merged, 0); unchangedHidden();
    sql(db => db.exec('DROP TRIGGER fail_review_fixture_finalization'), true);
    await start(owner);
    await until('startup background recovery without another merge POST', async () => (await request(owner, pr)).merged === true);
    const recovered = await request(owner, pr);
    assert.equal(recovered.merge_commit_sha, candidate); assert.equal(recovered.state, 'closed');
    assert.equal((await request(owner, repo + '/branches/alternate')).commit.id, candidate);
    const commit = await request(owner, repo + '/git/commits/' + candidate);
    assert.deepEqual(commit.parents.map(p => p.sha), [base, head]); unchangedHidden();
    report.recovery = { base, head, candidate, startupRecovered: true, repeatedMergePostAfterRestart: false };
  });
  await check('second real restart preserves merged state and hidden draft rows', async () => {
    await stop(); await start(owner);
    const persisted = await request(owner, pr);
    assert.equal(persisted.merged, true); assert.equal(persisted.merge_commit_sha, report.recovery.candidate);
    unchangedHidden();
    assert.equal(new Set(report.processes.map(p => p.pid)).size, 3);
  });
  report.completed = true;
} catch (error) {
  report.failure = error.message; throw error;
} finally {
  await stop(); report.finalPortListening = await listening();
  report.finalBinarySha256 = createHash('sha256').update(readFileSync(exe)).digest('hex');
  report.sourceClean = sourceGit('status', '--porcelain').stdout.trim() === '';
  report.verifierUnchanged = createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex') === verifierSha256;
  report.finalSafetyPassed = !report.finalPortListening && report.finalBinarySha256 === digest && report.sourceClean && report.verifierUnchanged;
  if (!report.finalSafetyPassed) report.completed = false;
  save();
  assert.equal(report.finalSafetyPassed, true);
}
console.log(`PASS ${report.checks.length} standalone native groups; NOT portal OAuth or full R01.2 acceptance`);
