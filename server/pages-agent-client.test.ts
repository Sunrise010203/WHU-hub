import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app';

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}

test('Windows PowerShell pairs once, anonymously verifies the upload, and reuses protected credentials', { skip: process.platform !== 'win32', timeout: 55_000 }, async t => {
  const work = await mkdtemp(join(tmpdir(), 'whu-pages-agent-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const portalPort = await freePort(), publicPort = await freePort();
  assert.notEqual(portalPort, publicPort);
  const origin = `http://127.0.0.1:${portalPort}`, pagesOrigin = `http://127.0.0.1:${publicPort}`;
  const app = await createApp({ staticRoot: false, env: { MODE: 'demo', NODE_ENV: 'test', WEB_PAGES_AGENT_ENABLED: 'true', PORTAL_ORIGIN: origin, PAGES_ORIGIN: pagesOrigin } });
  t.after(() => app.close());
  await app.listen({ host: '127.0.0.1', port: portalPort });
  const initial = await app.inject('/api/portal/v1/me');
  const cookie = (r: typeof initial) => String(r.headers['set-cookie']).split(';')[0];
  const logged = await app.inject({ method: 'POST', url: '/auth/demo', headers: { origin, cookie: cookie(initial), 'x-csrf-token': initial.json().csrfToken }, payload: { login: 'lin' } });
  assert.equal(logged.statusCode, 200);
  const browser = { origin, cookie: cookie(logged), 'x-csrf-token': logged.json().csrfToken };
  const artifact = join(work, 'index.html');
  const script = await readFile(new URL('../scripts/pages-agent-deploy.ps1', import.meta.url), 'utf8');
  const psLiteral = (value: string) => `'${value.replace(/'/g, "''")}'`;
  const run = (active: string | null, onCode?: (code: string) => Promise<void>) => {
    const command = `if ($env:OS -ne 'Windows_NT' -or $env:LOCALAPPDATA -cne ${psLiteral(work)}) { throw 'Isolated profile environment not set.' }; & {\n${script}\n} -Portal ${psLiteral(origin)} -RepositoryId 1 -Artifact ${psLiteral(artifact)} -ExpectedActiveId '${active ?? 'none'}' -ExpectedSourceRevision 'none'${active ? ' -AllowReplace' : ''}`;
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], {
      windowsHide: true, env: { ...process.env, LOCALAPPDATA: work },
    });
    t.signal.addEventListener('abort', () => proc.kill(), { once: true });
    let output = '', errors = '', paired: Promise<void> | undefined;
    proc.stdout.setEncoding('utf8').on('data', data => {
      output += data;
      const code = /enter ([A-F0-9]{12})\./.exec(output)?.[1];
      if (code && !paired && onCode) { paired = onCode(code); void paired.catch(() => proc.kill()); }
    });
    proc.stderr.setEncoding('utf8').on('data', data => { errors += data; });
    const guard = setTimeout(() => proc.kill(), 23_000);
    return once(proc, 'close').then(async ([status]) => {
      clearTimeout(guard);
      await paired;
      assert.equal(status, 0, `PowerShell failed (pairing marker: ${output.includes('PAIR:')}, pairing handled: ${!!paired}). ${errors.replace(/pg[ad]_[\w-]+/g, '[redacted]')}`);
      assert.equal(/PAIR:/.test(output), !!onCode);
      assert.ok(!/pga_|pgd_/.test(output + errors), 'Terminal must not print credentials.');
      assert.ok(!/Could not save|Protected credentials are unavailable/.test(output + errors), 'The isolated Windows profile must be able to save protected credentials.');
      return JSON.parse(output.trim().split(/\r?\n/).at(-1)!);
    });
  };
  await writeFile(artifact, '<!doctype html><h1>Windows Agent first page</h1>');
  const first = await run(null, async userCode => {
    for (const action of ['preview', 'bind']) {
      const result = await app.inject({ method: 'POST', url: `/api/portal/v1/pages-agent/device/${action}`, headers: browser, payload: { userCode } });
      assert.equal(result.statusCode, 200, result.body);
    }
  });
  assert.equal(first.url, pagesOrigin + '/s/1/');
  assert.match(await (await fetch(first.url)).text(), /Windows Agent first page/);
  const cacheFile = join('WHU-hub', 'PagesAgent', Buffer.from(`${origin}/1`).toString('base64url') + '.dpapi');
  const names = await readdir(work, { recursive: true });
  assert.ok(names.includes(cacheFile), `Expected an isolated credential cache, found ${names.join(', ')}.`);
  const cached = await readFile(join(work, cacheFile));
  assert.ok(cached.length > 47 && !cached.includes('pga_'), 'The cache must not contain a raw token.');
  await writeFile(artifact, '<!doctype html><h1>Windows Agent second page</h1>');
  const second = await run(first.deploymentId);
  assert.equal(second.url, first.url);
  assert.notEqual(second.deploymentId, first.deploymentId);
  assert.match(await (await fetch(second.url)).text(), /Windows Agent second page/);
});
