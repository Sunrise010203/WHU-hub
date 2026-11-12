import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { parseBlameJob, blameJobHash, parseBlameResult } from '../shared/blame-worker';
import { dockerBlameArguments, parseBlameRegistry, createBlameWorker, resolveBlameObjects, runIsolatedBlame, BlameCleanupError, localDockerEnvironment } from '../ops/blame-worker';
import { checkBlameWorkerRuntime } from '../scripts/verify-blame-worker-runtime';

const sha = 'a'.repeat(40), blob = 'b'.repeat(40), secret = 'x'.repeat(48);
const job = (): any => ({ version: 1, nonce: 'c'.repeat(48), repo: { id: 1, ownerId: 2, owner: 'owner', name: 'sample' }, commitSha: sha, path: 'file.txt', blobSha: blob, contentHash: 'd'.repeat(64), size: 4, lineCount: 1 });
const result = (j: any): any => ({ version: 1, nonce: j.nonce, jobHash: blameJobHash(j), complete: true, lines: Array.from({ length: j.lineCount }, (_, i) => ({ line: i + 1, commitSha: sha })) });

test('Blame worker strict credential-free job and bounded complete response binding', () => {
  assert.deepEqual(parseBlameJob(job()), job());
  for (const patch of [{ token: secret }, { url: 'http://evil' }, { directory: '/tmp' }, { command: 'git' }, { size: 65537 }, { lineCount: 2001 }, { path: '../secret' }, { path: 'C:/secret' }, { path: 'x\\y' }, { nonce: 'x' }, { commitSha: '0'.repeat(40) }]) assert.throws(() => parseBlameJob({ ...job(), ...patch }));
  const j = job(), r = result(j); assert.deepEqual(parseBlameResult(r, j), r);
  for (const patch of [{ extra: 1 }, { complete: false }, { nonce: 'e'.repeat(48) }, { jobHash: 'e'.repeat(64) }, { lines: [] }, { lines: [{ line: 2, commitSha: sha }] }, { lines: [{ line: 1, commitSha: sha, author: 'private' }] }]) assert.throws(() => parseBlameResult({ ...r, ...patch }, j));
  assert.notEqual(blameJobHash(j), blameJobHash({ ...j, repo: { ...j.repo, ownerId: 3 } }));
});

test('Blame registry is fixed, unique and relative; Docker is offline least privilege with read-only mounts', () => {
  const rows = [{ repo: job().repo, relativePath: 'owner/sample.git' }]; assert.equal(parseBlameRegistry(rows).size, 1);
  for (const value of [[...rows, ...rows], [{ ...rows[0], relativePath: '../other' }], [{ ...rows[0], relativePath: '/absolute' }], [{ ...rows[0], token: secret }]]) assert.throws(() => parseBlameRegistry(value));
  const args = dockerBlameArguments('approved/git-node@sha256:' + 'a'.repeat(64), 'blame-' + 'c'.repeat(48), '/safe/objects', '/safe/compute.mjs');
  for (const flag of ['--pull=never', '--network=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--memory=256m', '--memory-swap=256m', '--cpus=1', '--pids-limit=32', '--user=65532:65532', '--log-driver=none']) assert.ok(args.includes(flag), flag);
  assert.equal(args.filter(x => x.startsWith('type=bind,')).length, 2); assert.ok(args.filter(x => x.startsWith('type=bind,')).every(x => x.endsWith(',readonly')));
  assert.doesNotMatch(args.join(' '), /docker.sock|OAuth|extraHeader|privileged|network=host/);
  assert.throws(() => dockerBlameArguments('git:latest', 'blame-' + 'c'.repeat(48), '/safe', '/safe/script'));
  assert.throws(() => dockerBlameArguments('approved/git-node@sha256:' + 'a'.repeat(64), 'blame-' + 'c'.repeat(48), '/safe,other', '/safe/script'));
});

