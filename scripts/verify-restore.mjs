import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const native = path.join(root, '.runtime/native-gitea');
const exe = path.join(native, 'gitea-28.2.0-windows-amd64.exe');
const isListening = port => new Promise(resolve => { const socket = net.connect(port, '127.0.0.1'); socket.once('connect', () => { socket.destroy(); resolve(true); }); socket.once('error', () => resolve(false)); });
if (await isListening(3180)) throw new Error('请先核实并停止本任务的 Gitea 进程，再执行离线备份。');
if (await isListening(3182)) throw new Error('恢复验证端口 3182 已被占用，未启动或修改该服务。');
const began = Date.now(), stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backup = path.join(root, '.runtime/backups', stamp);
const restored = path.join(root, '.runtime/restored', stamp);
fs.mkdirSync(backup, { recursive: true });
for (const name of ['app.ini', 'local-credentials.json', 'repositories', 'data', 'custom']) {
  const from = path.join(native, name);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(backup, name), { recursive: true, dereference: false });
}
const manifest = [];
function hashes(dir, prefix = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = path.join(prefix, entry.name), absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) hashes(absolute, relative);
    else if (entry.isFile()) manifest.push({ path: relative, bytes: fs.statSync(absolute).size, sha256: createHash('sha256').update(fs.readFileSync(absolute)).digest('hex') });
  }
}
hashes(backup);
fs.cpSync(backup, restored, { recursive: true });
for (const item of manifest) {
  if (createHash('sha256').update(fs.readFileSync(path.join(restored, item.path))).digest('hex') !== item.sha256) throw new Error('恢复副本文件校验失败。');
}
fs.writeFileSync(path.join(backup, 'manifest.json'), JSON.stringify(manifest, null, 2));
// The original stays stopped during this standalone drill. Restart it in a
// retained terminal with `node scripts/native-gitea.mjs` after the drill.
const configPath = path.join(restored, 'app.ini');
let config = fs.readFileSync(configPath, 'utf8');
config = config.replaceAll(native.replaceAll('\\', '/'), restored.replaceAll('\\', '/')).replaceAll(native, restored);
config = config.replaceAll('HTTP_PORT = 3180', 'HTTP_PORT = 3182').replaceAll('http://127.0.0.1:3180/', 'http://127.0.0.1:3182/');
fs.writeFileSync(configPath, config, { mode: 0o600 });
const env = { ...process.env, PATH: `C:\\Users\\Lenovo\\Git\\bin;${process.env.PATH}` };
const regenerated = spawnSync(exe, ['admin', 'regenerate', 'hooks', '--work-path', restored, '--config', configPath], { cwd: restored, env, encoding: 'utf8', windowsHide: true });
if (regenerated.status !== 0) throw new Error('恢复后重建 Git 钩子失败，请检查本地日志。');
const recovery = spawn(exe, ['web', '--work-path', restored, '--config', configPath], { cwd: restored, env, stdio: 'ignore', windowsHide: true });
const secrets = JSON.parse(fs.readFileSync(path.join(restored, 'local-credentials.json'), 'utf8'));
const authorization = `Basic ${Buffer.from(`${secrets.users.lin.login}:${secrets.users.lin.password}`).toString('base64')}`;
async function api(url) {
  const response = await fetch(`http://127.0.0.1:3182/api/v1${url}`, { headers: { Authorization: authorization }, redirect: 'manual' });
  if (!response.ok) throw new Error(`恢复实例 API ${url}: HTTP ${response.status}`);
  return response.json();
}
try {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await isListening(3182)) break;
    if (attempt === 79) throw new Error('恢复实例启动超时。');
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  const repo = secrets.repo.name;
  const user = await api('/user');
  if (user.login !== 'lin') throw new Error('恢复后账号验证失败。');
  const metadata = await api(`/repos/lin/${repo}`);
  if (!metadata.private) throw new Error('恢复后私有权限不一致。');
  const file = await api(`/repos/lin/${repo}/contents/src/main.py`);
  if (!Buffer.from(file.content, 'base64').toString().includes('def greeting')) throw new Error('恢复后文件内容不一致。');
  const issues = await api(`/repos/lin/${repo}/issues?state=all`);
  const pulls = await api(`/repos/lin/${repo}/pulls?state=all`);
  if (!issues.length || !pulls.some(pr => pr.merged)) throw new Error('恢复后讨论或审核记录缺失。');
  const checkout = path.join(restored, 'verification-checkout');
  const gitEnv = { ...env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: `Authorization: ${authorization}`, GIT_TERMINAL_PROMPT: '0' };
  function git(args, cwd) { const result = spawnSync('C:/Users/Lenovo/Git/cmd/git.exe', args, { cwd, env: gitEnv, encoding: 'utf8', windowsHide: true }); if (result.status !== 0) throw new Error(`恢复实例 Git ${args[0]} 失败：${(result.stderr || '').replaceAll(authorization, '[REDACTED]')}`); }
  git(['clone', `http://127.0.0.1:3182/lin/${repo}.git`, checkout]);
  fs.writeFileSync(path.join(checkout, 'restore-verification.txt'), `Restore verified at ${new Date().toISOString()}\n`);
  git(['add', 'restore-verification.txt'], checkout);
  git(['-c', 'user.name=Restore verification', '-c', 'user.email=restore@example.invalid', 'commit', '-m', 'verify restored Git write'], checkout);
  git(['push', 'origin', 'main'], checkout);
  const report = { timestamp: new Date().toISOString(), status: 'PASS', environment: 'isolated local Windows Gitea 28.2.0 + SQLite; offline full copy, independent recovery port', originalStoppedDuringCopy: true, sha256VerifiedFiles: manifest.length, copiedBytes: manifest.reduce((sum, file) => sum + file.bytes, 0), elapsedSeconds: (Date.now() - began) / 1000, checks: ['account login via authenticated API', 'private visibility preserved', 'source content readable', 'Issue and merged PR preserved', 'Git hooks regenerated for recovery directory', 'HTTP Git clone, commit and push'], exclusions: ['production PostgreSQL', 'LFS and attachments not populated in fixture', 'formal production RPO/RTO', 'school identity'] };
  fs.writeFileSync(path.join(root, 'docs/evidence/local-restore.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { recovery.kill(); console.log('独立恢复验证结束。请在独立终端运行 node scripts/native-gitea.mjs 恢复原实例。'); }
