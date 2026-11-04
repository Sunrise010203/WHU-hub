import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const credentialFile = path.join(root, '.runtime/native-gitea/local-credentials.json');
const secrets = JSON.parse(fs.readFileSync(credentialFile, 'utf8'));
const base = 'http://127.0.0.1:3180';
async function api(url, who, method = 'GET', body) {
  const response = await fetch(`${base}/api/v1${url}`, { method, headers: { Authorization: `Basic ${Buffer.from(`${who.login}:${who.password}`).toString('base64')}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const value = await response.text();
  if (!response.ok) throw new Error(`${method} ${url}: HTTP ${response.status} ${value.slice(0, 250)}`);
  return value ? JSON.parse(value) : null;
}
secrets.users ||= {};
for (const [login, full_name] of [['lin', '林同学'], ['zhou', '周同学'], ['chen', '陈老师']]) {
  if (!secrets.users[login]) {
    const password = randomBytes(24).toString('base64url');
    await api('/admin/users', secrets.admin, 'POST', { username: login, full_name, email: `${login}@example.invalid`, password, must_change_password: false, send_notify: false });
    secrets.users[login] = { login, password };
    fs.writeFileSync(credentialFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  }
}
const repos = await api('/user/repos?limit=50', secrets.users.lin);
let repo = repos.find(r => r.name === 'luojia-campus-guide');
const createdRepo = !repo;
if (!repo) {
  repo = await api('/user/repos', secrets.users.lin, 'POST', { name: 'luojia-campus-guide', description: '校园协作指南 · 新建本地 Gitea 真实接口验证项目', private: true, auto_init: true, default_branch: 'main', readme: 'Default' });
  for (const [name, content] of Object.entries({ 'src/main.py': '# 珞珈代码 · 校园协作示例\n\ndef greeting(name: str) -> str:\n    return f"你好，{name}！欢迎来到珞珈。"\n\nif __name__ == "__main__":\n    print(greeting("同学"))\n', 'docs/设计 说明.md': '# 设计说明\n\n珞珈蓝与珞珈绿，保持代码阅读区简洁。\n', '.gitignore': '__pycache__/\n.env\n' })) {
    await api(`/repos/lin/${repo.name}/contents/${name.split('/').map(encodeURIComponent).join('/')}`, secrets.users.lin, 'POST', { content: Buffer.from(content).toString('base64'), message: `添加 ${name}` });
  }
}
if (createdRepo) await api(`/repos/lin/${repo.name}/collaborators/zhou`, secrets.users.lin, 'PUT', { permission: 'write' });
secrets.repo = { id: repo.id, owner: 'lin', name: repo.name };
if (!secrets.oauth) {
  const app = await api('/user/applications/oauth2', secrets.admin, 'POST', { name: '珞珈代码门户 · 本地验证', redirect_uris: ['http://127.0.0.1:4180/auth/callback'], confidential_client: true });
  secrets.oauth = { clientId: app.client_id, clientSecret: app.client_secret };
}
for (const user of Object.values(secrets.users)) {
  if (!user.readToken) {
    const token = await api(`/users/${user.login}/tokens`, user, 'POST', { name: 'portal-read-verification', scopes: ['read:user', 'read:repository', 'read:organization'] });
    user.readToken = token.sha1;
  }
}
fs.writeFileSync(credentialFile, JSON.stringify(secrets, null, 2), { mode: 0o600 });
fs.writeFileSync(path.join(root, '.runtime/gitea.env'), `MODE=gitea\nHOST=127.0.0.1\nPORT=4181\nPORTAL_ORIGIN=http://127.0.0.1:4180\nGITEA_URL=${base}\nGITEA_CLIENT_ID=${secrets.oauth.clientId}\nGITEA_CLIENT_SECRET=${secrets.oauth.clientSecret}\n`, { mode: 0o600 });
console.log('真实 Gitea 验证数据已准备：3 个独立账号、私有仓库、只读令牌与门户 OAuth 应用。凭据不输出。');
