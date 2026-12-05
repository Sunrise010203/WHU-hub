// Run ONLY on a dedicated disposable Linux sandbox VM, never the portal/Gitea host.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { redact } from '../server/ai-collaboration';
import { snapshotPath } from '../server/coding-agent';

export type VerificationProfile = 'node-test' | 'python-test' | 'cpp-build';
export interface VerificationJob {
  version: 1;
  profile: VerificationProfile;
  nonce: string;
  digest: string;
  baseSha: string;
  files: Record<string, string>;
  tests: string[];
  includeOutput?: boolean;
}

const profiles: Record<VerificationProfile, { ext: RegExp }> = {
  'node-test': { ext: /(?:^|\/)[^/]+\.test\.(?:js|mjs|cjs)$/ },
  'python-test': { ext: /(?:^|\/)[^/]+\.py$/ },
  'cpp-build': { ext: /(?:^|\/)[^/]+\.cpp$/ },
};

export function validateJob(value: unknown): VerificationJob {
  const job = value as VerificationJob;
  if (!job || job.version !== 1 || !(job.profile in profiles) || !/^[a-f0-9]{48}$/.test(job.nonce) || !/^[a-f0-9]{64}$/.test(job.digest) || !/^[a-f0-9]{40}$/.test(job.baseSha) || !job.files || typeof job.files !== 'object' || Array.isArray(job.files) || !Array.isArray(job.tests) || !job.tests.length || job.tests.length > 88) throw new Error('invalid job');
  const entries = Object.entries(job.files); let bytes = 0;
  if (!entries.length || entries.length > 88) throw new Error('file limit');
  const seen = new Set<string>();
  for (const [path, content] of entries) {
    // Source snapshot may contain package.json, but it is never installed or used as a command.
    snapshotPath(path);
    if (seen.has(path.toLowerCase()) || typeof content !== 'string' || Buffer.byteLength(content) > 48 * 1024 || content.includes('\0')) throw new Error('invalid file');
    seen.add(path.toLowerCase()); bytes += Buffer.byteLength(content);
  }
  const { ext } = profiles[job.profile];
  if (bytes > 768 * 1024 || entries.some(([p]) => entries.some(([q]) => q.startsWith(p + '/'))) || new Set(job.tests).size !== job.tests.length || job.tests.some(path => !Object.hasOwn(job.files, path) || !ext.test(path))) throw new Error('invalid tests');
  return job;
}

const nodeBootstrap = `const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');let data='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>{data+=c;if(Buffer.byteLength(data)>1048576)process.exit(2)});process.stdin.on('end',()=>{const job=JSON.parse(data);for(const [p,s] of Object.entries(job.files)){if(!/^[a-zA-Z0-9_./-]+$/.test(p)||p.split('/').some(x=>!x||x==='.'||x==='..')||p.startsWith('/'))process.exit(2);const dst=path.resolve('/work',p);if(!dst.startsWith('/work/'))process.exit(2);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,s,{flag:'wx'});}const r=cp.spawnSync(process.execPath,['--test',...job.tests],{cwd:'/work',env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:'/tmp'},stdio:'ignore',timeout:60000});process.exit(r.status===0?0:1);});`;

const pythonBootstrap = `import json,os,subprocess,sys
raw=sys.stdin.read(1048577)
if len(raw.encode('utf-8'))>1048576: sys.exit(2)
job=json.loads(raw)
for p,s in job['files'].items():
    parts=p.split('/')
    if p.startswith('/') or any(not x or x in ('.','..') for x in parts): sys.exit(2)
    dst=os.path.realpath(os.path.join('/work',p))
    if not dst.startswith('/work/'): sys.exit(2)
    os.makedirs(os.path.dirname(dst),exist_ok=True)
    with open(dst,'x',encoding='utf-8') as f: f.write(s)
env={'PATH':'/usr/local/bin:/usr/bin:/bin','HOME':'/tmp'}
test_files=[t for t in job['tests'] if os.path.basename(t).startswith('test_') or t.endswith('_test.py')]
cmd=[sys.executable,'-m','unittest',*test_files] if test_files else [sys.executable,job['tests'][0]]
r=subprocess.run(cmd,cwd='/work',env=env,timeout=60)
sys.exit(0 if r.returncode==0 else 1)`;

const cppBootstrap = `python3 -c '
import json,os,subprocess,sys
raw=sys.stdin.read(1048577)
if len(raw.encode("utf-8"))>1048576: sys.exit(2)
job=json.loads(raw)
for p,s in job["files"].items():
    parts=p.split("/")
    if p.startswith("/") or any(not x or x in (".","..") for x in parts): sys.exit(2)
    dst=os.path.realpath(os.path.join("/work",p))
    if not dst.startswith("/work/"): sys.exit(2)
    os.makedirs(os.path.dirname(dst),exist_ok=True)
    with open(dst,"x",encoding="utf-8") as f: f.write(s)
env={"PATH":"/usr/local/bin:/usr/bin:/bin","HOME":"/tmp"}
c=subprocess.run(["g++","-std=c++17","-O2","-Wall","-o","/work/a.out",*job["tests"]],cwd="/work",env=env,timeout=45)
if c.returncode!=0: sys.exit(1)
r=subprocess.run(["/work/a.out"],cwd="/work",env=env,timeout=15)
sys.exit(0 if r.returncode==0 else 1)
'`;

