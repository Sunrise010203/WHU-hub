import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import Fastify from 'fastify';
import { AgentStore, agentPath, agentFiles, digestOf, parseProposal, verifyTask, type StoredTask } from './coding-agent';
import { agentRoutes, loadAgentConfig } from './agent-routes';
import { createApp } from './app';
import { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { DemoCollaboration } from './collaboration';
import { createAiBudget } from './ai-budget';
import { fileResponse } from './domain';
import { dockerArguments, validateJob } from '../ops/agent-verifier';

const sha = 'a'.repeat(40), files = { 'src/a.js': 'export const n = 1;\n', 'src/a.test.js': "import {test} from 'node:test'; test('test',()=>{});" };
const proposal = { summary: '修正数值', changes: [{ path: 'src/a.js', content: 'export const n = 2;\n' }] };
const fixture = (): StoredTask => ({ id: '12345678-1234-1234-1234-123456789abc', userId: 1, repoId: 2, createdAt: new Date().toISOString(), base: 'main', baseSha: sha, instruction: '修正数值', ...parseProposal(JSON.stringify(proposal), ['src/a.js'], files), digest: digestOf(proposal), state: 'proposed', branch: 'agent/task-fixture', files });
const verifier = { url: 'https://sandbox.invalid/verify', token: 'v'.repeat(40) };
const response = (input: any, extra = {}) => new Response(JSON.stringify({ version: 1, nonce: input.nonce, digest: input.digest, baseSha: input.baseSha, profile: input.profile, passed: true, ...extra }));

test('agent proposals reject extra tools, paths, collisions, secrets, unchanged files and oversized text', () => {
  assert.equal(parseProposal(JSON.stringify(proposal), ['src/a.js'], files).changes[0].before, files['src/a.js']);
  for (const path of ['../a.js', '/x.js', 'a\\x.js', '.env', '.github/workflows/ci.yml', 'ops/config.json', 'scripts/a.js', 'package.json', 'package-lock.json', 'a/NUL.js', 'a./x.js', 'a:b.js', 'src/Secret.js']) assert.throws(() => agentPath(path), path);
  for (const value of [{ ...proposal, tools: [] }, { ...proposal, changes: [{ path: 'src/b.js', content: 'x' }] }, { ...proposal, changes: [...proposal.changes, ...proposal.changes] }, { ...proposal, changes: [{ path: 'src/a.js', content: files['src/a.js'] }] }, { ...proposal, changes: [{ path: 'src/a.js', content: `const x = 'sk-${'x'.repeat(32)}';` }] }, { ...proposal, changes: [{ path: 'src/a.js', content: 'a'.repeat(49000 * 2) }] }]) assert.throws(() => parseProposal(JSON.stringify(value), ['src/a.js'], files));
  assert.throws(() => parseProposal('```json\n{}\n```', ['src/a.js'], files));
  assert.equal(parseProposal(JSON.stringify({ summary: '新增', changes: [{ path: 'src/b.js', content: 'x' }] }), ['src/b.js'], files).changes[0].before, null);
});

test('fixed snapshot refuses links, truncation and credential-bearing files; excluded secrets are never read', async () => {
  let read = 0;
  const snapshot = { entries: [{ name: 'a.js', path: 'src/a.js', type: 'file' as const, size: 1 }, { name: '.env', path: '.env', type: 'file' as const, size: 1 }], truncated: false, readFile: async (path: string) => { read++; return fileResponse(path, sha, Buffer.from(files['src/a.js']), 24, ''); } };
  assert.equal(Object.keys(await agentFiles(snapshot, sha)).length, 1); assert.equal(read, 1);
  await assert.rejects(agentFiles({ ...snapshot, truncated: true }, sha));
  await assert.rejects(agentFiles({ ...snapshot, entries: [{ ...snapshot.entries[0], type: 'symlink' }] }, sha));
  await assert.rejects(agentFiles({ ...snapshot, readFile: async path => fileResponse(path, sha, Buffer.from('PASSWORD=actual-credential'), 24, '') }, sha));
});

test('task database encrypts code, scopes ownership, persists and fails closed after interrupted operations', t => {
  const root = mkdtempSync(join(tmpdir(), 'agent-store-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'tasks.sqlite'), key = randomBytes(32), task = fixture();
  let db = new AgentStore(path, key); db.save(task); assert.throws(() => db.get(task.id, 2, 99));
  assert.equal(db.get(task.id, 2, 1).files['src/a.js'], files['src/a.js']);
  task.state = 'publishing'; db.save(task); db.close();
  assert.ok(!readFileSync(path).includes(Buffer.from(files['src/a.js'])));
  db = new AgentStore(path, key); assert.equal(db.get(task.id, 2, 1).state, 'publish-uncertain');
  const interrupted = fixture(); interrupted.id = '87654321-1234-1234-1234-123456789abc'; interrupted.state = 'verifying'; db.save(interrupted); db.close();
  db = new AgentStore(path, key); assert.equal(db.get(interrupted.id, 2, 1).state, 'failed'); db.close();
  assert.throws(() => new AgentStore(path, randomBytes(32)));
});

test('verifier sends only approved snapshot, binds nonce/base/digest/profile, and fails closed', async () => {
  const task = fixture(); let captured: any;
  const passed = await verifyTask(task, verifier, async (url, init) => { assert.equal(url, verifier.url); assert.equal(init?.redirect, 'error'); captured = JSON.parse(String(init?.body)); return response(captured); });
  assert.equal(passed.passed, true); assert.equal(captured.files['src/a.js'], proposal.changes[0].content); assert.equal(captured.instruction, undefined); assert.equal(captured.accessToken, undefined);
  for (const extra of [{ nonce: 'wrong' }, { digest: 'wrong' }, { baseSha: 'b'.repeat(40) }, { profile: 'shell' }, { passed: 'true' }]) await assert.rejects(verifyTask(task, verifier, async (_url, init) => response(JSON.parse(String(init?.body)), extra)));
  await assert.rejects(verifyTask(task, verifier, async () => new Response('x'.repeat(5000))));
  task.files = { 'a.js': 'x' }; await assert.rejects(verifyTask(task, verifier, async () => { throw new Error('must not call'); }));
});

test('reference worker accepts only bounded fixed Node jobs and hardened digest-pinned containers', () => {
  const job = { version: 1, profile: 'node-test', nonce: '1'.repeat(48), digest: '2'.repeat(64), baseSha: sha, files, tests: ['src/a.test.js'] };
  validateJob(job);
  for (const value of [{ ...job, profile: 'bash' }, { ...job, tests: [] }, { ...job, tests: ['missing.js'] }, { ...job, files: { '../outside.js': 'x' } }, { ...job, files: { ...files, 'SRC/a.js': 'x' } }]) assert.throws(() => validateJob(value));
  const args = dockerArguments(`node@sha256:${'a'.repeat(64)}`, 'agent-12345678-1234-1234-1234-123456789abc');
  for (const arg of ['--network=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--memory=256m', '--pids-limit=64', '--pull=never']) assert.ok(args.includes(arg));
  assert.ok(!args.includes('-v')); assert.throws(() => dockerArguments('node:latest', 'unsafe'));
});

test('agent configuration is opt-in and rejects missing encryption or insecure verifier transport', () => {
  assert.equal(loadAgentConfig({}), null);
  assert.throws(() => loadAgentConfig({ AGENT_ENABLED: 'true' }));
  assert.throws(() => loadAgentConfig({ AGENT_ENABLED: 'true', AGENT_DB_PATH: join(tmpdir(), 'a.db'), AGENT_ENCRYPTION_KEY: 'a'.repeat(64), AGENT_VERIFIER_URL: 'http://localhost/verify', AGENT_VERIFIER_TOKEN: 'x'.repeat(40) }));
  assert.throws(() => loadAgentConfig({ AGENT_ENABLED: 'true', AGENT_DB_PATH: join(process.cwd(), 'public/agent.sqlite'), AGENT_ENCRYPTION_KEY: 'a'.repeat(64) }));
});

test('agent HTTP workflow enforces session, consent, ownership, approvals, no local fallback and no simulated publish', async t => {
  const root = mkdtempSync(join(tmpdir(), 'agent-http-'));
  const origin = 'http://127.0.0.1:4180'; let calls = 0;
  const demo = new DemoAdapter();
  // Known safe fixture snapshot; never load or execute a real repository.
  demo.snapshot = async (_identity, _id, commit) => ({ truncated: false, entries: Object.keys(files).map(path => ({ name: path, path, type: 'file', size: files[path as keyof typeof files].length })), readFile: async path => fileResponse(path, commit, Buffer.from(files[path as keyof typeof files]), files[path as keyof typeof files].length, '') });
  const app = await createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: origin, AGENT_ENABLED: 'true', AGENT_DB_PATH: join(root, 'tasks.db'), AGENT_ENCRYPTION_KEY: randomBytes(32).toString('hex'), AI_BASE_URL: 'https://model.invalid/v1', AI_MODEL: 'fixture', AI_API_KEY: 'fake-model-key' }, demoAdapter: demo, staticRoot: false, aiFetch: async () => { calls++; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(proposal) } }] })); } }); t.after(async () => { await app.close(); rmSync(root, { recursive: true, force: true }); });
  const anon = await app.inject('/api/portal/v1/me'), cookie = (r: any) => String(r.headers['set-cookie']).split(';')[0];
  const login = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookie(anon), origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  const headers = { cookie: cookie(login), origin, 'x-csrf-token': login.json().csrfToken }, url = '/api/portal/v1/repos/2/agent/tasks';
  const post = (path: string, payload: object, custom = headers) => app.inject({ method: 'POST', url: path, headers: custom, payload });
  assert.equal((await app.inject(url)).statusCode, 401);
  assert.equal((await post(url, {}, { ...headers, origin: 'https://evil.invalid' })).statusCode, 403);
  const input = { base: 'main', instruction: '修改数值', paths: ['src/a.js'], consent: true };
  assert.equal((await post(url, { ...input, consent: false })).statusCode, 400); assert.equal(calls, 0);
  const result = await post(url, input); assert.equal(result.statusCode, 200, result.body); const task = result.json();
  assert.equal(task.state, 'proposed'); assert.equal(task.files, undefined); assert.equal(task.changes.length, 1);
  assert.equal((await post(`${url}/${task.id}/publish`, { digest: task.digest, confirm: true })).statusCode, 409);
  assert.equal((await post(`${url}/${task.id}/verify`, { digest: 'wrong', approve: true, consent: true })).statusCode, 409);
  const verify = await post(`${url}/${task.id}/verify`, { digest: task.digest, approve: true, consent: true }); assert.equal(verify.statusCode, 503); assert.equal(verify.json().error.code, 'AGENT_VERIFIER_MISSING');
  const otherAnon = await app.inject('/api/portal/v1/me');
  const other = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookie(otherAnon), origin, 'x-csrf-token': otherAnon.json().csrfToken }, payload: { login: 'zhou' } });
  assert.equal((await app.inject({ url: `${url}/${task.id}`, headers: { cookie: cookie(other) } })).statusCode, 404);
});

