import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dockerArguments, validateJob } from '../ops/agent-verifier';
import { createApp } from './app';
import { computeChanges, copilotPath, parseAgentResponse, runCopilotTurn } from './copilot-agent';
import { CopilotAgentStore, type StoredCopilotSession } from './copilot-agent-store';
import { DemoAdapter } from './demo';
import { fileResponse, type ProjectSnapshot } from './domain';

const sha = 'a'.repeat(40);
const aiConfig = { baseUrl: 'https://model.invalid/v1', model: 'deepseek-chat', apiKey: 'k'.repeat(32) };

function makeSnapshot(files: Record<string, string>): ProjectSnapshot {
  return {
    truncated: false,
    entries: Object.keys(files).map(path => ({
      name: path.split('/').pop()!,
      path,
      type: 'file' as const,
      size: Buffer.byteLength(files[path], 'utf8'),
    })),
    readFile: async (path: string) => fileResponse(path, sha, Buffer.from(files[path], 'utf8'), Buffer.byteLength(files[path], 'utf8'), ''),
  };
}

test('copilotPath allows Unicode source files and blocks secrets, lockfiles, scripts, and traversal', () => {
  assert.equal(copilotPath('src/示例/main.cpp', true), 'src/示例/main.cpp');
  for (const bad of ['.env', '.github/workflows/ci.yml', 'ops/deploy.ts', 'scripts/run.sh', 'package.json', 'package-lock.json', 'certs/dev.pem', 'a\\b.js', '../x.js']) {
    assert.throws(() => copilotPath(bad, true), bad);
  }
});

test('parseAgentResponse extracts JSON from raw and fenced markdown responses', () => {
  assert.deepEqual(parseAgentResponse('{"action":"list_files"}'), [{ action: 'list_files' }]);
  assert.deepEqual(parseAgentResponse('说明：\n```json\n{"steps":[{"action":"read_file","path":"a.py"}]}\n```'), [{ action: 'read_file', path: 'a.py' }]);
});

test('runCopilotTurn executes multi-turn tool loop and self-repairs after Stage 2 sandbox failure', async () => {
  const files = {
    'app.py': 'def add(a, b):\n    return a - b\n',
    'test_app.py': 'import unittest\nfrom app import add\nclass T(unittest.TestCase):\n    def test_add(self): self.assertEqual(add(1, 2), 3)\n',
  };
  const baseFiles: Record<string, string> = {};
  const edits: Record<string, string | null> = {};
  let aiCall = 0;
  let verifyCall = 0;

  const aiFetch: typeof fetch = async () => {
    aiCall++;
    const replies = [
      JSON.stringify({ steps: [{ action: 'list_files' }, { action: 'read_file', path: 'app.py' }] }),
      JSON.stringify({ action: 'edit_file', path: 'app.py', oldText: 'return a - b', newText: 'return a * b' }),
      JSON.stringify({ action: 'verify', profile: 'python-test', targets: ['test_app.py'] }),
      JSON.stringify({ action: 'edit_file', path: 'app.py', oldText: 'return a * b', newText: 'return a + b' }),
      JSON.stringify({ action: 'verify', profile: 'python-test', targets: ['test_app.py'] }),
      JSON.stringify({ action: 'finish', summary: '已将 `add` 从减法修复为加法，并通过 Python 单元测试验证。' }),
    ];
    return new Response(JSON.stringify({ choices: [{ message: { content: replies[aiCall - 1] } }] }));
  };

  const verifierFetch: typeof fetch = async (_url, init) => {
    verifyCall++;
    const body = JSON.parse(String(init?.body));
    assert.equal(body.profile, 'python-test');
    assert.equal(body.includeOutput, true);
    const passed = body.files['app.py'].includes('a + b');
    return new Response(JSON.stringify({
      version: 1,
      profile: body.profile,
      nonce: body.nonce,
      digest: body.digest,
      baseSha: body.baseSha,
      passed,
      output: passed ? 'Ran 1 test OK' : 'AssertionError: 2 != 3\nAI_API_KEY=secret-should-redact',
    }));
  };

  const result = await runCopilotTurn({
    ai: aiConfig,
    aiFetch,
    verifier: { url: 'https://sandbox.invalid/verify', token: 'v'.repeat(40) },
    verifierProfiles: ['python-test'],
    verifierFetch,
    snapshot: makeSnapshot(files),
    baseSha: sha,
    instruction: '修复 add 函数并跑测试验证',
    history: [],
    baseFiles,
    edits,
    isCancelled: () => false,
    onProgress: () => {},
  });

  assert.equal(verifyCall, 2);
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0].path, 'app.py');
  assert.equal(result.verification?.status, 'passed');

  // Follow-up turn builds cleanly on previous edits
  const followup = await runCopilotTurn({
    ai: aiConfig,
    aiFetch: async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ steps: [{ action: 'edit_file', path: 'app.py', oldText: 'def add(a, b):', newText: '# 加法辅助函数\ndef add(a, b):' }, { action: 'finish', summary: '已补充中文注释。' }] }) } }],
    })),
    verifier: null,
    verifierProfiles: ['node-test'],
    snapshot: makeSnapshot(files),
    baseSha: sha,
    instruction: '补充中文注释',
    history: [{ role: 'user', text: '修复 add 函数' }, { role: 'assistant', text: result.summary }],
    baseFiles,
    edits,
    isCancelled: () => false,
    onProgress: () => {},
  });
  assert.ok(followup.changes[0].after?.includes('# 加法辅助函数'));
  assert.ok(followup.changes[0].after?.includes('return a + b'));
});

