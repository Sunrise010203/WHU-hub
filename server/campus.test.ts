import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createApp } from './app';
import { CampusStore } from './campus-store';
import { createCampusStore } from './campus-routes';
import { DemoAdapter } from './demo';

const API = '/api/portal/v1', origin = 'http://127.0.0.1:4180';
export async function campusLogin(app: FastifyInstance, login = 'lin') {
  const anon = await app.inject(`${API}/me`);
  const result = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login } });
  assert.equal(result.statusCode, 200, result.body);
  return { cookie: String(result.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': result.json().csrfToken };
}
const send = (app: FastifyInstance, headers: Record<string, string>, path: string, payload: unknown, method: 'POST' | 'PATCH' = 'POST') => app.inject({ method, url: `${API}/campus${path}`, headers, payload: payload as object });
const assignment = { kind: 'assignment', title: '温度统计', description: '实现均值计算', criteria: '空输入有明确处理', students: ['lin'], deadline: null };

test('campus: teachers publish, audience is private, snapshots and feedback bind immutable submissions', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test' }, staticRoot: false }); t.after(() => app.close());
  const teacher = await campusLogin(app, 'zhou'), lin = await campusLogin(app), chen = await campusLogin(app, 'chen');
  assert.equal((await app.inject(`${API}/campus/tasks`)).statusCode, 401);
  assert.equal((await send(app, lin, '/tasks', assignment)).statusCode, 403);
  assert.equal((await send(app, { ...teacher, origin: 'https://evil.example' }, '/tasks', assignment)).statusCode, 403);
  const created = await send(app, teacher, '/tasks', assignment); assert.equal(created.statusCode, 201, created.body);
  const id = created.json().id;
  assert.equal((await app.inject({ url: `${API}/campus/tasks?kind=assignment`, headers: chen })).json().items.length, 0);
  assert.equal((await app.inject({ url: `${API}/campus/tasks/${id}`, headers: chen })).statusCode, 404);
  const tree = (await app.inject({ url: `${API}/repos/2/tree?ref=main`, headers: lin })).json();
  const payload = { requestId: '11111111-1111-4111-8111-111111111111', repositoryId: 2, commitSha: tree.commitSha, paths: ['src/main.py'], note: '正式提交', confirm: true };
  const submitted = await send(app, lin, `/tasks/${id}/submissions`, payload); assert.equal(submitted.statusCode, 201, submitted.body);
  const sub = submitted.json(); assert.equal(sub.commitSha, tree.commitSha); assert.equal(sub.files.length, 1);
  assert.equal((await send(app, lin, `/tasks/${id}/submissions`, payload)).json().id, sub.id);
  assert.equal((await send(app, lin, `/tasks/${id}/submissions`, { ...payload, note: '伪造重试' })).statusCode, 409);
  assert.equal((await app.inject({ url: `${API}/campus/submissions/${sub.id}`, headers: chen })).statusCode, 404);
  assert.equal((await send(app, lin, `/submissions/${sub.id}/reviews`, { verdict: 'accepted', feedback: '通过' })).statusCode, 403);
  assert.equal((await send(app, teacher, `/submissions/${sub.id}/reviews`, { verdict: 'changes_requested', feedback: '补充空数组测试' })).statusCode, 201);
  const reread = (await app.inject({ url: `${API}/campus/submissions/${sub.id}`, headers: lin })).json();
  assert.equal(reread.files[0].content, sub.files[0].content); assert.equal(reread.reviews[0].feedback, '补充空数组测试');
  assert.equal((await send(app, teacher, `/tasks/${id}`, { closed: true }, 'PATCH')).statusCode, 200);
  assert.equal((await send(app, lin, `/tasks/${id}/submissions`, payload)).json().id, sub.id);
  assert.equal((await send(app, lin, `/tasks/${id}/submissions`, { ...payload, requestId: '22222222-2222-4222-8222-222222222222' })).statusCode, 409);
});

test('campus: challenges require claiming; file, role, deadline and version validation fail closed', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test' }, staticRoot: false }); t.after(() => app.close());
  const teacher = await campusLogin(app, 'zhou'), lin = await campusLogin(app);
  const result = await send(app, teacher, '/tasks', { ...assignment, kind: 'challenge', students: [] }); assert.equal(result.statusCode, 201, result.body);
  const id = result.json().id, commit = (await app.inject({ url: `${API}/repos/1/tree?ref=main`, headers: lin })).json().commitSha;
  const payload = { requestId: '33333333-3333-4333-8333-333333333333', repositoryId: 1, commitSha: commit, paths: ['README.md'], note: '', confirm: true };
  assert.equal((await send(app, lin, `/tasks/${id}/submissions`, payload)).statusCode, 409);
  assert.equal((await send(app, lin, `/tasks/${id}/claim`, {})).statusCode, 200);
  assert.equal((await send(app, lin, `/tasks/${id}/claim`, {})).statusCode, 200);
  for (const patch of [{ paths: ['.env'] }, { paths: ['../secret'] }, { paths: ['docs/sample.bin'] }, { paths: [] }, { commitSha: 'main' }, { commitSha: '0'.repeat(40) }, { repositoryId: 6 }, { confirm: false }, { student: 'zhou' }]) {
    assert.ok((await send(app, lin, `/tasks/${id}/submissions`, { ...payload, ...patch })).statusCode >= 400, JSON.stringify(patch));
  }
  assert.equal((await send(app, lin, `/tasks/${id}/submissions`, payload)).statusCode, 201);
  assert.equal((await send(app, teacher, '/tasks', { ...assignment, deadline: '2020-01-01T00:00:00Z' })).statusCode, 400);
  assert.equal((await send(app, teacher, '/tasks', { ...assignment, students: [] })).statusCode, 400);
  const detail = (await app.inject({ url: `${API}/campus/tasks/${id}`, headers: teacher })).json(); assert.equal(detail.claims.length, 1);
});

