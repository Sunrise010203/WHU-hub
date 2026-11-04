import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const credentialsFile = path.join(root, '.runtime/native-gitea/local-credentials.json');
const url = 'http://127.0.0.1:4280';
const children = new Set();
let stopping = false;
function stop() {
  if (stopping) return; stopping = true;
  for (const child of children) {
    if (!child.pid || child.exitCode !== null) continue;
    if (process.platform === 'win32') spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else child.kill('SIGTERM');
  }
}
process.on('SIGINT', stop); process.on('SIGTERM', stop);
function start(args, env = {}, executable = process.execPath, service = false) {
  const child = spawn(executable, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'inherit', windowsHide: true });
  children.add(child);
  child.on('error', () => { process.exitCode = 1; stop(); });
  child.on('exit', code => { children.delete(child); if (!stopping && (code || service)) { process.exitCode = code || 1; stop(); } });
  return child;
}
async function run(args, executable) {
  const child = start(args, {}, executable);
  await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error('准备步骤未完成，请查看上方提示。'))); });
}
const portInUse = port => new Promise(resolve => {
  const socket = net.connect({ host: '127.0.0.1', port });
  socket.setTimeout(1500);
  const done = result => { socket.destroy(); resolve(result); };
  socket.once('connect', () => done(true)); socket.once('error', () => done(false)); socket.once('timeout', () => done(true));
});
async function portalReady() {
  try {
    const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000), redirect: 'error' });
    const data = await response.json();
    return response.ok && data.service === 'luojia-forge' && data.mode === 'gitea';
  } catch { return false; }
}
async function giteaReady() {
  try {
    const credentials = JSON.parse(fs.readFileSync(credentialsFile, 'utf8'));
    const response = await fetch('http://127.0.0.1:3180/api/v1/user', { redirect: 'error', signal: AbortSignal.timeout(2000), headers: { Authorization: `Basic ${Buffer.from(`${credentials.admin.login}:${credentials.admin.password}`).toString('base64')}` } });
    const user = await response.json();
    return response.ok && user.login === credentials.admin.login && user.is_admin === true;
  } catch { return false; }
}
async function waitFor(check, label, child) {
  const deadline = Date.now() + 60000;
  while (!stopping && Date.now() < deadline) {
    if (await check()) return;
    if (child?.exitCode !== null && child?.exitCode !== undefined) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error(`${label}未能启动。请保留窗口中的提示，不要删除已有项目数据。`);
}
function openBrowser() {
  if (process.argv.includes('--no-browser')) return;
  const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' });
  browser.on('error', () => console.log(`请在浏览器打开 ${url}`));
}
try {
  if (process.platform !== 'win32') throw new Error('此入口用于 Windows 本机测试，其他环境请按运行说明接入 Gitea。');
  const coreRunning = await portInUse(3180), portalRunning = await portInUse(4280);
  if (coreRunning && !await giteaReady()) throw new Error('3180 端口已有其他服务，或与本项目账号不匹配。未改动该服务。');
  if (portalRunning && !await portalReady()) throw new Error('4280 端口已有其他服务。请先确认该服务用途；本工具不会停止它。');
  if (!portalRunning) {
    console.log('正在检查并生成最新网页，请稍候…');
    await run([path.join(root, 'node_modules/typescript/bin/tsc'), '--noEmit']);
    await run([path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn']);
  }
  if (!coreRunning) {
    const executable = path.join(root, '.runtime/native-gitea/gitea-28.2.0-windows-amd64.exe');
    if (!fs.existsSync(executable)) {
      console.log('首次使用，正在从官方来源下载并校验代码服务，请保持网络连接…');
      await run(['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts/download-gitea.ps1')], 'powershell.exe');
    }
    console.log('1/3 正在启动代码存储与协作服务…');
    const core = start([path.join(root, 'scripts/native-gitea.mjs')], {}, process.execPath, true);
    await waitFor(giteaReady, '代码协作服务', core);
  }
  const credentials = JSON.parse(fs.readFileSync(credentialsFile, 'utf8'));
  if (!credentials.repo || !credentials.users?.lin || !credentials.users?.zhou || !credentials.users?.chen) {
    console.log('2/3 首次准备本机测试账号与示例项目…');
    await run([path.join(root, 'scripts/seed-native.mjs')]);
    await run([path.join(root, 'scripts/apply-local-theme.mjs')]);
  }
  if (!portalRunning) {
    console.log('3/3 正在启动平台网页…');
    const portal = start([path.join(root, 'scripts/live-portal.mjs')], {}, process.execPath, true);
    await waitFor(portalReady, '平台网页', portal);
  }
  console.log(`\n真实协作测试已就绪：${url}\n可创建并保存项目；不是学校正式服务，学校统一登录尚未接入。\n登录账号请双击“查看本机测试账号.cmd”。请保留启动窗口。\n已有服务会复用；本次启动不会重新授权成员或重置已有项目。`);
  openBrowser();
} catch (error) {
  console.error(`\n${error.message}`); process.exitCode = 1; stop();
}
