import assert from 'node:assert/strict';
import test from 'node:test';
import { createVsixHandoffs, type IssueHandoff } from './vsix-handoff';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';
import Fastify from 'fastify';
import { campusRoutes } from './campus-routes';
import { CampusStore } from './campus-store';
import { DemoAdapter } from './demo';
import type { Repository, User } from '../shared/contracts';

const origin = 'https://forge.example.edu';
const target: IssueHandoff = { kind: 'issue', repoId: 42, issue: 7 };

test('VSIX handoff is one-use and resolves current context rather than storing a private snapshot', async () => {
  const handoffs = createVsixHandoffs(origin);
  const grant = handoffs.issue('session-a', target);
  const uri = new URL(grant.uri);
  assert.equal(uri.origin, 'null');
  assert.equal(uri.hostname, 'whuhub-local.whuhub-local-agent');
  assert.equal(uri.pathname, '/workbench');
  assert.deepEqual([...uri.searchParams.keys()], ['origin', 'code']);
  const code = uri.searchParams.get('code');
  let reads = 0;
  const resolve = async (session: string, requested: typeof target) => {
    assert.equal(session, 'session-a');
    assert.deepEqual(requested, target);
    reads++;
    return { title: 'fresh issue' };
  };
  assert.deepEqual(await handoffs.redeem(code, origin, resolve), { title: 'fresh issue' });
  await assert.rejects(handoffs.redeem(code, origin, resolve), { status: 404 });
  assert.equal(reads, 1);
});

test('invalid, cross-origin and expired codes do not reach the resolver', async () => {
  let now = 0;
  const handoffs = createVsixHandoffs(origin, () => now);
  const code = new URL(handoffs.issue('session-a', target).uri).searchParams.get('code');
  const resolve = async () => assert.fail('must not disclose context');
  await assert.rejects(handoffs.redeem('bad', origin, resolve), { status: 404 });
  await assert.rejects(handoffs.redeem(code, 'https://other.example.edu', resolve), { status: 404 });
  now += 120_000;
  await assert.rejects(handoffs.redeem(code, origin, resolve), { status: 404 });
});

test('concurrent redemption is blocked and a failed permission check cannot be replayed', async () => {
  const handoffs = createVsixHandoffs(origin);
  const code = new URL(handoffs.issue('revoked-session', target).uri).searchParams.get('code');
  const first = handoffs.redeem(code, origin, async () => { throw Error('session revoked'); });
  const second = handoffs.redeem(code, origin, async () => assert.fail('already consumed'));
  await assert.rejects(first, /session revoked/);
  await assert.rejects(second, { status: 404 });
});

test('portal HTTP handoff rechecks repository permissions and browser login without allowing requests to write Gitea', async t => {
  const portal = 'http://127.0.0.1:4981';
  const user = { id: 1, login: 'student', full_name: 'Student' }, sha = 'a'.repeat(40);
  let writable = true, body = 'before', state = 'open';
  const app = await createApp({ staticRoot: false, pagesListen: false, env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: portal,
    GITEA_URL: 'https://git.example.edu', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', WEB_VSIX_WORKBENCH_ENABLED: 'true' }, fetch: async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: 'fixture', expires_in: 3600, token_type: 'Bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(init?.method || 'GET', 'GET');
    if (path === '/api/v1/user') return Response.json(user);
    if (path === '/api/v1/repositories/42') return Response.json({ id: 42, owner: user, name: 'project', private: true, default_branch: 'main', permissions: { pull: true, push: writable }, has_issues: true, has_pull_requests: true });
    if (path === '/api/v1/repos/student/project/issues/7') return Response.json({ number: 7, user, title: 'Issue', body, state });
    if (path === '/api/v1/repos/student/project/branches') return Response.json([{ name: 'main', commit: { id: sha } }]);
    return new Response(null, { status: 404 });
  } });
  t.after(() => app.close());
  const cookieOf = (headers: { 'set-cookie'?: unknown }) => String(headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login');
  const auth = await app.inject({ url: '/auth/callback?code=fixture&state=' + new URL(String(start.headers.location)).searchParams.get('state'), headers: { cookie: cookieOf(start.headers) } });
  assert.equal(auth.statusCode, 302, auth.body);
  const cookie = cookieOf(auth.headers);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  assert.equal(me.json().collaborationFeatures.vsixWorkbench, true);
  const web = { cookie, origin: portal, 'x-csrf-token': me.json().csrfToken };
  const issueUrl = '/api/portal/v1/repos/42/issues/7/vsix-handoff';
  const issue = (headers = web) => app.inject({ method: 'POST', url: issueUrl, headers, payload: {} });
  const grant = async () => {
    const result = await issue(); assert.equal(result.statusCode, 200, result.body);
    assert.equal(result.body.includes(body), false);
    return new URL(result.json().uri).searchParams.get('code');
  };
  const redeem = (code: unknown, headers: Record<string, string> = {}) => app.inject({ method: 'POST', url: '/api/portal/v1/vsix/redeem', headers: { 'x-whuhub-portal-origin': portal, ...headers }, payload: { code } });
  assert.equal((await issue({ ...web, 'x-csrf-token': '' })).statusCode, 403);
  const first = await grant(); body = 'after';
  assert.equal((await redeem(first, { origin: portal })).statusCode, 404);
  const redeemed = await redeem(first); assert.equal(redeemed.statusCode, 200, redeemed.body);
  assert.deepEqual(redeemed.json(), { profile: 'whuhub-vsix-issue-v1', kind: 'issue', repoId: 42, number: 7, title: 'Issue', body: 'after', repository: 'student/project', cloneUrl: 'https://git.example.edu/student/project.git', base: 'main', baseSha: sha, version: 'adcce3fcb44d1515a66bc4f1b064203e9d8af6811a52d49fd9452c661c1e8ee2' });
  assert.equal(redeemed.headers['set-cookie'], undefined);
  const revoked = await grant(); writable = false;
  assert.equal((await redeem(revoked)).statusCode, 404);
  writable = true;
  const closed = await grant(); state = 'closed';
  assert.equal((await redeem(closed)).statusCode, 404);
  state = 'open';
  const loggedOut = await grant();
  assert.equal((await app.inject({ method: 'POST', url: '/auth/logout', headers: web })).statusCode, 200);
  assert.equal((await redeem(loggedOut)).statusCode, 404);
});

