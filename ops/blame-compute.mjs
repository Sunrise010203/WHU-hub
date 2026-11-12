// Offline container program. No repository checkout/config, credentials or network.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export async function computeBlame(job, { objects = '/objects', work = '/work' } = {}) {
  const fail = () => { throw Error('Blame computation rejected'); };
  const hex = (s, n) => typeof s === 'string' && new RegExp(`^[a-f0-9]{${n}}$`).test(s) && !/^0+$/.test(s);
  const keys = (v, expected) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join(',') === expected;
  if (!keys(job, 'blobSha,commitSha,contentHash,lineCount,nonce,path,repo,size,version') || !keys(job.repo, 'id,name,owner,ownerId') || ![job.repo.id, job.repo.ownerId].every(n => Number.isSafeInteger(n) && n > 0) || ![job.repo.owner, job.repo.name].every(s => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(s)) || (job.size === 0) !== (job.lineCount === 0)) fail();
  if (!job || job.version !== 1 || !hex(job.nonce, 48) || !hex(job.commitSha, 40) || !hex(job.blobSha, 40) || !hex(job.contentHash, 64) || typeof job.path !== 'string' || !job.path || Buffer.byteLength(job.path) > 2048 || Buffer.from(job.path).toString('utf8') !== job.path || /[\\\x00-\x1f\x7f-\x9f]/.test(job.path) || job.path.startsWith('/') || /^[a-zA-Z]:/.test(job.path) || job.path.split('/').some(p => !p || p === '.' || p === '..') || !Number.isSafeInteger(job.size) || job.size < 0 || job.size > 65536 || !Number.isSafeInteger(job.lineCount) || job.lineCount < 0 || job.lineCount > 2000 || !job.repo) fail();
  if (fs.existsSync(path.join(objects, 'info/alternates')) || fs.existsSync(path.join(objects, 'info/http-alternates'))) fail();
  fs.mkdirSync(work, { recursive: true }); const meta = path.join(work, 'meta'), empty = path.join(work, 'empty'); fs.mkdirSync(empty);
  const env = {};
  for (const k of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR']) if (process.env[k]) env[k] = process.env[k];
  const nil = process.platform === 'win32' ? 'NUL' : '/dev/null';
  Object.assign(env, { HOME: work, USERPROFILE: work, XDG_CONFIG_HOME: work, TMP: work, TEMP: work, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_SYSTEM: nil, GIT_CONFIG_GLOBAL: nil, GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: '', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_LITERAL_PATHSPECS: '1' });
  const deadline = Date.now() + 20000;
  const run = args => { const timeout = Math.min(5000, deadline - Date.now()); if (timeout <= 0) fail(); return execFileSync('git', ['--no-pager', '-c', 'core.hooksPath=' + empty, '-c', 'init.templateDir=' + empty, '-c', 'core.autocrlf=false', '-c', 'core.fsmonitor=false', '-c', 'protocol.allow=never', '-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '--git-dir=' + meta, ...args], { env, cwd: work, shell: false, windowsHide: true, timeout, maxBuffer: 2 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }); };
  run(['init', '--bare', '--quiet']); env.GIT_OBJECT_DIRECTORY = objects;
  const decode = bytes => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const entry = decode(run(['ls-tree', '--full-tree', '-z', job.commitSha, '--', job.path]));
  const match = /^(100644|100755) blob ([a-f0-9]{40})\t([^\0]+)\0$/.exec(entry); if (!match || match[2] !== job.blobSha || match[3] !== job.path) fail();
  const bytes = run(['cat-file', 'blob', job.blobSha]); if (bytes.length !== job.size || bytes.includes(0)) fail(); const body = decode(bytes);
  if (createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex') !== job.blobSha || createHash('sha256').update(bytes).digest('hex') !== job.contentHash) fail();
  const text = body ? body.split('\n') : []; if (body.endsWith('\n')) text.pop(); if (text.length !== job.lineCount) fail();
  const history = decode(run(['rev-list', '--max-count=129', job.commitSha, '--'])).trim().split('\n');
  if (history.length > 128 || history[0] !== job.commitSha || history.some(s => !hex(s, 40)) || new Set(history).size !== history.length) fail(); const ancestors = new Set(history);
  const raw = decode(run(['blame', '--line-porcelain', '--no-textconv', '--no-progress', job.commitSha, '--', job.path]));
  const rows = raw ? raw.split('\n') : []; if (raw && rows.pop() !== '') fail(); const lines = [];
  for (let i = 0; i < rows.length;) {
    const h = /^([a-f0-9]{40}) ([1-9]\d*) ([1-9]\d*)(?: ([1-9]\d*))?$/.exec(rows[i++]); if (!h || !ancestors.has(h[1]) || Number(h[3]) !== lines.length + 1) fail();
    while (i < rows.length && !rows[i].startsWith('\t')) { if (/^[a-f0-9]{40} /.test(rows[i])) fail(); i++; }
    if (i >= rows.length || rows[i++].slice(1) !== text[lines.length] || lines.length >= job.lineCount) fail(); lines.push({ line: lines.length + 1, commitSha: h[1] });
  }
  if (lines.length !== job.lineCount) fail();
  const jobHash = createHash('sha256').update(JSON.stringify([job.version, job.nonce, [job.repo.id, job.repo.ownerId, job.repo.owner, job.repo.name], job.commitSha, job.path, job.blobSha, job.contentHash, job.size, job.lineCount])).digest('hex');
  return { version: 1, nonce: job.nonce, jobHash, complete: true, lines };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { const chunks = []; let size = 0; for await (const chunk of process.stdin) { size += chunk.length; if (size > 8192) throw Error(); chunks.push(chunk); } const result = await computeBlame(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))); process.stdout.write(JSON.stringify(result)); }
  catch { process.exitCode = 2; } // No raw Git stderr, private paths/content or metadata escape.
}
