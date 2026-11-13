import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
if (args.some(arg => !['--with-browser-regression'].includes(arg))) throw Error('Supported option: --with-browser-regression');
const output = join(root, '.runtime', `c-acceptance-${Date.now()}`);
mkdirSync(output, { recursive: true, mode: 0o700 });
const sourceSnapshot = () => {
  const git = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (git.status !== 0) throw Error('Git inventory unavailable');
  const files = git.stdout.trim().split(/\r?\n/).filter(file => /^(?:src|server|shared|scripts|ops)\//.test(file) || /^(?:package(?:-lock)?\.json|tsconfig\.json|playwright.*\.ts|vite\.config\.ts)$/.test(file)).sort();
  const hashes = files.map(file => `${file}\0${createHash('sha256').update(readFileSync(join(root, file))).digest('hex')}`);
  return { digest: createHash('sha256').update(hashes.join('\n')).digest('hex'), files: files.length };
};
const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).stdout.trim();
const baseline = sourceSnapshot();
let finished = false;
const steps: { name: string; result: string; exitCode: number | null; durationMs: number }[] = [];
const report = () => writeFileSync(join(output, 'summary.json'), JSON.stringify({ version: 1, timestamp: new Date().toISOString(), baseCommit: commit, sourceSnapshot: baseline, finalSourceSnapshot: sourceSnapshot(), steps, complete: finished && steps.length > 0 && steps.every(s => s.result === 'PASS') && baseline.digest === sourceSnapshot().digest, scope: 'C_CORE_REAL_SCOPED_ACCEPTANCE_NOT_ALL_PLATFORM_CAPABILITIES', agentRuntime: 'BLOCKED: operator reports no Linux VM; no real model or user code execution', productionAcceptance: false }, null, 2), { mode: 0o600 });
const run = async (name: string, command: string[], env: NodeJS.ProcessEnv = {}, continueOnFailure = false) => {
  const start = Date.now();
  console.log(`C acceptance: ${name}`);
  const log = join(output, name + '.log');
  writeFileSync(log, '', { flag: 'wx', mode: 0o600 });
  const code = await new Promise<number | null>((done, reject) => {
    const child = spawn(process.execPath, command, { cwd: root, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', chunk => appendFileSync(log, chunk)); child.stderr.on('data', chunk => appendFileSync(log, chunk));
    child.once('error', reject); child.once('close', done);
  });
  steps.push({ name, result: code === 0 ? 'PASS' : 'FAIL', exitCode: code, durationMs: Date.now() - start });
  report();
  if (code !== 0 && !continueOnFailure) throw Error(`${name} failed; inspect the private run log (do not publish raw logs)`);
  if (baseline.digest !== sourceSnapshot().digest) throw Error('Source changed during acceptance');
};
const portFree = (port: number) => new Promise<void>((done, reject) => { const server = net.createServer(); server.once('error', () => reject(Error('Dedicated acceptance port unavailable'))); server.listen(port, '127.0.0.1', () => server.close(() => done())); });
try {
  const exe = join(root, '.runtime/native-gitea/gitea-28.2.0-windows-amd64.exe');
  if (!existsSync(exe)) throw Error('Provide the verified Gitea 28.2.0 executable in the documented dedicated path; no automatic download');
  const checksumFile = exe + '.sha256';
  if (!existsSync(checksumFile) || !readFileSync(checksumFile, 'utf8').trim().startsWith(createHash('sha256').update(readFileSync(exe)).digest('hex'))) throw Error('Gitea executable checksum mismatch');
  const giteaPort = Number(process.env.C_ACCEPT_GITEA_PORT || 4790), portalPort = Number(process.env.C_ACCEPT_PORTAL_PORT || 4791);
  if (![giteaPort, portalPort].every(p => Number.isInteger(p) && p > 1024 && p <= 65535) || giteaPort === portalPort) throw Error('Invalid acceptance ports');
  await portFree(giteaPort); await portFree(portalPort);
  await run('service-tests', ['--import', 'tsx', '--test', 'server/**/*.test.ts']);
  await run('typecheck', ['node_modules/typescript/bin/tsc', '--noEmit']);
  await run('build', ['node_modules/vite/bin/vite.js', 'build']);
  if (args.includes('--with-browser-regression')) {
    const testPort = 4792, pagesPort = 4793;
    await portFree(testPort); await portFree(pagesPort);
    // Override the historical JSON reporter/output: prior committed evidence stays intact.
    await run('browser-regression', ['node_modules/@playwright/test/cli.js', 'test', '--reporter=line', '--output=' + join(output, 'browser-artifacts')], { CI: '1', TEST_PORT: String(testPort), UI_EVIDENCE_DIR: join(output, 'ui-screenshots'), COLLAB_EVIDENCE_DIR: join(output, 'collaboration-screenshots') }, true);
    await run('campus-regression', ['node_modules/@playwright/test/cli.js', 'test', '--config', 'playwright.campus.config.ts', '--reporter=line', '--output=' + join(output, 'campus-artifacts')], { CI: '1', TEST_PORT: String(testPort), PAGES_PORT: String(pagesPort), UI_EVIDENCE_DIR: join(output, 'campus-screenshots'), COLLAB_EVIDENCE_DIR: join(output, 'campus-collaboration-screenshots') }, true);
  }
  const env = { ISOLATED_GITEA_PORT: String(giteaPort), ISOLATED_PORTAL_PORT: String(portalPort) };
  for (const [name, options] of [
    ['two-role-core', ['--integrated-roles-portal']],
    ['pages-public-eligibility', ['--pages-eligibility-portal']],
    ['account-session-revocation', ['--account-portal']],
    ['lifecycle-channels-managed-recovery', ['--repository-lifecycle', '--c-channels', '--c-runtime-recovery']],
  ] as const) await run(name, ['--import', 'tsx', 'scripts/verify-collaboration.ts', ...options], env);
  finished = true; report();
  if (steps.some(step => step.result !== 'PASS')) { console.error(`C run finished with failures. Private summary: ${join(output, 'summary.json')}`); process.exitCode = 1; }
  else console.log(`C scoped acceptance passed. Private summary: ${join(output, 'summary.json')}`);
} catch {
  // Configuration values and native errors stay in private per-step logs.
  report(); console.error(`C acceptance incomplete. Private summary: ${join(output, 'summary.json')}`); process.exitCode = 1;
}
