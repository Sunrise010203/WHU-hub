// Creates an isolated disposable Gitea instance. Never reads existing credentials or .env.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { GiteaAdapter, OAUTH_SCOPES } from '../server/gitea';
import { GiteaCollaboration } from '../server/collaboration';
import { PortalError, type Identity } from '../server/domain';
import type { CollaborationAnswer, PullRequest } from '../shared/contracts';
import { createApp } from '../server/app';
import { chromium } from '@playwright/test';
import { verifySecurity } from './verify-security';
import { verifyAgent } from './verify-agent';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = path.join(root, '.runtime/native-gitea/gitea-28.2.0-windows-amd64.exe');
if (!existsSync(exe)) throw new Error('需要已安装的本地 Gitea 二进制；此验证不会自动下载或使用现有数据库。');
const work = path.join(root, '.runtime', `phase2-isolated-${Date.now()}`), port = 4580, origin = `http://127.0.0.1:${port}`;
const occupied = await new Promise<boolean>(resolve => { const socket = net.connect(port, '127.0.0.1'); socket.once('connect', () => { socket.destroy(); resolve(true); }); socket.once('error', () => resolve(false)); });
if (occupied) throw new Error(`${port} 已被使用，未停止或修改原有服务。`);
mkdirSync(work, { recursive: true });
const git = spawnSync('where.exe', ['git.exe'], { encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/)[0];
assert.ok(existsSync(git));
const childEnv = { ...process.env, PATH: `${path.resolve(path.dirname(git), '../bin')};${process.env.PATH}` };
const ini = path.join(work, 'app.ini'), unix = (value: string) => value.replaceAll('\\', '/');
writeFileSync(ini, `APP_NAME = Isolated collaboration test\nRUN_MODE = prod\nWORK_PATH = ${unix(work)}\n[database]\nDB_TYPE = sqlite3\nPATH = ${unix(path.join(work, 'data/gitea.db'))}\n[repository]\nROOT = ${unix(path.join(work, 'repositories'))}\nDEFAULT_PRIVATE = private\nSCRIPT_TYPE = sh\n[server]\nHTTP_ADDR = 127.0.0.1\nHTTP_PORT = ${port}\nROOT_URL = ${origin}/\nAPP_DATA_PATH = ${unix(path.join(work, 'data'))}\nDISABLE_SSH = true\nSSH_ROOT_PATH = ${unix(path.join(work, "ssh"))}\nSSH_CREATE_AUTHORIZED_KEYS_FILE = false\nOFFLINE_MODE = true\n[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${randomBytes(32).toString('hex')}\nINTERNAL_TOKEN = ${randomBytes(32).toString('hex')}\n[service]\nDISABLE_REGISTRATION = true\nREQUIRE_SIGNIN_VIEW = true\n[actions]\nENABLED = false\n[webhook]\nALLOWED_HOST_LIST = 127.0.0.1\n[git]\nPATH = ${unix(git)}\n[log]\nMODE = file\nROOT_PATH = ${unix(path.join(work, 'log'))}\nLEVEL = Warn\n`, { mode: 0o600 });
const common = ['--work-path', work, '--config', ini];
function cli(args: string[]) {
  const result = spawnSync(exe, [...args, ...common], { cwd: work, env: childEnv, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`隔离 Gitea CLI 失败：${args.slice(0, 3).join(' ')}；请检查隔离实例日志。`);
  return result.stdout.trim();
}
cli(['migrate']);
const passwords = new Map<string, string>();
for (const login of ['sandbox-alice', 'sandbox-bob', 'sandbox-scanner']) {
  const password = randomBytes(24).toString('base64url') + 'Aa1!'; passwords.set(login, password);
  cli(['admin', 'user', 'create', '--username', login, '--password', password, '--email', `${login}@example.invalid`, '--must-change-password=false']);
}
function identity(login: string, scopes: readonly string[] = OAUTH_SCOPES): Identity {
  const accessToken = cli(['admin', 'user', 'generate-access-token', '--username', login, '--token-name', 'isolated-verifier', '--scopes', scopes.join(','), '--raw']).split(/\r?\n/).at(-1)!;
  return { user: { id: 0, login, name: login }, accessToken };
}
const alice = identity('sandbox-alice'), bob = identity('sandbox-bob');
const scanner = identity('sandbox-scanner', ['read:user', 'write:repository']);
const child = spawn(exe, ['web', ...common], { cwd: work, env: childEnv, stdio: 'ignore', windowsHide: true });
const adapter = new GiteaAdapter({ giteaUrl: origin, clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4480' });
const service = new GiteaCollaboration(adapter), report: string[] = [];
async function step(label: string, check: () => Promise<void>) { await check(); report.push(label); console.log(`PASS ${label}`); }
try {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error('隔离 Gitea 未能启动。');
    try { alice.user = await adapter.currentUser(alice); break; } catch { await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  assert.ok(alice.user.id); bob.user = await adapter.currentUser(bob);
  const repo = await service.create(alice, { name: 'isolated-phase2', description: '新建隔离数据，仅验证协作', visibility: 'private' });
  const schemaResponse = await fetch(`${origin}/swagger.v1.json`);
  if (schemaResponse.ok) writeFileSync(path.join(work, 'swagger.json'), await schemaResponse.text());
  await step('create + settings + branch list', async () => {
    assert.equal(repo.permissions.admin, true);
    assert.deepEqual(await service.branches(alice, repo), ['main']);
    const updated = await service.settings(alice, repo, { name: repo.name, description: '更新说明', visibility: 'private', defaultBranch: 'main' }); assert.equal(updated.description, '更新说明');
  });
  await step('private authorization + members + role mapping', async () => {
    await assert.rejects(adapter.repo(bob, repo.id), (e: unknown) => e instanceof PortalError && e.status === 404);
    await service.setMember(alice, repo, bob.user.login, 'read');
    assert.equal((await adapter.repo(bob, repo.id)).permissions.write, false);
    const members = await service.members(alice, repo, 1);
    assert.equal(members.items.find(x => x.user.login === bob.user.login)?.permission, 'read');
    await service.setMember(alice, repo, bob.user.login, 'write');
    assert.equal((await adapter.repo(bob, repo.id)).permissions.write, true);
  });
  const issue = await service.open(alice, repo, 'issues', { title: '隔离 Issue', body: '# 说明' });
  await step('Issue list/detail/comment/close/reopen', async () => {
    assert.equal((await service.detail(alice, repo, 'issues', issue.number)).title, '隔离 Issue');
    await service.comment(bob, repo, issue.number, '**确认**');
    assert.equal((await service.comments(alice, repo, issue.number, 1)).items[0].body, '**确认**');
    await service.state(alice, repo, 'issues', issue.number, 'closed');
    assert.equal((await service.list(alice, repo, 'issues', 'closed', 1)).items[0].state, 'closed');
    await service.state(alice, repo, 'issues', issue.number, 'open');
  });
  const repoPath = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const seed = async (suffix: string, payload: object) => adapter.request(`${repoPath}${suffix}`, alice, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  await seed('/branches', { new_branch_name: 'feature', old_branch_name: 'main' });
  await seed('/contents/phase2.txt', { branch: 'feature', message: '验证真实差异', content: Buffer.from('phase2 integration\n').toString('base64') });
  let pr = await service.open(alice, repo, 'pulls', { title: '隔离 PR', body: '真实提交', base: 'main', head: 'feature' }) as PullRequest;
  await step('PR list/detail + Issue separation + diff + comments', async () => {
    assert.equal((await service.list(alice, repo, 'pulls', 'open', 1)).items.length, 1);
    assert.equal((await service.list(alice, repo, 'issues', 'open', 1)).items.length, 1);
    await assert.rejects(service.detail(alice, repo, 'issues', pr.number));
    assert.match((await service.diff(alice, repo, pr.number, pr.headSha, pr.baseSha)).text, /\+phase2 integration/);
    await service.comment(bob, repo, pr.number, 'PR comment');
    assert.equal((await service.comments(alice, repo, pr.number, 1)).items[0].body, 'PR comment');
    assert.equal((await service.state(alice, repo, 'pulls', pr.number, 'closed')).state, 'closed');
    assert.equal((await service.state(alice, repo, 'pulls', pr.number, 'open')).state, 'open');
  });
  await step('review + current commit + stale merge rejection', async () => {
    await service.review(bob, repo, pr.number, 'APPROVED', '通过', pr.headSha);
    const reviews = await service.reviews(alice, repo, pr.number, 1);
    assert.equal(reviews.items[0].state, 'APPROVED'); assert.equal(reviews.items[0].commitSha, pr.headSha);
    await assert.rejects(service.merge(alice, repo, pr.number, 'merge', '0'.repeat(40)), (e: unknown) => e instanceof PortalError && e.status === 409);
  });
  await step('real merge + commits + pinned file + access revocation', async () => {
    for (let i = 0; i < 20; i++) { pr = await service.detail(alice, repo, 'pulls', pr.number) as PullRequest; if (pr.mergeable === true) break; await new Promise(resolve => setTimeout(resolve, 300)); }
    await service.merge(alice, repo, pr.number, 'merge', pr.headSha);
    assert.equal((await service.detail(alice, repo, 'pulls', pr.number) as PullRequest).merged, true);
    const commits = await service.commits(alice, repo, 'main', 1); assert.ok(commits.items.length >= 2);
    assert.equal((await adapter.file(alice, repo.id, commits.items[0].sha, 'phase2.txt')).content, 'phase2 integration\n');
    await service.setMember(alice, repo, bob.user.login, null);
    await assert.rejects(adapter.repo(bob, repo.id), (e: unknown) => e instanceof PortalError && e.status === 404);
  });
  for (const method of ['squash', 'rebase'] as const) await step(`real ${method} merge`, async () => {
    await seed('/branches', { new_branch_name: method, old_branch_name: 'main' });
    await seed(`/contents/${method}.txt`, { branch: method, message: `verify ${method}`, content: Buffer.from(method + '\n').toString('base64') });
    let candidate = await service.open(alice, repo, 'pulls', { title: method, body: '', base: 'main', head: method }) as PullRequest;
    for (let i = 0; i < 20; i++) { candidate = await service.detail(alice, repo, 'pulls', candidate.number) as PullRequest; if (candidate.mergeable === true) break; await new Promise(resolve => setTimeout(resolve, 300)); }
    await service.merge(alice, repo, candidate.number, method, candidate.headSha);
    assert.equal((await service.detail(alice, repo, 'pulls', candidate.number) as PullRequest).merged, true);
  });
  await seed('/branches', { new_branch_name: 'ai-review', old_branch_name: 'main' });
  await seed('/contents/ai-context.ts', { branch: 'ai-review', message: 'AI fixture source', content: Buffer.from('export const phaseThree = 3;\n').toString('base64') });
  const aiPull = await service.open(alice, repo, 'pulls', { title: 'Phase three real AI context', body: 'AI integration fixture', base: 'main', head: 'ai-review' }) as PullRequest;
  const securityRepo = await service.create(alice, { name: 'isolated-phase4', description: 'Disposable security test', visibility: 'private' });
  const agentRepo = await service.create(alice, { name: 'isolated-phase5', description: 'Disposable agent test; mock verification only', visibility: 'private' });
  await service.setMember(alice, securityRepo, scanner.user.login, 'write');
  await step('real OAuth + exact scopes + portal UI create/Issue/comment/history', async () => {
    const portalOrigin = 'http://127.0.0.1:4480';
    const { data: oauth } = await adapter.request<{ client_id: string; client_secret: string }>('/api/v1/user/applications/oauth2', alice, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Isolated portal', redirect_uris: [`${portalOrigin}/auth/callback`], confidential_client: true }) });
    const contexts: Array<Record<string, any>> = [];
    const portal = await createApp({ fetch: async (url, init) => {
      const result = await fetch(url, init);
      if (result.status >= 400 && String(url).includes('/isolated-phase5/')) console.log('Agent fixture upstream diagnostic:', init?.method || 'GET', new URL(String(url)).pathname, result.status, (await result.clone().json().catch(() => ({}))).message);
      return result;
    }, verifierFetch: async (url, init) => {
      assert.equal(String(url), 'https://sandbox.invalid/verify');
      const input = JSON.parse(String(init?.body));
      assert.equal(input.files['src/value.js'], 'export const value = 2;\n');
      assert.equal(input.files['src/extra.js'], 'export const extra = true;\n');
      assert.equal(input.files['old.txt'], undefined);
      assert.equal(input.accessToken, undefined);
      return Response.json({ version: 1, profile: input.profile, nonce: input.nonce, digest: input.digest, baseSha: input.baseSha, passed: true }); // Mock verifier, NOT an executed CI result.
    }, securityFetch: async (url, init) => {
      assert.equal(String(url), 'https://api.osv.dev/v1/querybatch');
      const queries = JSON.parse(String(init?.body)).queries;
      return Response.json({ results: queries.map(() => ({})) }); // Explicit metadata-only mock, no external OSV request.
    }, aiFetch: async (_url, init) => {
      const sent = String(init?.body);
      assert.ok(!sent.includes(alice.accessToken!)); assert.ok(!sent.includes(oauth.client_secret));
      const data = JSON.parse(JSON.parse(sent).messages[1].content); contexts.push(data);
      if (data.allowedPaths) return Response.json({ choices: [{ message: { content: JSON.stringify({ summary: '隔离模拟多文件提案；验证器也是显式模拟。', changes: [{ path: 'src/value.js', content: 'export const value = 2;\n' }, { path: 'src/extra.js', content: 'export const extra = true;\n' }, { path: 'old.txt', content: null }] }) } }] });
      return Response.json({ choices: [{ message: { content: '## 隔离模拟分析\n真实 Gitea 上下文，模型响应为模拟，需人工核验。' } }] });
    }, env: { MODE: 'gitea', HOST: '127.0.0.1', PORT: '4480', PORTAL_ORIGIN: portalOrigin, GITEA_URL: origin, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, NODE_ENV: 'test', AI_BASE_URL: 'https://mock.invalid/v1', AI_MODEL: 'isolated-mock-only', AI_API_KEY: 'isolated-fake-key', SECURITY_DB_PATH: path.join(work, 'security.sqlite'), AUTOMATION_TOKEN: scanner.accessToken, AUTOMATION_WEBHOOK_SECRET: randomBytes(32).toString('hex'), AUTOMATION_REPO_IDS: String(securityRepo.id), SECURITY_OSV_ENABLED: 'true', AGENT_ENABLED: 'true', AGENT_DB_PATH: path.join(work, 'agent.sqlite'), AGENT_ENCRYPTION_KEY: randomBytes(32).toString('hex'), AGENT_VERIFIER_URL: 'https://sandbox.invalid/verify', AGENT_VERIFIER_TOKEN: randomBytes(32).toString('hex') } });
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    try {
      await portal.listen({ host: '127.0.0.1', port: 4480 });
      browser = await chromium.launch({ channel: 'msedge', headless: true });
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      await page.goto(portalOrigin); await page.getByRole('link', { name: '登录代码平台', exact: true }).click();
      await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(alice.user.login);
      await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(alice.user.login)!);
      await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
      await page.getByRole('button', { name: /授权|Authorize/ }).click();
      await page.waitForURL(`${portalOrigin}/`);
      await page.getByRole('link', { name: '创建项目', exact: true }).click();
      await page.getByLabel('项目名称', { exact: true }).fill('oauth-browser');
      await page.getByRole('button', { name: '创建项目', exact: true }).click();
      await page.getByLabel('README.md 文件内容').waitFor();
      await page.getByRole('link', { name: '问题讨论', exact: true }).click();
      await page.getByRole('link', { name: '新建 Issue', exact: true }).click();
      await page.getByLabel('标题', { exact: true }).fill('OAuth scoped workflow');
      await page.getByLabel('正文', { exact: true }).fill('## Real Gitea\n使用实际用户令牌验证');
      await page.getByRole('button', { name: '提交 Issue', exact: true }).click();
      await page.getByRole('heading', { name: /OAuth scoped workflow/ }).waitFor();
      await page.getByLabel('评论内容', { exact: true }).fill('real comment');
      await page.getByRole('button', { name: '发表评论', exact: true }).click();
      await page.locator('.collab-comments').getByText('real comment', { exact: true }).waitFor();
      await page.screenshot({ path: path.join(work, 'oauth-issue.png'), fullPage: true });
      await page.getByRole('button', { name: '打开 AI 协作助手', exact: true }).click();
      await page.getByRole('checkbox', { name: /我已检查敏感信息/ }).check();
      await page.getByRole('button', { name: '分析 Issue', exact: true }).click();
      try { await page.getByRole('heading', { name: '隔离模拟分析', exact: true }).waitFor(); } catch (error) { console.log('AI panel diagnostic:', await page.locator('.ai-assistant').innerText().catch(() => 'panel absent')); throw error; }
      assert.equal(contexts.at(-1)?.discussion.title, 'OAuth scoped workflow');
      assert.equal(contexts.at(-1)?.comments[0].body, 'real comment');
      assert.ok(contexts.at(-1)?.project.snippets.length);
      await page.screenshot({ path: path.join(work, 'ai-issue-mock-model.png'), fullPage: true });
      await page.getByRole('button', { name: '关闭 AI 协作助手', exact: true }).click();
      await page.goto(`${portalOrigin}/repo/${repo.id}/pulls/${aiPull.number}`);
      await page.getByRole('button', { name: '打开 AI 协作助手', exact: true }).click();
      await page.getByRole('checkbox', { name: /我已检查敏感信息/ }).check();
      await page.getByRole('button', { name: 'PR 总结', exact: true }).last().click();
      try { await page.getByRole('heading', { name: '隔离模拟分析', exact: true }).waitFor(); } catch (error) { console.log('AI panel diagnostic:', await page.locator('.ai-assistant').innerText().catch(() => 'panel absent')); throw error; }
      assert.match(JSON.stringify(contexts.at(-1)?.diff), /export const phaseThree = 3/);
      assert.equal(contexts.at(-1)?.project.commit, aiPull.headSha);
      await page.getByRole('button', { name: '审查建议', exact: true }).first().click();
      await page.getByRole('checkbox', { name: /我已检查敏感信息/ }).check();
      await page.getByRole('button', { name: '审查建议', exact: true }).last().click();
      try { await page.getByRole('heading', { name: '隔离模拟分析', exact: true }).waitFor(); } catch (error) { console.log('AI panel diagnostic:', await page.locator('.ai-assistant').innerText().catch(() => 'panel absent')); throw error; }
      assert.equal(contexts.at(-1)?.task, 'pr-review');
      const me = await (await page.request.get(`${portalOrigin}/api/portal/v1/me`)).json();
      const logs = await page.request.get(`${portalOrigin}/api/portal/v1/repos/${repo.id}/ai/build-log?run=1&job=1`);
      assert.equal(logs.status(), 404); // Actions disabled: no fabricated build records.
      const diagnosis = await page.request.post(`${portalOrigin}/api/portal/v1/repos/${repo.id}/ai-collaboration`, {
        headers: { Origin: portalOrigin, 'X-CSRF-Token': me.csrfToken },
        data: { task: 'build-diagnosis', source: 'manual', log: 'ERROR isolated fixture\nPASSWORD=do-not-send', consent: true }
      });
      assert.equal(diagnosis.status(), 200, await diagnosis.text());
      const answer = await diagnosis.json() as CollaborationAnswer;
      assert.equal(answer.log?.source, 'manual'); assert.ok(!JSON.stringify(contexts.at(-1)).includes('do-not-send'));
      assert.equal((await service.reviews(alice, repo, aiPull.number, 1)).items.length, 0);
      report.push('phase3 real OAuth Issue + PR summary/review + source SHA + manual log (mock model only; no runner)');
      await page.screenshot({ path: path.join(work, 'ai-pr-mock-model.png'), fullPage: true });
      // Save public API schema, not user credentials, for log adapter compatibility inspection.
      const schema = await fetch(`${origin}/swagger.v1.json`);
      if (schema.ok) writeFileSync(path.join(work, 'swagger.json'), await schema.text());
      await page.getByRole('button', { name: '关闭 AI 协作助手', exact: true }).click();
      await page.getByRole('link', { name: '提交历史', exact: true }).click();
      await page.locator('.collab-list a').first().waitFor();
      assert.ok(page.url().startsWith(portalOrigin));
      report.push(await verifySecurity(page, portalOrigin, securityRepo, adapter, service, alice, work));
      // Shared per-user AI/verification budget: let the phase3 fixture window expire.
      await new Promise(resolve => setTimeout(resolve, 61_000));
      report.push(await verifyAgent(page, portalOrigin, agentRepo, adapter, service, alice, work));
      await page.getByRole('button', { name: '退出登录' }).click();
      await page.getByRole('link', { name: '登录代码平台', exact: true }).waitFor();
    } finally { await browser?.close(); await portal.close(); }
  });
  writeFileSync(path.join(work, 'report.json'), JSON.stringify({ passed: report, giteaPort: port, isolated: true }, null, 2));
  console.log(`隔离验证全部通过；报告：${path.join(work, 'report.json')}`);
} finally {
  // Only the child created above is stopped. Existing portal/Gitea processes are untouched.
  child.kill();
}
