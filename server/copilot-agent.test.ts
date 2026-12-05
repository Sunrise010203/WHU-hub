import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dockerArguments, validateJob } from '../ops/agent-verifier';
import { createApp } from './app';
import { computeChanges, copilotPath, parseAgentResponse, runCopilotTurn } from './copilot-agent';
import { CopilotAgentStore, type StoredCopilotSession } from './copilot-agent-store';
import { DemoAdapter } from './demo';
import { fileResponse, type ProjectSnapshot } from './domain';
import { OAUTH_SCOPE_STRING } from './gitea';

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

test('runCopilotTurn preserves CRLF line endings when AI sends LF edits', async () => {
  const files = {
    'src/main.cpp': '#include <iostream>\r\nint main() {\r\n  std::cout << "hi";\r\n  return 0;\r\n}\r\n',
  };
  let call = 0;
  const result = await runCopilotTurn({
    ai: aiConfig,
    aiFetch: async () => {
      call++;
      const payload = call === 1
        ? { steps: [{ action: 'read_file', path: 'src/main.cpp' }, { action: 'edit_file', path: 'src/main.cpp', oldText: 'int main() {\n  std::cout << "hi";', newText: '// 中文入口注释\nint main() {\n  std::cout << "hello world";' }, { action: 'finish', summary: '已修改输出并保留 CRLF。' }] }
        : { action: 'finish', summary: '完成。' };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }));
    },
    verifier: null,
    verifierProfiles: [],
    snapshot: makeSnapshot(files),
    baseSha: sha,
    instruction: '修改输出并加注释',
    history: [],
    baseFiles: {},
    edits: {},
    isCancelled: () => false,
    onProgress: () => {},
  });
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0].after, '#include <iostream>\r\n// 中文入口注释\r\nint main() {\r\n  std::cout << "hello world";\r\n  return 0;\r\n}\r\n');

  const rewritten = await runCopilotTurn({
    ai: aiConfig,
    aiFetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ steps: [
      { action: 'write_file', path: 'src/main.cpp', content: '#include <iostream>\nint main() {\n  std::cout << "hi";\n  return 1;\n}\n' },
      { action: 'finish', summary: '整体重写。' },
    ] }) } }] })),
    verifier: null,
    verifierProfiles: [],
    snapshot: makeSnapshot(files),
    baseSha: sha,
    instruction: '改返回值',
    history: [],
    baseFiles: {},
    edits: {},
    isCancelled: () => false,
    onProgress: () => {},
  });
  assert.equal(rewritten.changes[0].after, '#include <iostream>\r\nint main() {\r\n  std::cout << "hi";\r\n  return 1;\r\n}\r\n');
  assert.equal(rewritten.changes[0].added, 1);
  assert.equal(rewritten.changes[0].removed, 1);

  const singleLine = await runCopilotTurn({
    ai: aiConfig,
    aiFetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ steps: [
      { action: 'edit_file', path: 'src/main.cpp', oldText: 'int main() {', newText: '// 程序入口\nint main() {' },
      { action: 'finish', summary: '加注释。' },
    ] }) } }] })),
    verifier: null,
    verifierProfiles: [],
    snapshot: makeSnapshot(files),
    baseSha: sha,
    instruction: '加注释',
    history: [],
    baseFiles: {},
    edits: {},
    isCancelled: () => false,
    onProgress: () => {},
  });
  assert.equal(singleLine.changes[0].after, '#include <iostream>\r\n// 程序入口\r\nint main() {\r\n  std::cout << "hi";\r\n  return 0;\r\n}\r\n');
});

