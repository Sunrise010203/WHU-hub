// Exercise the compiled site and its API together, without a nested dev server.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.TEST_PORT || '4180';
const build = spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit', windowsHide: true });
if (build.status !== 0) process.exit(build.status || 1);
const child = spawn(process.execPath, [path.join(root, 'node_modules/tsx/dist/cli.mjs'), 'server/index.ts'], {
  cwd: root, stdio: 'inherit', windowsHide: true,
  env: { ...process.env, MODE: 'demo', NODE_ENV: 'development', HOST: '127.0.0.1', PORT: port, PORTAL_ORIGIN: `http://127.0.0.1:${port}` }
});
process.on('SIGINT', () => child.kill()); process.on('SIGTERM', () => child.kill());
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
