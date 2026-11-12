// Dedicated worker host only. Never import this Docker controller into the portal.
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseBlameJob, parseBlameRepo, parseBlameResult, type BlameJob, type BlameRepo, type BlameResult } from '../shared/blame-worker';

interface RegistryRow { repo: BlameRepo; relativePath: string }
interface WorkerConfig { token: string; image: string; storageRoot: string; registry: Map<number, RegistryRow> }
const unavailable = () => new Error('Blame worker unavailable');
export class BlameCleanupError extends Error {}
function relativePath(v: unknown): string {
  if (typeof v !== 'string' || !/^[a-zA-Z0-9._/-]{1,255}$/.test(v) || v.startsWith('/') || v.split('/').some(p => !p || p === '.' || p === '..')) throw unavailable(); return v;
}
export function parseBlameRegistry(value: any): Map<number, RegistryRow> {
  if (!Array.isArray(value) || !value.length || value.length > 100) throw unavailable(); const rows = new Map<number, RegistryRow>(), paths = new Set<string>();
  for (const r of value) { if (!r || Object.keys(r).sort().join(',') !== 'relativePath,repo') throw unavailable(); const repo = parseBlameRepo(r.repo), p = relativePath(r.relativePath); if (rows.has(repo.id) || paths.has(p.toLowerCase())) throw unavailable(); rows.set(repo.id, { repo, relativePath: p }); paths.add(p.toLowerCase()); } return rows;
}
const samePath = (a: string, b: string) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
export async function resolveBlameObjects(root: string, relative: string): Promise<string> {
  if (!isAbsolute(root)) throw unavailable(); relativePath(relative); const stat = await lstat(root), base = await realpath(root); if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(base, resolve(root))) throw unavailable(); let current = base;
  for (const part of [...relative.split('/'), 'objects']) { current = join(current, part); const s = await lstat(current); if (!s.isDirectory() || s.isSymbolicLink() || !samePath(await realpath(current), resolve(current))) throw unavailable(); } return current;
}
export function dockerBlameArguments(image: string, name: string, objects: string, program: string): string[] {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9./:_-]*@sha256:[a-f0-9]{64}$/.test(image) || !/^blame-[a-f0-9]{48}$/.test(name) || [objects, program].some(p => !isAbsolute(p) || /[,\r\n\0]/.test(p))) throw unavailable();
  return ['create', '--pull=never', '--name', name, '--label', 'luojia.blame-job=' + name, '-i', '--init', '--network=none', '--ipc=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--memory=256m', '--memory-swap=256m', '--cpus=1', '--pids-limit=32', '--ulimit', 'nofile=128:128', '--user=65532:65532', '--log-driver=none', '--tmpfs', '/work:rw,nosuid,nodev,noexec,size=16m,mode=1777', '--mount', `type=bind,source=${objects},target=/objects,readonly`, '--mount', `type=bind,source=${program},target=/program.mjs,readonly`, '--workdir=/work', '--entrypoint=node', image, '/program.mjs'];
}
type DockerCommand = (args: string[], input?: string, timeout?: number) => Promise<string>;
export function localDockerEnvironment(): NodeJS.ProcessEnv { const env: NodeJS.ProcessEnv = {}; for (const key of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP']) if (process.env[key]) env[key] = process.env[key]; return env; }
export const localDockerHost = () => process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock';
const dockerCommand: DockerCommand = (args, input, timeout = 5000) => new Promise((accept, reject) => {
  const child = execFile('docker', ['--host', localDockerHost(), ...args], { env: localDockerEnvironment(), windowsHide: true, timeout, maxBuffer: 262144, encoding: 'utf8' }, (err, stdout) => err ? reject(unavailable()) : accept(stdout)); child.stdin?.on('error', () => {}); child.stdin?.end(input);
});
export async function runIsolatedBlame(job: BlameJob, objects: string, image: string, command: DockerCommand = dockerCommand): Promise<BlameResult> {
  job = parseBlameJob(job);
  const name = 'blame-' + randomBytes(24).toString('hex'), program = fileURLToPath(new URL('./blame-compute.mjs', import.meta.url));
  const args = dockerBlameArguments(image, name, objects, program); let attempted = false, outcome: BlameResult | undefined, failure: unknown;
  try {
    if ((await command(['image', 'inspect', '--format', '{{.Os}}', image])).trim() !== 'linux') throw unavailable();
    attempted = true; await command(args);
    const c = JSON.parse(await command(['inspect', '--format', '{{json .}}', name])), h = c.HostConfig;
    const expectedMounts = new Map([['/objects', objects], ['/program.mjs', program]]);
    const mountsSafe = Array.isArray(c.Mounts) && c.Mounts.length === 2 && c.Mounts.every((m: any) => {
      const source = expectedMounts.get(m.Destination); if (!source || m.Type !== 'bind' || m.RW !== false || typeof m.Source !== 'string' || !samePath(m.Source, source)) return false;
      expectedMounts.delete(m.Destination); return true;
    }) && expectedMounts.size === 0;
    const executionSafe = c.Config?.Image === image && c.Config?.User === '65532:65532' && c.Config?.WorkingDir === '/work' && JSON.stringify(c.Config?.Entrypoint) === '["node"]' && JSON.stringify(c.Config?.Cmd) === '["/program.mjs"]';
    const limitsSafe = h?.Init === true && h.NetworkMode === 'none' && h.IpcMode === 'none' && h.Privileged === false && h.LogConfig?.Type === 'none' && h.ReadonlyRootfs === true && h.Memory === 268435456 && h.MemorySwap === 268435456 && h.NanoCpus === 1000000000 && h.PidsLimit === 32;
    const permissionsSafe = JSON.stringify(h?.CapDrop) === '["ALL"]' && !h.CapAdd?.length && JSON.stringify(h.SecurityOpt) === '["no-new-privileges"]' && h.Ulimits?.length === 1 && h.Ulimits[0].Name === 'nofile' && h.Ulimits[0].Soft === 128 && h.Ulimits[0].Hard === 128;
    const tmpfsSafe = Object.keys(h?.Tmpfs || {}).join(',') === '/work' && h.Tmpfs['/work'] === 'rw,nosuid,nodev,noexec,size=16m,mode=1777';
    if (c.Config?.Labels?.['luojia.blame-job'] !== name || !executionSafe || !limitsSafe || !permissionsSafe || !tmpfsSafe || !mountsSafe) throw unavailable();
    const raw = await command(['start', '-a', '-i', name], JSON.stringify(job), 30000); if (Buffer.byteLength(raw) > 262144) throw unavailable(); outcome = parseBlameResult(JSON.parse(raw), job);
  } catch (e) { failure = e; }
  finally {
    if (attempted) {
      // Inspect the ownership label before any removal. Never remove another container.
      try { const labels = JSON.parse(await command(['inspect', '--format', '{{json .Config.Labels}}', name])); if (labels?.['luojia.blame-job'] !== name) throw unavailable(); await command(['rm', '-f', name]); }
      catch { throw new BlameCleanupError('Blame cleanup unresolved; worker must stop accepting jobs'); }
    }
  }
  if (failure || !outcome) throw unavailable(); return outcome;
}
export function createBlameWorker(config: WorkerConfig, runner: (job: BlameJob, objects: string, image: string) => Promise<BlameResult> = runIsolatedBlame) {
  if (!/^[a-zA-Z0-9_-]{32,256}$/.test(config.token) || !isAbsolute(config.storageRoot)) throw unavailable(); dockerBlameArguments(config.image, 'blame-' + 'a'.repeat(48), resolve(config.storageRoot), fileURLToPath(new URL('./blame-compute.mjs', import.meta.url)));
  let busy = false, poisoned = false;
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store, private'); res.setHeader('Connection', 'close');
    const actual = req.headers.authorization || '', expected = 'Bearer ' + config.token;
    if (req.method !== 'POST' || req.url !== '/blame' || Buffer.byteLength(actual) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) { res.writeHead(404).end('{}'); return; }
    if (busy || poisoned) { res.writeHead(503).end('{}'); return; } busy = true; req.setTimeout(5000, () => req.destroy());
    try {
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '') || req.headers['content-encoding']) throw unavailable(); const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 8192) throw unavailable(); chunks.push(chunk); }
      const job = parseBlameJob(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))), row = config.registry.get(job.repo.id); if (!row || JSON.stringify(row.repo) !== JSON.stringify(job.repo)) throw unavailable();
      const objects = await resolveBlameObjects(config.storageRoot, row.relativePath), output = parseBlameResult(await runner(job, objects, config.image), job); res.end(JSON.stringify(output));
    } catch (e) { if (e instanceof BlameCleanupError) poisoned = true; res.writeHead(503).end('{}'); } finally { busy = false; }
  }); server.requestTimeout = 10000; server.headersTimeout = 5000; server.maxHeadersCount = 20; return server;
}
export function startBlameWorker(env: NodeJS.ProcessEnv = process.env) {
  if (!env.BLAME_STORAGE_ROOT || !env.BLAME_REPOSITORY_MAP || !isAbsolute(env.BLAME_REPOSITORY_MAP)) throw unavailable(); const raw = readFileSync(env.BLAME_REPOSITORY_MAP); if (raw.length > 65536) throw unavailable();
  const port = Number(env.BLAME_WORKER_PORT || '8092'); if (!Number.isInteger(port) || port < 1024 || port > 65535) throw unavailable();
  const server = createBlameWorker({ token: env.BLAME_WORKER_TOKEN || '', image: env.BLAME_WORKER_IMAGE || '', storageRoot: env.BLAME_STORAGE_ROOT, registry: parseBlameRegistry(JSON.parse(raw.toString('utf8'))) }); server.listen(port, '127.0.0.1'); return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { try { startBlameWorker(); } catch { process.stderr.write('Blame worker configuration unavailable\n'); process.exitCode = 1; } }
