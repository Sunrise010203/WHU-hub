import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = path.join(root, '.runtime/native-gitea');
const exe = path.join(work, 'gitea-28.2.0-windows-amd64.exe');
if (!fs.existsSync(exe)) throw new Error('请先运行 scripts/download-gitea.ps1');
const alreadyRunning = await new Promise(resolve => { const socket = net.connect(3180, '127.0.0.1'); socket.once('connect', () => { socket.destroy(); resolve(true); }); socket.once('error', () => resolve(false)); });
if (alreadyRunning) { console.log('3180 端口已有服务，请直接使用现有实例；未修改运行中的配置。'); process.exit(0); }
const gitLocations = process.env.LOCAL_GIT_PATH ? [process.env.LOCAL_GIT_PATH] : (spawnSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).stdout || '').trim().split(/\r?\n/);
const gitExecutable = gitLocations.find(filename => filename && fs.existsSync(filename));
if (!gitExecutable || spawnSync(gitExecutable, ['--version'], { windowsHide: true }).status !== 0) throw new Error('未找到 Git。请先安装 Git for Windows，然后重新双击启动。');
const gitBin = path.resolve(path.dirname(gitExecutable), '../bin');
if (!fs.existsSync(path.join(gitBin, 'sh.exe'))) throw new Error('当前 Git 安装缺少 sh.exe，请完整安装 Git for Windows 后重试。');
const credentialsFile = path.join(work, 'local-credentials.json');
const fresh = !fs.existsSync(credentialsFile);
const secret = () => randomBytes(32).toString('hex');
const credentials = fresh ? { admin: { login: 'local-admin', password: secret() }, secret: secret(), internalToken: secret() } : JSON.parse(fs.readFileSync(credentialsFile, 'utf8'));
fs.writeFileSync(credentialsFile, JSON.stringify(credentials, null, 2), { mode: 0o600 });
const ini = path.join(work, 'app.ini');
const unix = value => value.replaceAll('\\', '/');
const config = `APP_NAME = 珞珈代码 · 本地验证\nRUN_MODE = prod\nWORK_PATH = ${unix(work)}\n\n[database]\nDB_TYPE = sqlite3\nPATH = ${unix(path.join(work, 'data/gitea.db'))}\n\n[repository]\nROOT = ${unix(path.join(work, 'repositories'))}\nDEFAULT_PRIVATE = private\n\n[server]\nPROTOCOL = http\nDOMAIN = 127.0.0.1\nHTTP_ADDR = 127.0.0.1\nHTTP_PORT = 3180\nROOT_URL = http://127.0.0.1:3180/\nAPP_DATA_PATH = ${unix(path.join(work, 'data'))}\nDISABLE_SSH = true\nLFS_START_SERVER = false\nOFFLINE_MODE = true\n\n[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${credentials.secret}\nINTERNAL_TOKEN = ${credentials.internalToken}\n\n[service]\nDISABLE_REGISTRATION = true\nREQUIRE_SIGNIN_VIEW = true\nDEFAULT_KEEP_EMAIL_PRIVATE = true\n\n[actions]\nENABLED = false\n\n[git]\nPATH = ${unix(gitExecutable)}\n\n[repository]\nSCRIPT_TYPE = sh\nROOT = ${unix(path.join(work, 'repositories'))}\nDEFAULT_PRIVATE = private\n\n[log]\nMODE = file\nROOT_PATH = ${unix(path.join(work, 'log'))}\nLEVEL = Warn\n`;
fs.writeFileSync(ini, config + '\n[ui]\nTHEMES = gitea-auto,gitea-light,gitea-dark,luojia\nDEFAULT_THEME = luojia\n', { mode: 0o600 });
const customPublic = path.join(root, 'ops/gitea-custom/public');
if (fs.existsSync(customPublic)) fs.cpSync(customPublic, path.join(work, 'custom/public'), { recursive: true });
const customOptions = path.join(root, 'ops/gitea-custom/options');
if (fs.existsSync(customOptions)) fs.cpSync(customOptions, path.join(work, 'custom/options'), { recursive: true });
const nativePortalOrigin = process.env.NATIVE_PORTAL_ORIGIN || 'http://127.0.0.1:4280';
if (new URL(nativePortalOrigin).origin !== nativePortalOrigin) throw new Error('NATIVE_PORTAL_ORIGIN 必须是网站来源地址，不包含路径。');
const customTemplates = path.join(work, 'custom/templates/custom');
fs.mkdirSync(customTemplates, { recursive: true });
const themeCss = fs.readFileSync(path.join(customPublic, 'assets/css/theme-luojia.css'));
const themeRevision = createHash('sha256').update(themeCss).digest('hex').slice(0, 16);
// Existing clients can retain theme-luojia.css for six hours. A new URL must
// carry the complete palette so updates also reach browsers with that cache.
fs.writeFileSync(path.join(work, 'custom/public/assets/css', `luojia-palette-${themeRevision}.css`), themeCss);
for (const filename of ['extra_links.tmpl', 'extra_tabs.tmpl', 'header.tmpl']) {
  const source = fs.readFileSync(path.join(root, 'ops/gitea-custom/templates/custom', filename + '.example'), 'utf8');
  fs.writeFileSync(path.join(customTemplates, filename), source.replaceAll('__PORTAL_ORIGIN__', nativePortalOrigin).replaceAll('__THEME_REVISION__', themeRevision));
}
const common = ['--work-path', work, '--config', ini];
const childEnv = { ...process.env, PATH: `${gitBin};${process.env.PATH}` };
function run(args) {
  const result = spawnSync(exe, [...args, ...common], { cwd: work, env: childEnv, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`Gitea 初始化失败，查看本地日志。${result.stderr || result.stdout}`.replaceAll(credentials.admin.password, '[REDACTED]'));
}
run(['migrate']);
if (fresh) run(['admin', 'user', 'create', '--username', credentials.admin.login, '--password', credentials.admin.password, '--email', 'local-admin@example.invalid', '--admin', '--must-change-password=false']);
const child = spawn(exe, ['web', ...common], { cwd: work, env: childEnv, stdio: 'inherit', windowsHide: true });
fs.writeFileSync(path.join(work, 'pid.json'), JSON.stringify({ pid: child.pid, executable: exe }));
console.log('隔离的本地 Gitea：http://127.0.0.1:3180；凭据仅保存于被忽略的 .runtime 目录。');
process.on('SIGINT', () => child.kill());
process.on('SIGTERM', () => child.kill());
child.on('exit', code => { process.exitCode = code ?? 0; });
