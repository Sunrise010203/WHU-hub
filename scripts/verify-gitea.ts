import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const secrets = JSON.parse(fs.readFileSync(path.join(root, '.runtime/native-gitea/local-credentials.json'), 'utf8'));
const base = 'http://127.0.0.1:3180';
const adapter = new GiteaAdapter({ giteaUrl: base, clientId: secrets.oauth.clientId, clientSecret: secrets.oauth.clientSecret, portalOrigin: 'http://127.0.0.1:4180' });
const checks: { name: string; status: string }[] = [];
async function api(url: string, user = secrets.users.lin, method = 'GET', body?: unknown) {
  const response = await fetch(`${base}/api/v1${url}`, { method, headers: { Authorization: `Basic ${Buffer.from(`${user.login}:${user.password}`).toString('base64')}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const raw = await response.text();
  assert.ok(response.ok, `${method} ${url} HTTP ${response.status}`);
  return raw ? JSON.parse(raw) : null;
}
async function check(name: string, operation: () => Promise<void>) { await operation(); checks.push({ name, status: 'PASS' }); console.log(`PASS ${name}`); }
const identities: Record<string, Identity> = {};
for (const login of ['lin', 'zhou', 'chen']) {
  const identity: Identity = { user: { id: 0, login, name: '' }, accessToken: secrets.users[login].readToken };
  identity.user = await adapter.currentUser(identity); identities[login] = identity;
}
const repoPath = `/repos/lin/${secrets.repo.name}`;
await api(repoPath, undefined, 'PATCH', { private: true });
await check('private repository: owner and collaborator readable; nonmember refused', async () => {
  assert.equal((await adapter.repo(identities.lin, secrets.repo.id)).visibility, 'private');
  await adapter.repo(identities.zhou, secrets.repo.id);
  await assert.rejects(adapter.repo(identities.chen, secrets.repo.id));
});
await check('native read token refuses repository mutation', async () => {
  const r = await fetch(`${base}/api/v1${repoPath}`, { method: 'PATCH', headers: { Authorization: `token ${secrets.users.lin.readToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ description: 'must-not-write' }) });
  assert.equal(r.status, 403);
});
await check('mine list includes owned and collaborative repositories', async () => {
  for (const who of ['lin', 'zhou']) {
    const page = await adapter.list(identities[who], { scope: 'mine', query: '', page: 1, limit: 12 });
    assert.ok(page.items.some(r => r.id === secrets.repo.id), `${who} missing collaborative repository`);
  }
});
await check('tree, immutable commit file, Unicode paths', async () => {
  const tree = await adapter.tree(identities.lin, secrets.repo.id, 'main', '');
  assert.match(tree.commitSha, /^[a-f0-9]{40}$/);
  assert.ok(tree.entries.some(x => x.name === 'src'));
  const file = await adapter.file(identities.lin, secrets.repo.id, tree.commitSha, 'src/main.py');
  assert.ok(file.content?.includes('def greeting'));
  const chinese = await adapter.file(identities.lin, secrets.repo.id, tree.commitSha, 'docs/设计 说明.md');
  assert.ok(chinese.content?.includes('设计说明'));
});
await check('share and revoke immediately change nonmember reads', async () => {
  await api(repoPath, undefined, 'PATCH', { private: false });
  try {
    assert.equal((await adapter.repo(identities.chen, secrets.repo.id)).visibility, 'campus');
    const publicList = await adapter.list(identities.chen, { scope: 'campus', query: '', page: 1, limit: 12 });
    assert.ok(publicList.items.some(r => r.id === secrets.repo.id));
    const anonymous = await fetch(`${base}/api/v1${repoPath}`, { redirect: 'manual' });
    assert.ok([401, 403, 404].includes(anonymous.status));
    for (const endpoint of [`/lin/${secrets.repo.name}/raw/branch/main/src/main.py`, `/lin/${secrets.repo.name}/archive/main.zip`, `/lin/${secrets.repo.name}.git/info/refs?service=git-upload-pack`]) {
      const result = await fetch(`${base}${endpoint}`, { redirect: 'manual' });
      assert.ok([302, 303, 401, 403, 404].includes(result.status), `anonymous access allowed: ${endpoint}`);
      await result.body?.cancel();
    }
  } finally { await api(repoPath, undefined, 'PATCH', { private: true }); }
  await assert.rejects(adapter.repo(identities.chen, secrets.repo.id));
});
await check('issue, branch, pull request, review and merge on real Gitea', async () => {
  const issue = await api(`${repoPath}/issues`, undefined, 'POST', { title: '本地验收：完善协作说明', body: '此条目由本机验证脚本创建，只用于测试。' });
  assert.ok(issue.number);
  const branch = `verification-${Date.now()}`;
  await api(`${repoPath}/branches`, undefined, 'POST', { new_branch_name: branch, old_branch_name: 'main' });
  await api(`${repoPath}/contents/${branch}.md`, secrets.users.zhou, 'POST', { branch, message: '补充协作说明', content: Buffer.from('审核通过后合并。\n').toString('base64') });
  const pr = await api(`${repoPath}/pulls`, secrets.users.zhou, 'POST', { base: 'main', head: branch, title: '完善协作说明', body: '真实 PR 验证。' });
  await api(`${repoPath}/pulls/${pr.number}/reviews`, undefined, 'POST', { event: 'APPROVED', body: '本地验收通过。' });
  await api(`${repoPath}/pulls/${pr.number}/merge`, undefined, 'POST', { Do: 'merge', merge_when_checks_succeed: false });
  assert.equal((await api(`${repoPath}/pulls/${pr.number}`)).merged, true);
});
await check('Git HTTP clone, commit and push', async () => {
  const directory = path.join(root, '.runtime', `git-verification-${Date.now()}`);
  const authorization = `Authorization: Basic ${Buffer.from(`lin:${secrets.users.lin.password}`).toString('base64')}`;
  const env = { ...process.env, PATH: `C:\\Users\\Lenovo\\Git\\bin;${process.env.PATH}`, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: authorization, GIT_TERMINAL_PROMPT: '0' };
  function git(args: string[], cwd?: string) { const r = spawnSync('C:/Users/Lenovo/Git/cmd/git.exe', args, { cwd, env, encoding: 'utf8', windowsHide: true }); assert.equal(r.status, 0, `git ${args[0]} failed: ${(r.stderr || '').replaceAll(authorization, '[REDACTED]')}`); }
  git(['clone', `${base}/lin/${secrets.repo.name}.git`, directory]);
  fs.writeFileSync(path.join(directory, 'verification.txt'), `Real Git clone and push verified at ${new Date().toISOString()}.\n`);
  git(['add', 'verification.txt'], directory);
  git(['-c', 'user.name=Local verification', '-c', 'user.email=verify@example.invalid', 'commit', '-m', 'verify HTTP Git workflow'], directory);
  git(['push', 'origin', 'main'], directory);
});
await check('collaborator removal revokes next request', async () => {
  await api(`${repoPath}/collaborators/zhou`, undefined, 'DELETE');
  try { await assert.rejects(adapter.repo(identities.zhou, secrets.repo.id)); }
  finally { await api(`${repoPath}/collaborators/zhou`, undefined, 'PUT', { permission: 'write' }); }
});
await check('disabled account cannot reuse an existing read token', async () => {
  await api('/admin/users/chen', secrets.admin, 'PATCH', { login_name: 'chen', prohibit_login: true });
  try { await assert.rejects(adapter.currentUser(identities.chen)); }
  finally { await api('/admin/users/chen', secrets.admin, 'PATCH', { login_name: 'chen', prohibit_login: false }); }
});
await check('empty repository has explicit state without a fabricated commit', async () => {
  const empty = await api('/user/repos', undefined, 'POST', { name: `empty-verification-${Date.now()}`, private: true, auto_init: false });
  assert.equal((await adapter.repo(identities.lin, empty.id)).empty, true);
  await assert.rejects(adapter.tree(identities.lin, empty.id, 'main', ''), error => (error as { code?: string }).code === 'EMPTY_REPOSITORY');
});
fs.mkdirSync(path.join(root, 'docs/evidence'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs/evidence/live-gitea.json'), JSON.stringify({ timestamp: new Date().toISOString(), gitea: '28.2.0', storage: 'isolated local SQLite (not production PostgreSQL)', checks }, null, 2));
console.log(`${checks.length} real Gitea checks passed. No credentials in report.`);
