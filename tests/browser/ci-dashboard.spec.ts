import { test, expect, type Page } from '@playwright/test';
import { expectSignedIn } from './ui-helpers';

async function loginDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expectSignedIn(page);
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
}

test('builds page shows CI notice in demo mode and renders starter templates', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await loginDemo(page);
  await page.goto('/repo/7/builds');

  await expect(page.getByRole('heading', { name: 'CI 流水线与构建诊断' })).toBeVisible();
  await expect(page.getByText('演示模式未连接真实 Gitea Actions')).toBeVisible();
  await page.getByRole('tab', { name: /工作流与模板/ }).click();
  await expect(page.getByRole('button', { name: /基础验证工作流/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Node\.js 构建与测试/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Python Pytest 检查/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('CI dashboard renders runs, jobs, logs, AI diagnosis handoff, and workflow creation', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  let dispatches = 0;
  let reruns = 0;
  let createdWorkflows = 0;
  const commitSha = 'a'.repeat(40);

  await page.route('**/api/portal/v1/ai/status', route =>
    route.fulfill({ json: { configured: true, providerOrigin: 'https://mock.invalid', model: 'mock-only' } }),
  );
  await page.route('**/api/portal/v1/repos/*/ai/build-log?*', route =>
    route.fulfill({
      json: {
        source: 'gitea',
        text: 'Step 1: npm test\nERROR expected 200 got 500\nPASSWORD=[REDACTED]',
        totalLines: 3,
        redactions: 1,
        hash: 'b'.repeat(64),
        run: 101,
        job: 202,
        name: 'ci/test',
        commitSha,
        status: 'failure',
      },
    }),
  );
  await page.route('**/api/portal/v1/repos/*/ci/overview*', route =>
    route.fulfill({
      json: {
        available: true,
        mode: 'gitea',
        workflows: [
          { id: 'ci-basic.yml', name: '基础验证工作流', path: '.gitea/workflows/ci-basic.yml', state: 'active' },
        ],
        runs: [
          {
            id: 101,
            runNumber: 5,
            title: 'fix: verify test suite',
            workflowId: 'ci-basic.yml',
            workflowName: '基础验证工作流',
            event: 'push',
            branch: 'main',
            commitSha,
            status: 'completed',
            conclusion: 'failure',
            actor: 'lin',
            createdAt: '2026-12-07T08:00:00Z',
            updatedAt: '2026-12-07T08:01:30Z',
          },
        ],
        totalRuns: 1,
        page: 1,
        hasMore: false,
        giteaActionsUrl: 'https://git.example.invalid/lin/repo/actions',
      },
    }),
  );
  await page.route('**/api/portal/v1/repos/*/ci/runs/101/jobs', route =>
    route.fulfill({
      json: {
        run: {
          id: 101,
          runNumber: 5,
          title: 'fix: verify test suite',
          workflowName: '基础验证工作流',
          event: 'push',
          branch: 'main',
          commitSha,
          status: 'completed',
          conclusion: 'failure',
          createdAt: '2026-12-07T08:00:00Z',
          updatedAt: '2026-12-07T08:01:30Z',
        },
        jobs: [
          {
            id: 202,
            runId: 101,
            name: 'ci/test',
            status: 'completed',
            conclusion: 'failure',
            runnerName: 'whu-gz-runner-01',
            steps: [
              { number: 1, name: '检出仓库代码', status: 'completed', conclusion: 'success' },
              { number: 2, name: '运行测试', status: 'completed', conclusion: 'failure' },
            ],
          },
        ],
      },
    }),
  );
  await page.route('**/api/portal/v1/repos/*/ci/runs/101/jobs/202/log', route =>
    route.fulfill({
      json: {
        source: 'gitea',
        text: 'Step 1: npm test\nERROR expected 200 got 500\nPASSWORD=[REDACTED]',
        totalLines: 3,
        redactions: 1,
        hash: 'b'.repeat(64),
        run: 101,
        job: 202,
        name: 'ci/test',
        commitSha,
        status: 'failure',
      },
    }),
  );
  await page.route('**/api/portal/v1/repos/*/ci/runs/101/rerun', route => {
    reruns++;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/portal/v1/repos/*/ci/workflows/*/dispatch', route => {
    dispatches++;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/portal/v1/repos/*/ci/workflows', route => {
    createdWorkflows++;
    const body = route.request().postDataJSON();
    return route.fulfill({
      status: 201,
      json: { path: `.gitea/workflows/${body.filename}`, branch: body.branch, commitSha: 'c'.repeat(40) },
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await loginDemo(page);
  await page.goto('/repo/7/builds');

  await expect(page.getByText('#5 · fix: verify test suite')).toBeVisible();
  await page.getByRole('button', { name: '查看任务与日志' }).click();
  await expect(page.getByText('whu-gz-runner-01')).toBeVisible();
  await expect(page.getByText('运行测试')).toBeVisible();

  await page.getByRole('button', { name: '查看脱敏日志' }).click();
  await expect(page.locator('.ci-log-pre')).toContainText('ERROR expected 200 got 500');
  await expect(page.locator('.ci-log-pre')).toContainText('[REDACTED]');

  await page.getByRole('button', { name: '重新运行' }).click();
  await expect(page.getByText('已请求重新运行 #101')).toBeVisible();
  expect(reruns).toBe(1);

  await page.getByRole('button', { name: 'AI 诊断此任务' }).click();
  await expect(page.getByRole('complementary', { name: 'AI 协作助手' })).toBeVisible();
  await expect(page.locator('#build-log-preview pre')).toContainText('ERROR expected 200 got 500');
  await page.getByRole('button', { name: '关闭 AI 协作助手', exact: true }).click();

  await page.getByRole('tab', { name: /工作流与模板/ }).click();
  await page.getByRole('button', { name: '手动触发' }).click();
  expect(dispatches).toBe(1);

  await page.getByRole('tab', { name: /工作流与模板/ }).click();
  await page.getByRole('button', { name: /Node\.js 构建与测试/ }).click();
  await page.getByRole('button', { name: '创建工作流' }).click();
  await expect(page.getByText('已创建工作流')).toBeVisible();
  expect(createdWorkflows).toBe(1);

  // Mobile layout sanity check
  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
});
