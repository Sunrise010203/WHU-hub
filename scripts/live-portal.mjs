import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const credentialsFile = path.join(root, '.runtime/native-gitea/local-credentials.json');
if (!fs.existsSync(credentialsFile)) throw new Error('请先启动本地 Gitea 并运行 scripts/seed-native.mjs。');
const secrets = JSON.parse(fs.readFileSync(credentialsFile, 'utf8'));
if (!secrets.liveOAuth) {
  const response = await fetch('http://127.0.0.1:3180/api/v1/user/applications/oauth2', {
    method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${secrets.admin.login}:${secrets.admin.password}`).toString('base64')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '珞珈代码 · 本地真实联调', redirect_uris: ['http://127.0.0.1:4280/auth/callback'], confidential_client: true })
  });
  if (!response.ok) throw new Error(`创建本地联调 OAuth 应用失败：${response.status}`);
  const app = await response.json();
  secrets.liveOAuth = { clientId: app.client_id, clientSecret: app.client_secret };
  fs.writeFileSync(credentialsFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
}
const child = spawn(process.execPath, [path.join(root, 'node_modules/tsx/dist/cli.mjs'), 'server/index.ts'], {
  cwd: root, windowsHide: true, stdio: 'inherit',
  env: { ...process.env, MODE: 'gitea', NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '4280', PORTAL_ORIGIN: 'http://127.0.0.1:4280', GITEA_URL: 'http://127.0.0.1:3180', GITEA_CLIENT_ID: secrets.liveOAuth.clientId, GITEA_CLIENT_SECRET: secrets.liveOAuth.clientSecret }
});
console.log('真实 Gitea 联调门户：http://127.0.0.1:4280（仅本机；学校统一登录未接入）。');
process.on('SIGINT', () => child.kill()); process.on('SIGTERM', () => child.kill());
child.on('exit', code => { process.exitCode = code ?? 0; });
child.on('error', () => { console.error('平台服务未能启动，请检查 Node.js 和项目依赖。'); process.exitCode = 1; });