test('atomic Gitea publish is new-branch-only, verification-gated and never automatically retried after ambiguity', async t => {
  const root = mkdtempSync(join(tmpdir(), 'agent-publish-'));
  const path = join(root, 'tasks.db'), key = randomBytes(32), task = fixture();
  task.state = 'verified'; task.verification = { passed: true, checkedAt: new Date().toISOString(), profile: 'node-test', message: 'mock verification' };
  const store = new AgentStore(path, key); store.save(task); store.close();
  const writes: any[] = [], branches: any[] = [], repo = { id: 2, owner: 'alice', name: 'fixture', permissions: { read: true, write: true, admin: true } } as any;
  const identity = { user: { id: 1, login: 'alice', name: 'Alice' }, accessToken: 'user-token-never-send-to-verifier' };
  const adapter = new GiteaAdapter({ giteaUrl: 'https://git.invalid' } as any); let stale = false;
  adapter.tree = async () => ({ commitSha: stale ? 'b'.repeat(40) : sha } as any);
  adapter.request = async (path: string, _identity: unknown, init?: RequestInit) => {
    if (init?.method === 'POST') {
      assert.equal(new Headers(init.headers).get('content-type'), 'application/json');
      if (path === '/api/v1/repos/alice/fixture/branches') { branches.push(JSON.parse(String(init.body))); return { data: {} } as any; }
      assert.equal(path, '/api/v1/repos/alice/fixture/contents'); writes.push(JSON.parse(String(init.body)));
      return { data: { commit: { sha: 'c'.repeat(40) } } } as any;
    }
    if (path.includes('/git/commits/')) return { data: { parents: [{ sha }] } } as any;
    return { data: { commit: { id: 'c'.repeat(40) } } } as any;
  };
  const collaboration = new DemoCollaboration(new DemoAdapter());
  collaboration.open = async () => { throw new Error('ambiguous PR result'); };
  const app = Fastify(); agentRoutes(app, adapter, collaboration, { env: { AGENT_ENABLED: 'true', AGENT_DB_PATH: path, AGENT_ENCRYPTION_KEY: key.toString('hex') }, ai: null, budget: createAiBudget(), access: async () => ({ identity, repo }), audit: () => {} }); t.after(async () => { await app.close(); rmSync(root, { recursive: true, force: true }); });
  const input = { method: 'POST' as const, url: `/api/portal/v1/repos/2/agent/tasks/${task.id}/publish`, payload: { digest: task.digest, confirm: true } };
  stale = true; assert.equal((await app.inject(input)).statusCode, 409); assert.equal(writes.length, 0);
  stale = false; const result = await app.inject(input); assert.equal(result.json().state, 'publish-uncertain'); assert.equal(writes.length, 1);
  assert.equal(branches[0].old_ref_name, sha); assert.equal(branches[0].new_branch_name, task.branch);
  assert.equal(writes[0].branch, task.branch); assert.equal(writes[0].new_branch, undefined); assert.equal(writes[0].force_push, false); assert.equal(writes[0].files[0].operation, 'update');
  assert.equal((await app.inject(input)).statusCode, 409); assert.equal(writes.length, 1);
});