export function dockerArguments(image: string, name: string, profile: VerificationProfile = 'node-test') {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9./:_-]*@sha256:[a-f0-9]{64}$/.test(image) || !/^agent-[a-f0-9-]{36}$/.test(name)) throw new Error('Verifier requires an approved, preloaded digest-pinned image');
  const common = ['run', '--pull=never', '--name', name, '--rm', '-i', '--init', '--network=none', '--ipc=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--pids-limit=64', '--memory=256m', '--memory-swap=256m', '--cpus=1', '--ulimit', 'nofile=128:128', '--user=65532:65532', '--log-driver=none', '--tmpfs', '/work:rw,nosuid,nodev,size=32m,mode=1777', '--tmpfs', '/tmp:rw,nosuid,nodev,size=16m,mode=1777', '--workdir=/work'];
  if (profile === 'python-test') return [...common, '--entrypoint=python3', image, '-c', pythonBootstrap];
  if (profile === 'cpp-build') return [...common, '--entrypoint=sh', image, '-c', cppBootstrap];
  return [...common, '--entrypoint=node', image, '-e', nodeBootstrap];
}

export async function runProfileJob(job: VerificationJob, image: string): Promise<{ passed: boolean; output?: string }> {
  const name = `agent-${randomUUID()}`;
  const args = dockerArguments(image, name, job.profile);
  const capture = job.includeOutput === true;
  try {
    return await new Promise<{ passed: boolean; output?: string }>(resolve => {
      const child = spawn('docker', args, { shell: false, stdio: ['pipe', capture ? 'pipe' : 'ignore', capture ? 'pipe' : 'ignore'], windowsHide: true });
      const chunks: Buffer[] = [];
      let bytes = 0;
      const collect = (chunk: Buffer) => {
        if (!capture || bytes >= 2048) return;
        const slice = chunk.subarray(0, 2048 - bytes);
        bytes += slice.byteLength;
        chunks.push(slice);
      };
      child.stdout?.on('data', collect);
      child.stderr?.on('data', collect);
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ passed: false, ...(capture ? { output: redact(Buffer.concat(chunks).toString('utf8')).text.trim() || 'Verification timed out.' } : {}) }); }, 75_000);
      child.once('error', () => { clearTimeout(timer); resolve({ passed: false }); });
      child.once('close', code => {
        clearTimeout(timer);
        const raw = capture ? redact(Buffer.concat(chunks).toString('utf8')).text.trim() : '';
        resolve({ passed: code === 0, ...(capture && raw ? { output: raw } : {}) });
      });
      child.stdin?.on('error', () => {}); child.stdin?.end(JSON.stringify(job));
    });
  } finally {
    // Kill the container even when the CLI timed out/disconnected. Never interpolate a shell command.
    await new Promise<void>(resolve => { const child = spawn('docker', ['rm', '-f', name], { shell: false, stdio: 'ignore', windowsHide: true }); const timer = setTimeout(() => { child.kill(); resolve(); }, 5000); child.once('error', () => { clearTimeout(timer); resolve(); }); child.once('close', () => { clearTimeout(timer); resolve(); }); });
  }
}

export async function runJob(job: VerificationJob, image: string): Promise<boolean> {
  return (await runProfileJob(job, image)).passed;
}

export function startVerifier(env: NodeJS.ProcessEnv = process.env) {
  const token = env.VERIFIER_TOKEN || '', image = env.VERIFIER_IMAGE || '';
  if (token.length < 32) throw new Error('VERIFIER_TOKEN requires 32+ random characters');
  dockerArguments(image, `agent-${randomUUID()}`);
  const images: Record<VerificationProfile, string> = {
    'node-test': image,
    'python-test': env.VERIFIER_PYTHON_IMAGE || '',
    'cpp-build': env.VERIFIER_CPP_IMAGE || '',
  };
  if (images['python-test']) dockerArguments(images['python-test'], `agent-${randomUUID()}`, 'python-test');
  if (images['cpp-build']) dockerArguments(images['cpp-build'], `agent-${randomUUID()}`, 'cpp-build');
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
      const job = validateJob(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      const selectedImage = images[job.profile];
      if (!selectedImage) { res.writeHead(400).end('{}'); return; }
      const result = await runProfileJob(job, selectedImage);
      res.end(JSON.stringify({ version: 1, profile: job.profile, nonce: job.nonce, digest: job.digest, baseSha: job.baseSha, passed: result.passed, ...(result.output ? { output: result.output } : {}) }));
    } catch { res.writeHead(422).end('{}'); } finally { busy = false; }
  });
  server.requestTimeout = 10_000; server.headersTimeout = 5000;
  server.listen(Number(env.VERIFIER_PORT || 8091), '127.0.0.1');
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startVerifier();
