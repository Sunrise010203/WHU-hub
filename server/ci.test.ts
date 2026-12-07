import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import type { FastifyInstance, HTTPMethods } from 'fastify';
import { CI_TEMPLATES } from '../shared/contracts';
import { createApp } from './app';
import { OAUTH_SCOPE_STRING } from './gitea';

const origin = 'http://127.0.0.1:4180';
const demoEnv = { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin };
const giteaBaseEnv = {
  MODE: 'gitea',
  NODE_ENV: 'test',
  PORTAL_ORIGIN: origin,
  GITEA_URL: 'https://git.example.invalid',
  GITEA_CLIENT_ID: 'ci-test-client',
  GITEA_CLIENT_SECRET: 's'.repeat(32),
};

const cookieOf = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];

async function loginDemo(app: FastifyInstance, user = 'lin') {
  const anonymous = await app.inject('/api/portal/v1/me');
  const r = await app.inject({
    method: 'POST',
    url: '/auth/demo',
    headers: { cookie: cookieOf(anonymous), origin, 'x-csrf-token': anonymous.json().csrfToken },
    payload: { login: user },
  });
  return { cookie: cookieOf(r), origin, 'x-csrf-token': r.json().csrfToken as string };
}

async function loginGitea(app: FastifyInstance) {
  const begin = await app.inject('/auth/login');
  const state = new URL(String(begin.headers.location)).searchParams.get('state');
  const finish = await app.inject({
    url: `/auth/callback?code=fake&state=${state}`,
    headers: { cookie: cookieOf(begin) },
  });
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookieOf(finish) } });
  return { cookie: cookieOf(finish), origin, 'x-csrf-token': me.json().csrfToken as string };
}

const call = (app: FastifyInstance, headers: Record<string, string>, path: string, payload?: object, method: HTTPMethods = 'POST', id = 2) =>
  app.inject({ method, url: `/api/portal/v1/repos/${id}/ci${path}`, headers, payload });

const commitA = 'a'.repeat(40);
const commitB = 'b'.repeat(40);

test('demo mode exposes templates and reports CI unavailable without fake runs', async t => {
  const app = await createApp({ env: demoEnv, staticRoot: false });
  t.after(() => app.close());

  assert.equal((await app.inject('/api/portal/v1/repos/2/ci/overview')).statusCode, 401);
  const headers = await loginDemo(app, 'lin');

  const overview = await call(app, headers, '/overview', undefined, 'GET');
  assert.equal(overview.statusCode, 200);
  assert.equal(overview.json().available, false);
  assert.equal(overview.json().mode, 'demo');
  assert.deepEqual(overview.json().runs, []);
  assert.deepEqual(overview.json().workflows, []);

  const templates = await call(app, headers, '/templates', undefined, 'GET');
  assert.equal(templates.statusCode, 200);
  assert.equal(templates.json().items.length, CI_TEMPLATES.length);

  const create = await call(app, headers, '/workflows', {
    branch: 'main',
    baseSha: commitA,
    filename: 'ci-basic.yml',
    content: CI_TEMPLATES[0].content,
  });
  assert.equal(create.statusCode, 422);
  assert.equal(create.json().error.code, 'ACTIONS_UNAVAILABLE');
});