async function gitFixture(t: any) {
  const parent = resolve('.runtime/b-completion/blame-worker-20261112'); mkdirSync(parent, { recursive: true }); const dir = mkdtempSync(join(parent, 'git-unit-'));
  t.after(() => { assert.equal(dirname(resolve(dir)), parent); rmSync(dir, { recursive: true, force: true }); });
  const env = { ...localDockerEnvironment(), HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Fictional', '-c', 'user.email=fictional@example.invalid', '-c', 'core.hooksPath=' + join(dir, 'no-hooks'), '-c', 'init.templateDir=' + join(dir, 'no-template'), '-c', 'core.autocrlf=false', '-c', 'commit.gpgSign=false', ...args], { env, cwd: dir, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q', '-b', 'main');
  const commit = (path: string, text: string) => { writeFileSync(join(dir, path), text); git('add', '--', path); git('commit', '-q', '-m', 'Fixture change'); return git('rev-parse', 'HEAD'); };
  const makeJob = (commitSha: string, path: string, text: string) => ({ ...job(), commitSha, path, blobSha: git('rev-parse', `${commitSha}:${path}`), contentHash: createHash('sha256').update(text).digest('hex'), size: Buffer.byteLength(text), lineCount: text ? text.split('\n').length - Number(text.endsWith('\n')) : 0 });
  const module = await import(pathToFileURL(resolve('ops/blame-compute.mjs')).href);
  const compute = async (j: any) => parseBlameResult(await module.computeBlame(j, { objects: join(dir, '.git/objects'), work: join(dir, 'work-' + Math.random().toString(16).slice(2)) }), j);
  return { dir, git, commit, makeJob, compute };
}

test('direct fixture Git algorithm: fixed old/new SHA, Unicode, blank lines, no final LF and no author projection', async t => {
  const f = await gitFixture(t), oldText = 'first 中文\n\nlast', old = f.commit('file.txt', oldText), text = 'first 中文\nchanged\nlast\n', current = f.commit('file.txt', text);
  const a = await f.compute(f.makeJob(old, 'file.txt', oldText)), b = await f.compute(f.makeJob(current, 'file.txt', text));
  assert.deepEqual(a.lines.map((l: any) => l.commitSha), [old, old, old]); assert.deepEqual(b.lines.map((l: any) => l.commitSha), [old, current, current]);
  assert.doesNotMatch(JSON.stringify([a, b]), /Fictional|fictional@|first|changed|author|email/); assert.equal(b.lines.length, 3);
});

const image = 'approved/git-node@sha256:' + 'a'.repeat(64);
function fakeDocker(options: { mutate?: (c: any) => void; fail?: string; wrongOwner?: boolean; receipt?: any } = {}) {
  const calls: string[][] = []; let name = '', container: any;
  const command = async (args: string[], input?: string, timeout?: number) => {
    calls.push(args);
    if (args[0] === 'image') return 'linux';
    if (args[0] === 'create') {
      name = args[args.indexOf('--name') + 1];
      container = { Config: { Labels: { 'luojia.blame-job': name }, Image: image, User: '65532:65532', WorkingDir: '/work', Entrypoint: ['node'], Cmd: ['/program.mjs'] }, HostConfig: { Init: true, NetworkMode: 'none', IpcMode: 'none', Privileged: false, LogConfig: { Type: 'none' }, ReadonlyRootfs: true, Memory: 268435456, MemorySwap: 268435456, NanoCpus: 1000000000, PidsLimit: 32, CapDrop: ['ALL'], CapAdd: null, SecurityOpt: ['no-new-privileges'], Ulimits: [{ Name: 'nofile', Soft: 128, Hard: 128 }], Tmpfs: { '/work': 'rw,nosuid,nodev,noexec,size=16m,mode=1777' } }, Mounts: args.filter(x => x.startsWith('type=bind,')).map(x => { const parts = Object.fromEntries(x.split(',').slice(0, -1).map(v => v.split('='))); return { Type: 'bind', Source: parts.source, Destination: parts.target, RW: false }; }) };
      options.mutate?.(container); if (options.fail === 'create') throw Error('create timeout'); return 'container-id';
    }
    if (args[0] === 'inspect') return JSON.stringify(args[2] === '{{json .}}' ? container : { 'luojia.blame-job': options.wrongOwner ? 'unowned' : name });
    if (args[0] === 'start') { assert.equal(timeout, 30000); if (options.fail === 'start') throw Error('start timeout'); const j = JSON.parse(input!); return JSON.stringify(options.receipt || result(j)); }
    if (args[0] === 'rm') { if (options.fail === 'rm') throw Error('cleanup timeout'); return name; }
    throw Error('Unexpected Docker command');
  };
  return { command, calls };
}