test('Copilot Agent runs end-to-end in Gitea mode from OAuth login through Issue session, followup, and PR publish', async t => {
  const root = mkdtempSync(join(tmpdir(), 'copilot-gitea-e2e-'));
  const origin = 'http://127.0.0.1:4180';
  const giteaUrl = 'https://gitea.invalid';
  const baseSha = 'a'.repeat(40);
  const treeSha = 'b'.repeat(40);
  const publishedSha = 'c'.repeat(40);
  const README_CONTENT = '# Course Demo\n\nInitial text.\n';
  const README_BLOB_SHA = 'e'.repeat(40);

  const branches = new Map<string, string>([['main', baseSha]]);
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  let createdPull: any = null;

  const giteaFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname;
    const method = init?.method || 'GET';
    const rawBody = typeof init?.body === 'string' ? init.body : undefined;
    let body: any;
    try { body = rawBody ? JSON.parse(rawBody) : undefined; } catch { body = rawBody; }
    calls.push({ method, path, body });

    if (path === '/login/oauth/access_token' && method === 'POST') {
      return Response.json({ access_token: 'gitea-token-123', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    }
    if (path === '/api/v1/user') {
      return Response.json({ id: 1, login: 'lin', full_name: '林同学', active: true });
    }
    if (path === '/api/v1/repos/search') {
      return Response.json({ data: [{ id: 1 }] }, { headers: { 'x-total-count': '1' } });
    }
    if (path === '/api/v1/repositories/1') {
      return Response.json({
        id: 1, owner: { id: 1, login: 'lin', type: 'User' }, name: 'course-demo',
        description: '课程示例仓库', private: false, language: 'JavaScript', default_branch: 'main',
        empty: false, archived: false, has_issues: true, has_pull_requests: true,
        permissions: { pull: true, push: true, admin: true },
      });
    }
    if (path === '/api/v1/repos/lin/course-demo/branches' && method === 'GET') {
      return Response.json([...branches.entries()].map(([name, id]) => ({ name, commit: { id } })));
    }
    if (path === '/api/v1/repos/lin/course-demo/branches' && method === 'POST') {
      assert.equal(body.old_ref_name, baseSha);
      branches.set(body.new_branch_name, baseSha);
      return Response.json({ name: body.new_branch_name, commit: { id: baseSha } }, { status: 201 });
    }
    if (path.startsWith('/api/v1/repos/lin/course-demo/branches/') && method === 'GET') {
      const name = decodeURIComponent(path.split('/').pop()!);
      const id = branches.get(name);
      return id ? Response.json({ name, commit: { id } }) : new Response('', { status: 404 });
    }
    if (path === `/api/v1/repos/lin/course-demo/contents`) {
      if (method === 'GET') {
        return Response.json([{ name: 'README.md', path: 'README.md', type: 'file', size: Buffer.byteLength(README_CONTENT), sha: README_BLOB_SHA }]);
      }
      if (method === 'POST') {
        assert.equal(body.force_push, false);
        assert.equal(body.files.length, 1);
        assert.equal(body.files[0].path, 'README.md');
        assert.equal(body.files[0].operation, 'update');
        assert.equal(body.files[0].sha, createHash('sha1').update(`blob ${Buffer.byteLength(README_CONTENT)}\0`).update(README_CONTENT).digest('hex'));
        branches.set(body.branch, publishedSha);
        return Response.json({ commit: { sha: publishedSha } }, { status: 201 });
      }
    }
    if (path === `/api/v1/repos/lin/course-demo/git/commits/${baseSha}`) {
      return Response.json({ sha: baseSha, commit: { tree: { sha: treeSha } } });
    }
    if (path === `/api/v1/repos/lin/course-demo/git/commits/${publishedSha}`) {
      return Response.json({ sha: publishedSha, parents: [{ sha: baseSha }] });
    }
    if (path === `/api/v1/repos/lin/course-demo/git/trees/${treeSha}`) {
      return Response.json({
        tree: [{ path: 'README.md', type: 'blob', mode: '100644', sha: README_BLOB_SHA, size: Buffer.byteLength(README_CONTENT) }],
        truncated: false, total_count: 1,
      });
    }
    if (path === `/api/v1/repos/lin/course-demo/git/blobs/${README_BLOB_SHA}`) {
      return Response.json({ content: Buffer.from(README_CONTENT).toString('base64'), encoding: 'base64', size: Buffer.byteLength(README_CONTENT) });
    }
    if (path === '/api/v1/repos/lin/course-demo/issues/1' && method === 'GET') {
      return Response.json({
        number: 1, title: '完善 README 说明', body: '请加上安装说明', state: 'open',
        user: { id: 1, login: 'lin', full_name: '林同学' },
        created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
      });
    }
    if (path === '/api/v1/repos/lin/course-demo/pulls' && method === 'POST') {
      createdPull = {
        number: 1, title: body.title, body: body.body, state: 'open', merged: false, mergeable: true,
        user: { id: 1, login: 'lin', full_name: '林同学' },
        base: { ref: body.base, sha: baseSha, repo: { id: 1 } },
        head: { ref: body.head, sha: publishedSha, repo: { id: 1 } },
        created_at: '2026-12-05T00:00:00Z', updated_at: '2026-12-05T00:00:00Z',
      };
      return Response.json(createdPull, { status: 201 });
    }
    if (path === '/api/v1/repos/lin/course-demo/topics') return Response.json({ topics: [] });
    if (path === '/api/v1/repos/lin/course-demo/languages') return Response.json({ JavaScript: 100 });
    return new Response(`Unexpected Gitea ${method} ${path}`, { status: 404 });
  };

  let aiStep = 0;
  const app = await createApp({
    env: {
      MODE: 'gitea',
      NODE_ENV: 'test',
      PORTAL_ORIGIN: origin,
      GITEA_URL: giteaUrl,
      GITEA_CLIENT_ID: 'client-id',
      GITEA_CLIENT_SECRET: 'client-secret',
      AI_BASE_URL: aiConfig.baseUrl,
      AI_MODEL: aiConfig.model,
      AI_API_KEY: aiConfig.apiKey,
      WEB_COPILOT_AGENT_ENABLED: 'true',
      COPILOT_AGENT_DB_PATH: join(root, 'copilot.sqlite'),
      COPILOT_AGENT_ENCRYPTION_KEY: 'd'.repeat(64),
    },
    staticRoot: false,
    fetch: giteaFetch,
    aiFetch: async () => {
      aiStep++;
      const payload = aiStep === 1
        ? { steps: [{ action: 'read_file', path: 'README.md' }, { action: 'edit_file', path: 'README.md', oldText: 'Initial text.', newText: '## 安装步骤\n\n运行 npm install。' }, { action: 'finish', summary: '已结合 Issue #1 更新 README。' }] }
        : { steps: [{ action: 'edit_file', path: 'README.md', oldText: '运行 npm install。', newText: '运行 npm install && npm test。' }, { action: 'finish', summary: '已按追问补充测试命令。' }] };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }));
    },
  });
  t.after(async () => { await app.close(); rmSync(root, { recursive: true, force: true }); });

  const loginRes = await app.inject('/auth/login');
  assert.equal(loginRes.statusCode, 302);
  const state = new URL(String(loginRes.headers.location)).searchParams.get('state')!;
  const anonCookie = String(loginRes.headers['set-cookie']).split(';')[0];

  const cbRes = await app.inject({ url: `/auth/callback?code=auth-code-1&state=${encodeURIComponent(state)}`, headers: { cookie: anonCookie } });
  assert.equal(cbRes.statusCode, 302);
  const authCookie = String(cbRes.headers['set-cookie']).split(';')[0];

  const meRes = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: authCookie } });
  assert.equal(meRes.statusCode, 200);
  const me = meRes.json();
  assert.equal(me.collaborationFeatures?.copilotAgent, true);
  const headers = { cookie: authCookie, origin, 'x-csrf-token': me.csrfToken };

  const reposRes = await app.inject({ url: '/api/portal/v1/repos?scope=mine&page=1&limit=50', headers });
  assert.equal(reposRes.statusCode, 200);
  assert.equal(reposRes.json().items[0].id, 1);

  const statusRes = await app.inject({ url: '/api/portal/v1/copilot-agent/status', headers });
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusRes.json().enabled, true);

  const created = await app.inject({
    method: 'POST',
    url: '/api/portal/v1/repos/1/copilot-agent/sessions',
    headers,
    payload: { instruction: '根据 Issue 更新 README', issue: 1 },
  });
  assert.equal(created.statusCode, 202, created.body);
  const sessionId = created.json().id;

  let detail: any;
  for (let i = 0; i < 40; i++) {
    detail = (await app.inject({ url: `/api/portal/v1/repos/1/copilot-agent/sessions/${sessionId}`, headers })).json();
    if (detail.state === 'ready' || detail.state === 'failed') break;
    await new Promise(r => setTimeout(r, 25));
  }
  assert.equal(detail.state, 'ready');
  assert.equal(detail.issueNumber, 1);
  assert.ok(detail.changes[0].after.includes('## 安装步骤'));

  const follow = await app.inject({
    method: 'POST',
    url: `/api/portal/v1/repos/1/copilot-agent/sessions/${sessionId}/followup`,
    headers,
    payload: { instruction: '补充 npm test' },
  });
  assert.equal(follow.statusCode, 202, follow.body);
  for (let i = 0; i < 40; i++) {
    detail = (await app.inject({ url: `/api/portal/v1/repos/1/copilot-agent/sessions/${sessionId}`, headers })).json();
    if (detail.state === 'ready' || detail.state === 'failed') break;
    await new Promise(r => setTimeout(r, 25));
  }
  assert.equal(detail.state, 'ready');
  assert.ok(detail.changes[0].after.includes('npm test'));

  const pub = await app.inject({
    method: 'POST',
    url: `/api/portal/v1/repos/1/copilot-agent/sessions/${sessionId}/publish`,
    headers,
    payload: { digest: detail.digest, title: 'docs: update README' },
  });
  assert.equal(pub.statusCode, 200, pub.body);
  const pubJson = pub.json();
  assert.equal(pubJson.state, 'published');
  assert.equal(pubJson.pullNumber, 1);
  assert.ok(calls.some(c => c.method === 'POST' && c.path === '/api/v1/repos/lin/course-demo/branches'));
  assert.ok(calls.some(c => c.method === 'POST' && c.path === '/api/v1/repos/lin/course-demo/contents'));
  assert.ok(calls.some(c => c.method === 'POST' && c.path === '/api/v1/repos/lin/course-demo/pulls'));
});