test('campus: SQLite persists task and immutable snapshot without persisting credentials', () => {
  const dir = mkdtempSync(join(tmpdir(), 'luojia-campus-')), path = join(dir, 'campus.sqlite');
  try {
    let store = new CampusStore(path);
    const task = { ...assignment, kind: 'assignment' as const, id: 'test-task', teacher: { id: 2, login: 'zhou', name: '周老师' }, createdAt: new Date().toISOString(), closed: false };
    store.createTask(task); store.close(); store = new CampusStore(path);
    assert.deepEqual(store.task(task.id), task);
    const submission = { id: 'persisted-submission', taskId: task.id, student: { id: 1, login: 'lin', name: '林同学' }, repositoryId: 2, repositoryName: 'lin/work', commitSha: '1'.repeat(40), paths: ['main.py'], note: '', createdAt: new Date().toISOString(), reviews: [], files: [{ path: 'main.py', content: 'print(1)' }] };
    store.submit(submission, 'persisted-request', 'digest'); store.close(); store = new CampusStore(path);
    assert.deepEqual(store.submission(submission.id), submission); store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('campus: database cannot be placed in a public asset directory', () => {
  for (const path of ['public/campus.sqlite', 'dist/campus.sqlite']) assert.throws(() => createCampusStore({ CAMPUS_DB_PATH: path }, 'gitea'), /static directory/);
});

test('campus: permission revoked during snapshot read never registers a submission', async t => {
  const adapter = new DemoAdapter(), original = adapter.snapshot.bind(adapter);
  adapter.snapshot = async (...args) => {
    const snapshot = await original(...args), readFile = snapshot.readFile;
    return { ...snapshot, readFile: async path => { const file = await readFile(path); adapter.revokeMember(2, 'lin'); return file; } };
  };
  const app = await createApp({ demoAdapter: adapter, env: { MODE: 'demo', NODE_ENV: 'test' }, staticRoot: false }); t.after(() => app.close());
  const teacher = await campusLogin(app, 'zhou'), lin = await campusLogin(app);
  const task = (await send(app, teacher, '/tasks', assignment)).json();
  const commitSha = (await app.inject({ url: `${API}/repos/2/tree?ref=main`, headers: lin })).json().commitSha;
  const response = await send(app, lin, `/tasks/${task.id}/submissions`, { requestId: '44444444-4444-4444-8444-444444444444', repositoryId: 2, commitSha, paths: ['src/main.py'], note: '', confirm: true });
  assert.equal(response.statusCode, 404);
  assert.equal((await app.inject({ url: `${API}/campus/tasks/${task.id}/submissions`, headers: teacher })).json().items.length, 0);
});

test('campus: deadline is checked again after reading the repository; oversize and forged file versions are rejected', async t => {
  const now = Date.now.bind(Date), deadline = new Date(now() + 60_000).toISOString(); let expired = false, corrupt = false, oversize = false;
  t.mock.method(Date, 'now', () => expired ? Date.parse(deadline) + 1 : now());
  const adapter = new DemoAdapter(), original = adapter.snapshot.bind(adapter);
  adapter.snapshot = async (...args) => {
    const snapshot = await original(...args), readFile = snapshot.readFile;
    return { ...snapshot, readFile: async path => { const file = await readFile(path); if (!corrupt && !oversize) expired = true; return { ...file, ...(corrupt ? { commitSha: '0'.repeat(40) } : {}), ...(oversize ? { size: 128 * 1024 + 1 } : {}) }; } };
  };
  const app = await createApp({ demoAdapter: adapter, env: { MODE: 'demo', NODE_ENV: 'test' }, staticRoot: false }); t.after(() => app.close());
  const teacher = await campusLogin(app, 'zhou'), lin = await campusLogin(app), task = (await send(app, teacher, '/tasks', { ...assignment, deadline })).json();
  const commitSha = (await app.inject({ url: `${API}/repos/2/tree?ref=main`, headers: lin })).json().commitSha;
  const payload = { requestId: '55555555-5555-4555-8555-555555555555', repositoryId: 2, commitSha, paths: ['src/main.py'], note: '', confirm: true };
  corrupt = true; assert.equal((await send(app, lin, `/tasks/${task.id}/submissions`, payload)).statusCode, 422);
  corrupt = false; oversize = true; assert.equal((await send(app, lin, `/tasks/${task.id}/submissions`, payload)).statusCode, 413);
  oversize = false; assert.equal((await send(app, lin, `/tasks/${task.id}/submissions`, payload)).statusCode, 409);
});