test('simulated Docker lifecycle binds response and verifies ownership immediately before cleanup', async () => {
  const f = fakeDocker(), j = job(); assert.deepEqual(await runIsolatedBlame(j, resolve('safe/objects'), image, f.command), result(j));
  assert.deepEqual(f.calls.map(c => c[0]), ['image', 'create', 'inspect', 'start', 'inspect', 'rm']); assert.equal(f.calls.at(-2)![2], '{{json .Config.Labels}}');
  assert.equal(f.calls.at(-2)!.at(-1), f.calls.at(-1)!.at(-1));
  for (const fail of ['create', 'start']) { const bad = fakeDocker({ fail }); await assert.rejects(runIsolatedBlame(j, resolve('safe/objects'), image, bad.command)); assert.equal(bad.calls.at(-1)![0], 'rm'); }
  const badReceipt = fakeDocker({ receipt: { ...result(j), nonce: 'e'.repeat(48) } }); await assert.rejects(runIsolatedBlame(j, resolve('safe/objects'), image, badReceipt.command)); assert.equal(badReceipt.calls.at(-1)![0], 'rm');
});

test('simulated Docker rejects unsafe actual config before start and never removes unowned containers', async () => {
  for (const mutate of [(c: any) => { c.HostConfig.NetworkMode = 'host'; }, (c: any) => { c.Mounts[0].RW = true; }, (c: any) => { c.Mounts[1] = c.Mounts[0]; }, (c: any) => { c.HostConfig.Privileged = true; }, (c: any) => { c.Config.Entrypoint = ['sh']; }, (c: any) => { c.HostConfig.Ulimits = []; }, (c: any) => { c.HostConfig.Tmpfs['/extra'] = 'rw'; }]) {
    const f = fakeDocker({ mutate }); await assert.rejects(runIsolatedBlame(job(), resolve('safe/objects'), image, f.command)); assert.ok(!f.calls.some(c => c[0] === 'start')); assert.equal(f.calls.at(-1)![0], 'rm');
  }
  const unowned = fakeDocker({ wrongOwner: true }); await assert.rejects(runIsolatedBlame(job(), resolve('safe/objects'), image, unowned.command), BlameCleanupError); assert.ok(!unowned.calls.some(c => c[0] === 'rm'));
  const unresolved = fakeDocker({ fail: 'rm' }); await assert.rejects(runIsolatedBlame(job(), resolve('safe/objects'), image, unresolved.command), BlameCleanupError);
});

test('Docker subprocess environment never inherits credentials, Git config or remote Docker selection', () => {
  const keys = ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG', 'GIT_CONFIG_COUNT', 'OAUTH_TOKEN', 'BLAME_WORKER_TOKEN']; const before = keys.map(k => process.env[k]);
  try { for (const k of keys) process.env[k] = 'must-not-inherit'; const env = localDockerEnvironment(); for (const k of keys) assert.equal(env[k], undefined); assert.ok(env.PATH || env.Path); }
  finally { keys.forEach((k, i) => { if (before[i] === undefined) delete process.env[k]; else process.env[k] = before[i]; }); }
});

test('runtime preflight is read-only and never reports an isolation GO, even with available prerequisites', async () => {
  const calls: string[][] = [], command = async (args: string[]) => { calls.push(args); return 'linux'; };
  const available = await checkBlameWorkerRuntime(image, command); assert.equal(available.status, 'PREFLIGHT_ONLY'); assert.equal(available.isolationVerified, false); assert.equal(available.containerExecuted, false);
  assert.deepEqual(calls.map(c => c[0]), ['info', 'image']);
  calls.length = 0; const missingImage = await checkBlameWorkerRuntime('git:latest', command); assert.equal(missingImage.status, 'RESOURCE_UNAVAILABLE'); assert.equal(calls.length, 1);
  const missingEngine = await checkBlameWorkerRuntime(image, async () => { throw Error('engine unavailable'); }); assert.equal(missingEngine.status, 'RESOURCE_UNAVAILABLE'); assert.equal(missingEngine.preinstalledLinuxImage, false);
});