test('CopilotAgentStore encrypts session data and marks interrupted tasks safely on restart', t => {
  const root = mkdtempSync(join(tmpdir(), 'copilot-store-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dbPath = join(root, 'copilot.sqlite');
  const key = randomBytes(32);

  const session: StoredCopilotSession = {
    id: '11111111-2222-3333-4444-555555555555',
    repoId: 7,
    userId: 3,
    base: 'main',
    baseSha: sha,
    branch: 'agent/copilot-11111111',
    instruction: '修改内容',
    state: 'running',
    fileCount: 0,
    digest: '',
    summary: '',
    messages: [{ role: 'user', text: '修改内容', at: new Date().toISOString() }],
    steps: [],
    changes: [],
    baseFiles: { 'main.cpp': 'int main(){return 0;}\n' },
    edits: { 'main.cpp': 'int main(){return 1;}\n' },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  let store = new CopilotAgentStore(dbPath, key);
  store.save(session);
  store.close();

  assert.equal(readFileSync(dbPath).includes(Buffer.from('int main(){return 0;}')), false);

  store = new CopilotAgentStore(dbPath, key);
  const reloaded = store.get(session.id, 7, 3);
  assert.equal(reloaded.state, 'failed');
  assert.throws(() => store.get(session.id, 7, 999));

  reloaded.state = 'publishing';
  store.save(reloaded);
  store.close();

  store = new CopilotAgentStore(dbPath, key);
  assert.equal(store.get(session.id, 7, 3).state, 'publish-uncertain');
  store.close();
  assert.throws(() => new CopilotAgentStore(dbPath, randomBytes(32)));
});

test('Stage 2 verifier validates python-test and cpp-build with isolated containers', () => {
  const digest = computeChanges({}, {}, sha).digest;
  const pyJob = { version: 1 as const, profile: 'python-test' as const, nonce: '1'.repeat(48), digest, baseSha: sha, files: { 'test_app.py': 'print(1)' }, tests: ['test_app.py'], includeOutput: true };
  const cppJob = { version: 1 as const, profile: 'cpp-build' as const, nonce: '2'.repeat(48), digest, baseSha: sha, files: { 'main.cpp': 'int main(){return 0;}' }, tests: ['main.cpp'], includeOutput: true };
  validateJob(pyJob);
  validateJob(cppJob);
  assert.throws(() => validateJob({ ...cppJob, tests: ['main.py'] }));

  const img = `registry.invalid/sandbox@sha256:${'b'.repeat(64)}`;
  const id = 'agent-11111111-2222-3333-4444-555555555555';
  assert.ok(dockerArguments(img, id, 'python-test').includes('--entrypoint=python3'));
  assert.ok(dockerArguments(img, id, 'cpp-build').includes('--entrypoint=sh'));
  assert.ok(dockerArguments(img, id, 'cpp-build').includes('--network=none'));
});

test('Copilot Agent HTTP API runs session, followup, and enforces demo publish guard', async t => {
  const root = mkdtempSync(join(tmpdir(), 'copilot-http-'));
  const origin = 'http://127.0.0.1:4180';
  const demo = new DemoAdapter();
  demo.snapshot = async (_identity, _id, commit) => ({
    truncated: false,
    entries: [{ name: 'README.md', path: 'README.md', type: 'file' as const, size: 8 }],
    readFile: async path => fileResponse(path, commit, Buffer.from('# 课程\n'), 8, ''),
  });
  let step = 0;
  const app = await createApp({
    env: {
      MODE: 'demo',
      NODE_ENV: 'test',
      PORTAL_ORIGIN: origin,
      AI_BASE_URL: aiConfig.baseUrl,
      AI_MODEL: aiConfig.model,
      AI_API_KEY: aiConfig.apiKey,
      WEB_COPILOT_AGENT_ENABLED: 'true',
      COPILOT_AGENT_DB_PATH: join(root, 'copilot.sqlite'),
      COPILOT_AGENT_ENCRYPTION_KEY: 'c'.repeat(64),
    },
    demoAdapter: demo,
    staticRoot: false,
    aiFetch: async () => {
      step++;
      const payload = step === 1
        ? { steps: [{ action: 'read_file', path: 'README.md' }, { action: 'edit_file', path: 'README.md', oldText: '# 课程', newText: '# 课程项目' }, { action: 'finish', summary: '已更新 README 标题。' }] }
        : { steps: [{ action: 'edit_file', path: 'README.md', oldText: '# 课程项目', newText: '# 珞珈课程项目' }, { action: 'finish', summary: '已按追问更新标题。' }] };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }));
    },
  });
  t.after(async () => { await app.close(); rmSync(root, { recursive: true, force: true }); });

  const anon = await app.inject('/api/portal/v1/me');
  const getCookie = (r: any) => String(r.headers['set-cookie']).split(';')[0];
  const loginRes = await app.inject({
    method: 'POST',
    url: '/auth/demo',
    headers: { cookie: getCookie(anon), origin, 'x-csrf-token': anon.json().csrfToken },
    payload: { login: 'lin' },
  });
  const headers = { cookie: getCookie(loginRes), origin, 'x-csrf-token': loginRes.json().csrfToken };
  const repoId = 2;

  const statusRes = await app.inject({ url: '/api/portal/v1/copilot-agent/status', headers });
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusRes.json().enabled, true);

  const createdRes = await app.inject({
    method: 'POST',
    url: `/api/portal/v1/repos/${repoId}/copilot-agent/sessions`,
    headers,
    payload: { instruction: '完善 README 标题' },
  });
  assert.equal(createdRes.statusCode, 202, createdRes.body);
  const sessionId = createdRes.json().id;

  let detail: any;
  for (let i = 0; i < 40; i++) {
    detail = (await app.inject({ url: `/api/portal/v1/repos/${repoId}/copilot-agent/sessions/${sessionId}`, headers })).json();
    if (detail.state === 'ready' || detail.state === 'failed') break;
    await new Promise(r => setTimeout(r, 25));
  }
  assert.equal(detail.state, 'ready');
  assert.equal(detail.changes[0].path, 'README.md');

  const followRes = await app.inject({
    method: 'POST',
    url: `/api/portal/v1/repos/${repoId}/copilot-agent/sessions/${sessionId}/followup`,
    headers,
    payload: { instruction: '加上珞珈二字' },
  });
  assert.equal(followRes.statusCode, 202, followRes.body);
  for (let i = 0; i < 40; i++) {
    detail = (await app.inject({ url: `/api/portal/v1/repos/${repoId}/copilot-agent/sessions/${sessionId}`, headers })).json();
    if (detail.state === 'ready' || detail.state === 'failed') break;
    await new Promise(r => setTimeout(r, 25));
  }
  assert.equal(detail.state, 'ready');
  assert.ok(detail.changes[0].after.includes('珞珈课程项目'));

  const publishRes = await app.inject({
    method: 'POST',
    url: `/api/portal/v1/repos/${repoId}/copilot-agent/sessions/${sessionId}/publish`,
    headers,
    payload: { digest: detail.digest },
  });
  assert.equal(publishRes.statusCode, 422);
});