test('course handoff enforces required enrollment, claim, private project and only the current student’s feedback', async t => {
  const app = Fastify(), store = new CampusStore();
  t.after(() => app.close());
  const teacher = { id: 1, login: 'teacher', name: 'Teacher' }, student = { id: 2, login: 'student', name: 'Student' }, other = { id: 3, login: 'other', name: 'Other' };
  const users = new Map<string, User>([teacher, student, other].map(user => [user.login, user]));
  const repo: Repository = { id: 42, owner: 'student', name: 'work', visibility: 'private', htmlUrl: 'https://git.example.edu/student/work', defaultBranch: 'main',
    description: '', language: '', updatedAt: '', stars: 0, topics: [], permissions: { read: true, write: true, admin: false } };
  const assignment = { id: 'aaa', kind: 'assignment' as const, teacher, students: [student.login], title: 'Course', description: 'Work', criteria: 'Check', deadline: null, createdAt: '', closed: false };
  const challenge = { ...assignment, id: 'bbb', kind: 'challenge' as const, students: [] };
  store.createTask(assignment); store.createTask(challenge);
  for (const participant of [student, other]) {
    const id = String(participant.id);
    store.submit({ id, taskId: assignment.id, student: participant, repositoryId: repo.id, repositoryName: 'student/work', commitSha: 'a'.repeat(40),
      paths: ['README.md'], note: '', createdAt: '', reviews: [], files: [] }, id, id);
    store.review(id, { id, teacher, feedback: `feedback for ${participant.login}`, verdict: 'accepted', createdAt: '' });
  }
  const campus = campusRoutes(app, new DemoAdapter(), store, { mode: 'gitea', env: { CAMPUS_TEACHER_LOGINS: teacher.login },
    requireUser: async request => ({ user: users.get(String(request.headers['x-fixture-user']))! }),
    access: async request => ({ identity: { user: users.get(String(request.headers['x-fixture-user']))! }, repo }),
    vsixHandoff: (_request, target) => target });
  app.get<{ Params: { id: string } }>('/fixture/:id', request => campus.workbenchContext(request, { kind: 'campus', taskId: request.params.id, repoId: repo.id }));
  app.setErrorHandler((error, _request, reply) => reply.code((error as { status?: number }).status || 500).send({ rejected: true }));
  const read = (actor: User, id = assignment.id) => app.inject({ url: '/fixture/' + id, headers: { 'x-fixture-user': actor.login } });
  const allowed = await read(student);
  assert.equal(allowed.statusCode, 200, allowed.body); assert.equal(allowed.json().feedback, 'feedback for student'); assert.equal(allowed.body.includes('feedback for other'), false);
  assert.equal((await read(other)).statusCode, 404);
  assert.equal((await read(teacher)).statusCode, 403);
  assert.equal((await read(student, challenge.id)).statusCode, 409);
  store.claim(challenge.id, student); assert.equal((await read(student, challenge.id)).statusCode, 200);
  repo.visibility = 'campus'; assert.equal((await read(student)).statusCode, 404);
  store.closeTask(challenge, true); assert.equal((await read(student, challenge.id)).statusCode, 409);
});