test('worker HTTP rejects malformed/oversized requests and forged results; cleanup uncertainty stops future jobs', async t => {
  const f = await gitFixture(t), j = job(); let calls = 0, mode = 'forged';
  const server = createBlameWorker({ token: secret, image, storageRoot: f.dir, registry: parseBlameRegistry([{ repo: j.repo, relativePath: '.git' }]) }, async task => { calls++; if (mode === 'cleanup') throw new BlameCleanupError(); return { ...result(task), extra: 'forged' }; });
  server.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); t.after(() => new Promise<void>(r => server.close(() => r())));
  const url = `http://127.0.0.1:${(server.address() as any).port}/blame`, send = (body: string | Buffer) => fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : new Uint8Array(body) });
  for (const body of ['{', ' '.repeat(8193), Buffer.from([0xff]), JSON.stringify({ ...j, repo: { ...j.repo, id: 999 } })]) assert.equal((await send(body)).status, 503);
  assert.equal(calls, 0); assert.equal((await send(JSON.stringify(j))).status, 503); assert.equal(calls, 1);
  mode = 'cleanup'; assert.equal((await send(JSON.stringify(j))).status, 503); assert.equal(calls, 2); assert.equal((await send(JSON.stringify(j))).status, 503); assert.equal(calls, 2);
});

test('trusted object mapping rejects junctions/symlinks including an indirect storage root', async t => {
  const f = await gitFixture(t), link = join(f.dir, 'redirect'); symlinkSync(join(f.dir, '.git'), link, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(resolveBlameObjects(f.dir, 'redirect')); await assert.rejects(resolveBlameObjects(join(link, 'objects'), 'info'));
});

test('direct fixture Git rejects incomplete/over-budget history without truncating attribution', async t => {
  const f = await gitFixture(t), first = f.commit('file.txt', 'one\n'), tree = f.git('rev-parse', first + '^{tree}');
  const store = (body: string) => { const raw = Buffer.from(body), bytes = Buffer.concat([Buffer.from(`commit ${raw.length}\0`), raw]), sha = createHash('sha1').update(bytes).digest('hex'), dir = join(f.dir, '.git/objects', sha.slice(0, 2)); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, sha.slice(2)), deflateSync(bytes)); return sha; };
  let head = first;
  for (let i = 1; i <= 127; i++) head = store(`tree ${tree}\nparent ${head}\nauthor Fictional <fictional@example.invalid> ${1000000000 + i} +0000\ncommitter Fictional <fictional@example.invalid> ${1000000000 + i} +0000\n\nfixture ${i}\n`);
  const j = { ...f.makeJob(first, 'file.txt', 'one\n'), commitSha: head }; assert.equal((await f.compute(j)).lines[0].commitSha, first);
  const extra = store(`tree ${tree}\nparent ${head}\nauthor Fictional <fictional@example.invalid> 1000000200 +0000\ncommitter Fictional <fictional@example.invalid> 1000000200 +0000\n\nextra\n`); await assert.rejects(f.compute({ ...j, commitSha: extra }));
  const missing = store(`tree ${tree}\nparent ${sha}\nauthor Fictional <fictional@example.invalid> 1000000300 +0000\ncommitter Fictional <fictional@example.invalid> 1000000300 +0000\n\nmissing parent\n`); writeFileSync(join(f.dir, '.git/shallow'), missing + '\n'); await assert.rejects(f.compute({ ...j, commitSha: missing }));
});

test('direct fixture Git rejects invalid UTF8, non-regular files and protocol/budget violations', async t => {
  const f = await gitFixture(t), first = f.commit('file.txt', 'one\n'), j = f.makeJob(first, 'file.txt', 'one\n');
  for (const patch of [{ token: secret }, { repo: { ...j.repo, url: 'evil' } }, { size: 65537 }, { lineCount: 2001 }]) await assert.rejects(f.compute({ ...j, ...patch }));
  writeFileSync(join(f.dir, 'invalid.txt'), Buffer.from([0xff, 0x0a])); f.git('add', '--', 'invalid.txt'); f.git('commit', '-q', '-m', 'Invalid encoding');
  await assert.rejects(f.compute({ ...j, commitSha: f.git('rev-parse', 'HEAD'), path: 'invalid.txt', blobSha: f.git('rev-parse', 'HEAD:invalid.txt'), size: 2, contentHash: createHash('sha256').update(Buffer.from([0xff, 0x0a])).digest('hex') }));
  for (const [mode, id] of [['120000', j.blobSha], ['160000', first]]) {
    f.git('update-index', '--add', '--cacheinfo', `${mode},${id},nonregular`); f.git('commit', '-q', '-m', 'Nonregular entry'); await assert.rejects(f.compute({ ...j, commitSha: f.git('rev-parse', 'HEAD'), path: 'nonregular', blobSha: id }));
  }
});

