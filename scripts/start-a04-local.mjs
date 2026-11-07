import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { root, work, portal, credentials, nativeApi } from './a04-local-common.mjs';

const nativeWork = path.join(root, '.runtime/native-gitea');
const children = new Set();
let stopping = false;
function stop() { if (stopping) return; stopping = true; for (const child of children) if (child.exitCode === null) child.kill('SIGTERM'); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);
function start(exe, args, env = {}) {
  const child = spawn(exe, args, { cwd: root, env: { ...process.env, ...env }, windowsHide: true, stdio: 'inherit' }); children.add(child);
  child.on('exit', code => { children.delete(child); if (!stopping) { process.exitCode = code || 1; stop(); } });
  child.on('error', () => { console.error('本机服务未能启动，请检查本地日志。'); process.exitCode = 1; stop(); });
  return child;
}
const portInUse = port => new Promise(resolve => { const socket = net.connect(port, '127.0.0.1'); socket.setTimeout(1500); const done = value => { socket.destroy(); resolve(value); }; socket.once('connect', () => done(true)); socket.once('error', () => done(false)); socket.once('timeout', () => done(true)); });
async function healthy() { try { return (await (await fetch(`${portal}/local-a04/health`, { signal: AbortSignal.timeout(1500), redirect: 'error' })).json()).profile === 'A04_LOCAL_REAL'; } catch { return false; } }
async function wait(check, child, label) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline && !stopping) { try { if (await check()) return; } catch {} if (child.exitCode !== null) break; await new Promise(resolve => setTimeout(resolve, 400)); }
  throw Error(`${label}未就绪；已有数据库未被重置。`);
}
try {
  if (await portInUse(4484)) { if (await healthy()) { console.log(`A-04 真实本机预览已运行：${portal}`); process.exit(0); } throw Error('4484 已有其他预览。请先确认并停止旧的示例预览；本脚本不会停止未知服务。'); }
  const local = credentials(); fs.mkdirSync(work, { recursive: true });
  const git = (spawnSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).stdout || '').trim().split(/\r?\n/).find(value => value && fs.existsSync(value));
  if (!git || spawnSync(git, ['--version'], { windowsHide: true }).status !== 0) throw Error('未找到可用 Git for Windows；不会自动安装。');
  fs.writeFileSync(path.join(work, 'runtime.json'), JSON.stringify({ git, node: process.execPath }, null, 2));
  if (!process.argv.includes('--no-build')) {
    for (const args of [['node_modules/typescript/bin/tsc', '--noEmit'], ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn']]) if (spawnSync(process.execPath, args, { cwd: root, windowsHide: true, stdio: 'inherit' }).status !== 0) throw Error('本地构建失败，未切换服务。');
  }
  if (!await portInUse(3180)) {
    if (!fs.existsSync(path.join(nativeWork, 'data/gitea.db')) || !fs.existsSync(path.join(nativeWork, 'app.ini'))) throw Error('已有 Gitea 数据库或配置缺失，未创建替代实例。');
    if (!fs.existsSync(path.join(work, 'backup.json'))) {
      const backup = path.join(work, `before-first-start-${Date.now()}`); fs.mkdirSync(backup);
      for (const entry of ['data', 'repositories', 'app.ini', 'local-credentials.json']) if (fs.existsSync(path.join(nativeWork, entry))) fs.cpSync(path.join(nativeWork, entry), path.join(backup, entry), { recursive: true });
      fs.writeFileSync(path.join(work, 'backup.json'), JSON.stringify({ time: new Date().toISOString(), path: backup, offline: true }, null, 2));
    }
    const child = start(path.join(nativeWork, 'gitea-28.2.0-windows-amd64.exe'), ['web', '--work-path', nativeWork, '--config', path.join(nativeWork, 'app.ini')], { PATH: `${path.resolve(path.dirname(git), '../bin')};${process.env.PATH}` });
    fs.writeFileSync(path.join(work, 'gitea.pid.json'), JSON.stringify({ pid: child.pid, port: 3180, workPath: nativeWork }));
    await wait(async () => (await nativeApi('/user', local.admin)).login === local.admin.login, child, 'Gitea');
  }
  const admin = await nativeApi('/user', local.admin);
  if (admin.login !== local.admin.login || !admin.is_admin) throw Error('3180 与本机预期身份不符，未配置门户。');
  const oauthFile = path.join(work, 'oauth.json');
  if (!fs.existsSync(oauthFile)) {
    const app = await nativeApi('/user/applications/oauth2', local.admin, 'POST', { name: '珞珈代码 · A04 本机验收4484', redirect_uris: [`${portal}/auth/callback`], confidential_client: true });
    if (!app.client_id || !app.client_secret) throw Error('OAuth 返回不完整，请检查本地应用列表；未自动重试。');
    fs.writeFileSync(oauthFile, JSON.stringify({ id: app.id, clientId: app.client_id, clientSecret: app.client_secret }, null, 2), { mode: 0o600 });
  }
  const child = start(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/a04-local-server.ts']);
  await wait(healthy, child, '真实门户');
  console.log(`本地真实验收已就绪：${portal}\n账号请使用“查看本机测试账号.cmd”。不会同步 GitHub 或 CloudBase。`);
} catch (error) { console.error(error instanceof Error ? error.message : '本地启动失败'); process.exitCode = 1; stop(); }
