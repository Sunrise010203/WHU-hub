import { spawn, execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { PortalError } from './domain';

const unavailable = () => new PortalError(503, 'GIT_RUNTIME_UNAVAILABLE', '安全 Git 运行时不可用，请联系管理员。');
export function gitEnvironment(origin: string, token: string, directory: string, inherited: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP']) if (inherited[key]) env[key] = inherited[key];
  const nullFile = process.platform === 'win32' ? 'NUL' : '/dev/null';
  Object.assign(env, { HOME: directory, USERPROFILE: directory, XDG_CONFIG_HOME: directory, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_SYSTEM: nullFile, GIT_CONFIG_GLOBAL: nullFile, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ALLOW_PROTOCOL: 'http:https', GIT_NO_REPLACE_OBJECTS: '1' });
  const config = [
    ['credential.helper', ''], ['credential.interactive', 'false'], ['http.followRedirects', 'false'], ['http.proxy', ''], ['http.sslVerify', 'true'],
    [`http.${origin}/.extraHeader`, `Authorization: Bearer ${token}`],
    // libcurl may replay a POST after a response-less failure on a reused connection.
    // A fresh HTTP/1.1 connection per request avoids replaying receive-pack after application.
    [`http.${origin}/.extraHeader`, 'Connection: close'], ['http.version', 'HTTP/1.1'],
    ['protocol.allow', 'never'], ['protocol.http.allow', 'always'], ['protocol.https.allow', 'always'],
    ['core.hooksPath', join(directory, 'disabled-hooks')], ['init.templateDir', join(directory, 'empty-template')], ['core.attributesFile', nullFile],
    ['commit.gpgSign', 'false'], ['tag.gpgSign', 'false'], ['core.autocrlf', 'false'], ['core.safecrlf', 'false'], ['core.fsmonitor', 'false'], ['core.untrackedCache', 'false'],
    ['maintenance.auto', 'false'], ['gc.auto', '0'], ['pack.threads', '1'], ['pack.window', '0'], ['protocol.version', '2'], ['http.lowSpeedLimit', '1'], ['http.lowSpeedTime', '15']
  ];
  env.GIT_CONFIG_COUNT = String(config.length);
  config.forEach(([key, value], i) => { env[`GIT_CONFIG_KEY_${i}`] = key; env[`GIT_CONFIG_VALUE_${i}`] = value; });
  return env;
}
export interface BareGit {
  directory: string;
  run(args: string[], input?: Buffer, timeoutMs?: number): Promise<{ code: number; out: Buffer; err: Buffer }>;
}
export async function withBareGit<T>(options: { origin: string; token: string; executable?: string }, run: (git: BareGit) => Promise<T>): Promise<T> {
  let url: URL; try { url = new URL(options.origin); } catch { throw unavailable(); }
  if (url.origin !== options.origin || url.username || url.password || !['https:', 'http:'].includes(url.protocol) || url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !options.token || /[\r\n\0]/.test(options.token)) throw unavailable();
  const parent = resolve(tmpdir()), directory = await mkdtemp(join(parent, 'luojia-git-'));
  const env = gitEnvironment(options.origin, options.token, directory);
  const deadline = Date.now() + 60000;
  const git: BareGit = { directory, run: (args, input, timeoutMs = 30000) => new Promise((resolveRun, reject) => {
    if (Date.now() >= deadline) { reject(unavailable()); return; }
    const child = spawn(options.executable || 'git', ['--no-pager', ...args], { cwd: directory, env, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [], err: Buffer[] = []; let bytes = 0, stopped = false;
    const stop = () => {
      if (stopped) return; stopped = true;
      if (process.platform === 'win32' && child.pid) execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, () => { child.kill(); });
      else { try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
    };
    const timer = setTimeout(stop, Math.min(timeoutMs, deadline - Date.now()));
    child.on('error', () => { clearTimeout(timer); reject(unavailable()); });
    const consume = (chunks: Buffer[], chunk: Buffer) => { bytes += chunk.length; if (bytes > 2 * 1024 * 1024) stop(); else chunks.push(chunk); };
    child.stdout.on('data', (chunk: Buffer) => consume(out, chunk)); child.stderr.on('data', (chunk: Buffer) => { consume(err, chunk); if (/filtering not recognized|server does not support.*filter/i.test(Buffer.concat(err).toString())) stop(); });
    child.stdin.on('error', () => {});
    child.on('close', code => { clearTimeout(timer); if (stopped || code === null) reject(unavailable()); else resolveRun({ code, out: Buffer.concat(out), err: Buffer.concat(err) }); });
    child.stdin.end(input);
  }) };
  try {
    if ((await git.run(['init', '--bare', '--quiet'])).code !== 0) throw unavailable();
    return await run(git);
  } finally {
    // Only the mkdtemp checkout created above, never a caller-supplied or repository path.
    if (dirname(resolve(directory)) !== parent || !basename(directory).startsWith('luojia-git-')) throw unavailable();
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}