test('direct fixture Git never loads original repository config, shallow boundary or replacement refs', async t => {
  const f = await gitFixture(t), first = f.commit('file.txt', 'one\n'), current = f.commit('file.txt', 'two\n'), j = f.makeJob(current, 'file.txt', 'two\n');
  writeFileSync(join(f.dir, '.git/config'), '[core]\nrepositoryformatversion = 999\n'); writeFileSync(join(f.dir, '.git/shallow'), current + '\n');
  mkdirSync(join(f.dir, '.git/refs/replace'), { recursive: true }); writeFileSync(join(f.dir, '.git/refs/replace', current), first + '\n');
  assert.deepEqual((await f.compute(j)).lines, [{ line: 1, commitSha: current }]);
});

test('direct fixture Git algorithm: CRLF, empty file and literal option-like path', async t => {
  const f = await gitFixture(t);
  for (const [path, text] of [['crlf.txt', 'one\r\n二\r\n'], ['bom.txt', '\ufeffone\n'], ['empty.txt', ''], ['-literal.txt', 'one\n']]) { const sha = f.commit(path, text), j = f.makeJob(sha, path, text), r = await f.compute(j); assert.equal(r.lines.length, j.lineCount); }
});

test('direct fixture Git algorithm: rename/merge retain last-modifying ancestor, not current HEAD', async t => {
  const f = await gitFixture(t), root = f.commit('file.txt', 'base\nkeep\n'); f.git('mv', 'file.txt', 'renamed.txt'); f.git('commit', '-q', '-m', 'Rename'); const renamed = f.git('rev-parse', 'HEAD');
  assert.deepEqual((await f.compute(f.makeJob(renamed, 'renamed.txt', 'base\nkeep\n'))).lines.map((x: any) => x.commitSha), [root, root]);
  f.git('checkout', '-q', '-b', 'side'); const side = f.commit('renamed.txt', 'side\nkeep\n'); f.git('checkout', '-q', 'main'); f.commit('other.txt', 'other\n'); f.git('merge', '--no-ff', '-q', '-m', 'Merge fixture', 'side'); const merge = f.git('rev-parse', 'HEAD');
  assert.deepEqual((await f.compute(f.makeJob(merge, 'renamed.txt', 'side\nkeep\n'))).lines.map((x: any) => x.commitSha), [side, root]);
});

test('direct fixture Git algorithm fails closed for blob/content/line mismatch, binary and alternates', async t => {
  const f = await gitFixture(t), sha = f.commit('file.txt', 'one\n'), j = f.makeJob(sha, 'file.txt', 'one\n');
  for (const patch of [{ blobSha: blob }, { contentHash: 'e'.repeat(64) }, { lineCount: 2 }, { size: 9 }]) await assert.rejects(f.compute({ ...j, ...patch }));
  const binary = f.commit('binary.txt', 'a\0b'); await assert.rejects(f.compute(f.makeJob(binary, 'binary.txt', 'a\0b')));
  writeFileSync(join(f.dir, '.git/objects/info/alternates'), '/unrelated/objects'); await assert.rejects(f.compute(j));
});

test('worker HTTP authenticates service only, resolves trusted mapping, binds results and denies concurrent jobs', async t => {
  const f = await gitFixture(t), j = job(), registry = parseBlameRegistry([{ repo: j.repo, relativePath: '.git' }]);
  let release!: () => void, entered!: () => void; const held = new Promise<void>(r => { release = r; }), ready = new Promise<void>(r => { entered = r; }); let calls = 0;
  const server = createBlameWorker({ token: secret, image: 'approved/git-node@sha256:' + 'a'.repeat(64), storageRoot: f.dir, registry }, async task => { calls++; entered(); await held; return result(task); });
  server.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); t.after(() => new Promise<void>(r => server.close(() => r()))); const port = (server.address() as any).port;
  const send = (value: any, token = secret) => fetch(`http://127.0.0.1:${port}/blame`, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  assert.equal((await send(j, 'wrong')).status, 404); assert.equal(calls, 0); assert.equal((await send({ ...j, repo: { ...j.repo, ownerId: 3 } })).status, 503); assert.equal(calls, 0);
  const first = send(j); await ready; assert.equal((await send(j)).status, 503); release(); const r = await first; assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store, private'); parseBlameResult(await r.json(), j); assert.equal(calls, 1);
  assert.equal(await resolveBlameObjects(f.dir, '.git'), join(f.dir, '.git/objects'));
});