test('gitea mode handles 404 Actions disabled gracefully as available=false', async t => {
  const app = await createApp({
    env: giteaBaseEnv,
    staticRoot: false,
    fetch: async url => {
      const path = new URL(String(url)).pathname;
      if (path === '/login/oauth/access_token') {
        return Response.json({ access_token: 'fake-user-token', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
      }
      if (path === '/api/v1/user') return Response.json({ id: 1, login: 'lin' });
      if (path === '/api/v1/repositories/2') {
        return Response.json({ id: 2, owner: { login: 'lin' }, name: 'repo', private: true, default_branch: 'main', html_url: 'https://git.example.invalid/lin/repo', permissions: { pull: true, push: true, admin: true } });
      }
      if (path === '/api/v1/repos/lin/repo/actions/runs') return new Response('', { status: 404 });
      throw new Error(`unexpected ${path}`);
    },
  });
  t.after(() => app.close());

  const headers = await loginGitea(app);
  const res = await call(app, headers, '/overview', undefined, 'GET');
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().available, false);
  assert.equal(res.json().mode, 'gitea');
  assert.equal(res.json().giteaActionsUrl, 'https://git.example.invalid/lin/repo/actions');
});

test('gitea mode lists workflows/runs/jobs, verifies ownership, redacts logs, and dispatches/reruns/cancels', async t => {
  const requests: Array<{ path: string; method: string; auth: string | null; redirect: RequestRedirect | undefined }> = [];
  let canWrite = true;
  let wrongRepoRun = false;
  let wrongRunJob = false;

  const app = await createApp({
    env: giteaBaseEnv,
    staticRoot: false,
    fetch: async (url, init) => {
      const parsed = new URL(String(url));
      const path = parsed.pathname;
      if (path === '/login/oauth/access_token') {
        return Response.json({ access_token: 'fake-user-token', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
      }
      requests.push({
        path,
        method: init?.method || 'GET',
        auth: new Headers(init?.headers).get('authorization'),
        redirect: init?.redirect,
      });
      if (path === '/api/v1/user') return Response.json({ id: 1, login: 'lin' });
      if (path === '/api/v1/repositories/2') {
        return Response.json({
          id: 2,
          owner: { login: 'lin' },
          name: 'repo',
          private: true,
          default_branch: 'main',
          html_url: 'https://git.example.invalid/lin/repo',
          permissions: { pull: true, push: canWrite, admin: canWrite },
        });
      }
      if (path === '/api/v1/repos/lin/repo/actions/runs' && (init?.method || 'GET') === 'GET') {
        return Response.json({
          total_count: 1,
          workflow_runs: [{
            id: 10,
            run_number: 3,
            display_title: 'ci: check ACCESS_TOKEN=secret123',
            workflow_id: 'ci-basic.yml',
            name: '基础验证工作流',
            event: 'push',
            head_branch: 'refs/heads/main',
            head_sha: commitA,
            status: 'completed',
            conclusion: 'failure',
            actor: { login: 'lin' },
            created_at: '2026-12-07T08:00:00Z',
            updated_at: '2026-12-07T08:01:00Z',
          }],
        });
      }
      if (path === '/api/v1/repos/lin/repo/actions/workflows') {
        return Response.json({
          workflows: [{ id: 'ci-basic.yml', name: '基础验证工作流', path: '.gitea/workflows/ci-basic.yml', state: 'active' }],
        });
      }
      if (path === '/api/v1/repos/lin/repo/actions/runs/10') {
        return Response.json({
          id: 10,
          run_number: 3,
          title: 'ci: test',
          name: '基础验证工作流',
          head_branch: 'main',
          head_sha: commitA,
          status: 'completed',
          conclusion: 'failure',
          repository: { id: wrongRepoRun ? 999 : 2 },
        });
      }
      if (path === '/api/v1/repos/lin/repo/actions/runs/10/jobs') {
        return Response.json({
          jobs: [{
            id: 20,
            run_id: wrongRunJob ? 99 : 10,
            name: 'ci/test',
            status: 'completed',
            conclusion: 'failure',
            runner_name: 'whu-gz-runner-01',
            steps: [{ number: 1, name: '运行测试', status: 'completed', conclusion: 'failure' }],
          }],
        });
      }
      if (path === '/api/v1/repos/lin/repo/actions/jobs/20') {
        return Response.json({ id: 20, run_id: 10, name: 'ci/test', status: 'completed', conclusion: 'failure' });
      }
      if (path === '/api/v1/repos/lin/repo/actions/jobs/20/logs') {
        return new Response('Step 1 failed\nAPI_KEY=do-not-leak-me\nExit code 1');
      }
      if (path === '/api/v1/repos/lin/repo/actions/workflows/ci-basic.yml/dispatches' && init?.method === 'POST') {
        return new Response(null, { status: 204 });
      }
      if (path === '/api/v1/repos/lin/repo/actions/runs/10/rerun' && init?.method === 'POST') {
        return new Response(null, { status: 204 });
      }
      if (path === '/api/v1/repos/lin/repo/actions/runs/10/cancel' && init?.method === 'POST') {
        return new Response(null, { status: 204 });
      }
      throw new Error(`unexpected ${init?.method || 'GET'} ${path}`);
    },
  });
  t.after(() => app.close());

  const headers = await loginGitea(app);

  const ov = await call(app, headers, '/overview?page=1&branch=main&status=failure', undefined, 'GET');
  assert.equal(ov.statusCode, 200, ov.body);
  assert.equal(ov.json().available, true);
  assert.equal(ov.json().workflows.length, 1);
  assert.equal(ov.json().runs[0].branch, 'main');
  assert.ok(!ov.json().runs[0].title.includes('secret123'));

  const jobs = await call(app, headers, '/runs/10/jobs', undefined, 'GET');
  assert.equal(jobs.statusCode, 200, jobs.body);
  assert.equal(jobs.json().jobs[0].runnerName, 'whu-gz-runner-01');
  assert.equal(jobs.json().jobs[0].steps[0].conclusion, 'failure');

  const log = await call(app, headers, '/runs/10/jobs/20/log', undefined, 'GET');
  assert.equal(log.statusCode, 200, log.body);
  assert.ok(!log.json().text.includes('do-not-leak-me'));
  assert.ok(log.json().text.includes('[REDACTED]'));
  assert.equal(log.json().redactions, 1);

  wrongRepoRun = true;
  assert.equal((await call(app, headers, '/runs/10/jobs', undefined, 'GET')).statusCode, 404);
  wrongRepoRun = false;

  wrongRunJob = true;
  assert.equal((await call(app, headers, '/runs/10/jobs', undefined, 'GET')).statusCode, 404);
  wrongRunJob = false;

  assert.equal((await call(app, headers, '/workflows/ci-basic.yml/dispatch', { ref: 'main' })).statusCode, 200);
  assert.equal((await call(app, headers, '/runs/10/rerun', {})).statusCode, 200);
  assert.equal((await call(app, headers, '/runs/10/cancel', {})).statusCode, 200);

  // CSRF check
  assert.equal((await app.inject({
    method: 'POST',
    url: '/api/portal/v1/repos/2/ci/runs/10/rerun',
    headers: { cookie: headers.cookie, origin },
    payload: {},
  })).statusCode, 403);

  // Read-only user rejected on writes
  canWrite = false;
  assert.equal((await call(app, headers, '/workflows/ci-basic.yml/dispatch', { ref: 'main' })).statusCode, 403);
  assert.equal((await call(app, headers, '/runs/10/rerun', {})).statusCode, 403);
  assert.equal((await call(app, headers, '/runs/10/cancel', {})).statusCode, 403);

  assert.ok(requests.every(r => r.auth === 'Bearer fake-user-token' && r.redirect === 'manual'));
});

test('workflow creation validates YAML, blocks unsafe options, detects conflicts, and audits creation', async t => {
  let branchHead = commitA;
  let existingFile = false;
  const createdPayloads: unknown[] = [];

  const app = await createApp({
    env: giteaBaseEnv,
    staticRoot: false,
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === '/login/oauth/access_token') {
        return Response.json({ access_token: 'fake-user-token', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
      }
      if (path === '/api/v1/user') return Response.json({ id: 1, login: 'lin' });
      if (path === '/api/v1/repositories/2') {
        return Response.json({
          id: 2,
          owner: { login: 'lin' },
          name: 'repo',
          private: true,
          default_branch: 'main',
          permissions: { pull: true, push: true, admin: true },
        });
      }
      if (path === '/api/v1/repos/lin/repo/branches/main') {
        return Response.json({ name: 'main', commit: { id: branchHead } });
      }
      if (path === '/api/v1/repos/lin/repo/contents/.gitea/workflows/ci-basic.yml' && (init?.method || 'GET') === 'GET') {
        return existingFile ? Response.json({ path: '.gitea/workflows/ci-basic.yml' }) : new Response('', { status: 404 });
      }
      if (path === '/api/v1/repos/lin/repo/contents/.gitea/workflows/ci-basic.yml' && init?.method === 'POST') {
        createdPayloads.push(JSON.parse(String(init.body)));
        return Response.json({
          content: { path: '.gitea/workflows/ci-basic.yml', html_url: 'https://git.example.invalid/lin/repo/src/branch/main/.gitea/workflows/ci-basic.yml' },
          commit: { sha: commitB },
        }, { status: 201 });
      }
      throw new Error(`unexpected ${init?.method || 'GET'} ${path}`);
    },
  });
  t.after(() => app.close());

  const headers = await loginGitea(app);

  // Invalid filename
  assert.equal((await call(app, headers, '/workflows', {
    branch: 'main',
    baseSha: commitA,
    filename: '../bad.yml',
    content: CI_TEMPLATES[0].content,
  })).statusCode, 400);

  // Invalid YAML structure (missing jobs)
  assert.equal((await call(app, headers, '/workflows', {
    branch: 'main',
    baseSha: commitA,
    filename: 'ci-basic.yml',
    content: 'name: broken\non: [push]\n',
  })).statusCode, 422);

  // Unsafe privileged mode
  assert.equal((await call(app, headers, '/workflows', {
    branch: 'main',
    baseSha: commitA,
    filename: 'ci-basic.yml',
    content: 'on: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    container:\n      image: node:22\n      privileged: true\n    steps:\n      - run: echo hi\n',
  })).statusCode, 422);

  // Unsafe docker.sock mount
  assert.equal((await call(app, headers, '/workflows', {
    branch: 'main',
    baseSha: commitA,
    filename: 'ci-basic.yml',
    content: 'on: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    container:\n      image: node:22\n      volumes:\n        - /var/run/docker.sock:/var/run/docker.sock\n    steps:\n      - run: echo hi\n',
  })).statusCode, 422);

  // Stale baseSha -> 409
  branchHead = commitB;
  assert.equal((await call(app, headers, '/workflows', {
    branch: 'main',
    baseSha: commitA,
    filename: 'ci-basic.yml',
    content: CI_TEMPLATES[0].content,
  })).statusCode, 409);
  branchHead = commitA;

  // Existing workflow -> 409
  existingFile = true;
  assert.equal((await call(app, headers, '/workflows', {
    branch: 'main',
    baseSha: commitA,
    filename: 'ci-basic.yml',
    content: CI_TEMPLATES[0].content,
  })).statusCode, 409);
  existingFile = false;

  // Success -> 201 + audit event
  const ok = await call(app, headers, '/workflows', {
    templateId: 'basic',
    branch: 'main',
    baseSha: commitA,
    filename: 'ci-basic.yml',
    content: CI_TEMPLATES[0].content,
    message: 'ci: add basic check',
  });
  assert.equal(ok.statusCode, 201, ok.body);
  assert.equal(ok.json().path, '.gitea/workflows/ci-basic.yml');
  assert.equal(ok.json().commitSha, commitB);
  assert.equal(createdPayloads.length, 1);

  const audit = await app.inject({ url: '/api/portal/v1/repos/2/security/audit?page=1', headers });
  assert.equal(audit.statusCode, 200);
  assert.ok(audit.json().items.some((e: { event: string; detail: string }) => e.event === 'ci.workflow.created' && e.detail === '.gitea/workflows/ci-basic.yml@main'));
});

test('ops CI runner configs parse cleanly and enforce container isolation', () => {
  const runnerConfig = parseYaml(readFileSync(new URL('../ops/ci-runner/config.yaml', import.meta.url), 'utf8')) as {
    runner: { capacity: number; labels: string[] };
    container: { privileged: boolean; valid_volumes: unknown[]; docker_host: string; options: string; network: string };
    cache: { enabled: boolean };
  };
  assert.equal(runnerConfig.runner.capacity, 1);
  assert.ok(runnerConfig.runner.labels.some(l => l.startsWith('ubuntu-latest:')));
  assert.equal(runnerConfig.container.privileged, false);
  assert.deepEqual(runnerConfig.container.valid_volumes, []);
  assert.equal(runnerConfig.container.docker_host, '');
  assert.equal(runnerConfig.container.network, 'whu-ci-net');
  assert.match(runnerConfig.container.options, /--cap-drop=ALL/);
  assert.match(runnerConfig.container.options, /no-new-privileges:true/);
  assert.equal(runnerConfig.cache.enabled, true);

  const compose = parseYaml(readFileSync(new URL('../ops/ci-runner/compose.runner.yaml', import.meta.url), 'utf8')) as {
    services: { 'act-runner': { image: string; volumes: string[]; mem_limit: string } };
  };
  assert.ok(compose.services['act-runner'].image.includes('gitea/act_runner'));
  assert.ok(compose.services['act-runner'].volumes.includes('./config.yaml:/config.yaml:ro'));
  assert.equal(compose.services['act-runner'].mem_limit, '256m');

  const verifyWorkflow = parseYaml(readFileSync(new URL('../ops/ci-runner/verify-runner-ci.yml', import.meta.url), 'utf8')) as {
    jobs: Record<string, unknown>;
  };
  assert.ok(Object.keys(verifyWorkflow.jobs).length > 0);
});
