// Run ONLY on a dedicated disposable Linux sandbox VM, never the portal/Gitea host.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { snapshotPath } from '../server/coding-agent';

export interface VerificationJob { version: 1; profile: 'node-test'; nonce: string; digest: string; baseSha: string; files: Record<string, string>; tests: string[] }
export function validateJob(value: unknown): VerificationJob {
  const job = value as VerificationJob;
  if (!job || job.version !== 1 || job.profile !== 'node-test' || !/^[a-f0-9]{48}$/.test(job.nonce) || !/^[a-f0-9]{64}$/.test(job.digest) || !/^[a-f0-9]{40}$/.test(job.baseSha) || !job.files || typeof job.files !== 'object' || Array.isArray(job.files) || !Array.isArray(job.tests) || !job.tests.length || job.tests.length > 88) throw new Error('invalid job');
  const entries = Object.entries(job.files); let bytes = 0;
  if (!entries.length || entries.length > 88) throw new Error('file limit');
  const seen = new Set<string>();
  for (const [path, content] of entries) {
    // Source snapshot may contain package.json, but it is never installed or used as a command.
    snapshotPath(path);
    if (seen.has(path.toLowerCase()) || typeof content !== 'string' || Buffer.byteLength(content) > 48 * 1024 || content.includes('\0')) throw new Error('invalid file');
    seen.add(path.toLowerCase()); bytes += Buffer.byteLength(content);
  }
  if (bytes > 768 * 1024 || entries.some(([p]) => entries.some(([q]) => q.startsWith(p + '/'))) || new Set(job.tests).size !== job.tests.length || job.tests.some(path => !Object.hasOwn(job.files, path) || !/(?:^|\/)[^/]+\.test\.(?:js|mjs|cjs)$/.test(path))) throw new Error('invalid tests');
  return job;
}
const bootstrap = `const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');let data='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>{data+=c;if(Buffer.byteLength(data)>1048576)process.exit(2)});process.stdin.on('end',()=>{const job=JSON.parse(data);for(const [p,s] of Object.entries(job.files)){if(!/^[a-zA-Z0-9_./-]+$/.test(p)||p.split('/').some(x=>!x||x==='.'||x==='..')||p.startsWith('/'))process.exit(2);const dst=path.resolve('/work',p);if(!dst.startsWith('/work/'))process.exit(2);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,s,{flag:'wx'});}const r=cp.spawnSync(process.execPath,['--test',...job.tests],{cwd:'/work',env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:'/tmp'},stdio:'ignore',timeout:60000});process.exit(r.status===0?0:1);});`;
export function dockerArguments(image: string, name: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9./:_-]*@sha256:[a-f0-9]{64}$/.test(image) || !/^agent-[a-f0-9-]{36}$/.test(name)) throw new Error('Verifier requires an approved, preloaded digest-pinned image');
  return ['run', '--pull=never', '--name', name, '--rm', '-i', '--init', '--network=none', '--ipc=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--pids-limit=64', '--memory=256m', '--memory-swap=256m', '--cpus=1', '--ulimit', 'nofile=128:128', '--user=65532:65532', '--log-driver=none', '--tmpfs', '/work:rw,nosuid,nodev,size=32m,mode=1777', '--tmpfs', '/tmp:rw,nosuid,nodev,size=16m,mode=1777', '--workdir=/work', '--entrypoint=node', image, '-e', bootstrap];
}
export async function runJob(job: VerificationJob, image: string): Promise<boolean> {
  const name = `agent-${randomUUID()}`;
  const args = dockerArguments(image, name);
  try {
    return await new Promise<boolean>(resolve => {
      const child = spawn('docker', args, { shell: false, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(false); }, 75_000);
      child.once('error', () => { clearTimeout(timer); resolve(false); });
      child.once('close', code => { clearTimeout(timer); resolve(code === 0); });
      child.stdin.on('error', () => {}); child.stdin.end(JSON.stringify(job));
    });
  } finally {
    // Kill the container even when the CLI timed out/disconnected. Never interpolate a shell command.
    await new Promise<void>(resolve => { const child = spawn('docker', ['rm', '-f', name], { shell: false, stdio: 'ignore', windowsHide: true }); const timer = setTimeout(() => { child.kill(); resolve(); }, 5000); child.once('error', () => { clearTimeout(timer); resolve(); }); child.once('close', () => { clearTimeout(timer); resolve(); }); });
  }
}
export function startVerifier(env: NodeJS.ProcessEnv = process.env) {
  const token = env.VERIFIER_TOKEN || '', image = env.VERIFIER_IMAGE || '';
  if (token.length < 32) throw new Error('VERIFIER_TOKEN requires 32+ random characters');
  dockerArguments(image, `agent-${randomUUID()}`);
  let busy = false;
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
    const authorization = req.headers.authorization || '', expected = `Bearer ${token}`;
    if (req.method !== 'POST' || req.url !== '/verify' || Buffer.byteLength(authorization) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(authorization), Buffer.from(expected))) { res.writeHead(404).end('{}'); return; }
    if (busy) { res.writeHead(429).end('{}'); return; }
    busy = true;
    try {
      let bytes = 0; const chunks: Buffer[] = [];
      for await (const chunk of req) { bytes += chunk.length; if (bytes > 1024 * 1024) throw new Error('body too large'); chunks.push(chunk); }
      const job = validateJob(JSON.parse(Buffer.concat(chunks).toString('utf8'))), passed = await runJob(job, image);
      res.end(JSON.stringify({ version: 1, profile: job.profile, nonce: job.nonce, digest: job.digest, baseSha: job.baseSha, passed }));
    } catch { res.writeHead(422).end('{}'); } finally { busy = false; }
  });
  server.requestTimeout = 10_000; server.headersTimeout = 5000;
  server.listen(Number(env.VERIFIER_PORT || 8091), '127.0.0.1');
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startVerifier();
