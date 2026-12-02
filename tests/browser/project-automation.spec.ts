import { expect, test } from '@playwright/test';
import type { ProjectAutomationConfiguration, ProjectAutomationPolicy } from '../../shared/project-automation';
import { projectWorkspaceFixture, uid } from './project-workspace.fixture';
import { chooseOption } from './ui-helpers';

const workspace = '/repo/1/projects/5/workspace';
const api = '**/api/portal/v1/repos/1/projects/5/automation';

test('automation binds rules to the actor and reconciles an uncertain response without replay', async ({ page }) => {
  const { state, me } = await projectWorkspaceFixture(page);
  const actor = me.user, field = { id: uid(90), name: '课程迭代', type: 'iteration' as const, archived: false,
    iterations: [{ id: uid(91), name: '第一周', startDate: '2026-12-01', endDate: '2026-12-08', archived: false }] };
  const assignee = { id: 10, login: 'student', name: '同学' };
  state.fields.push(field);
  await page.route('**/api/portal/v1/me', route => route.fulfill({ json: { ...me, mode: 'gitea',
    collaborationFeatures: { ...me.collaborationFeatures, webWrite: true, projectAutomation: { defaults: true, iterations: true, recurring: false } },
  } }));
  await page.route('**/api/portal/v1/repos/1/assignees', route => route.fulfill({ json: { complete: true, items: [assignee] } }));
  const calls: ProjectAutomationConfiguration[] = [];
  let policy: ProjectAutomationPolicy | undefined;
  const summary = () => ({ actorId: actor.id, currentFieldRevision: state.revision, workerManagedExternally: true, policy });
  await page.route(api, route => route.fulfill({ json: summary() }));
  await page.route(api + '/configure', route => {
    expect(route.request().headers()['x-csrf-token']).toBeTruthy();
    const input: ProjectAutomationConfiguration = route.request().postDataJSON();
    expect(input).toEqual({
      revision: 0, fieldRevision: state.revision, actorId: actor.id, confirm: true, enabled: true,
      defaults: true, iterations: [field.id], assignee: { id: assignee.id, login: assignee.login },
    });
    calls.push(input);
    policy = { revision: 1, actor: actor.id, stream: 'test', epoch: 'test', after: 0, enabled: true,
      defaults: true, iterations: [field.id], assignee: input.assignee };
    return route.fulfill({ status: 409, json: { error: { code: 'PROJECT_AUTOMATION_CONFIG_UNCERTAIN', message: '规则可能已保存。' } } });
  });
  await page.goto(workspace);
  await page.getByRole('button', { name: '自动规则', exact: true }).click();
  const pane = page.getByRole('region', { name: '看板自动规则' });
  await pane.getByRole('checkbox', { name: '启用自动规则' }).check();
  await pane.getByRole('checkbox', { name: '为未填写的字段补上默认值' }).check();
  await pane.getByRole('checkbox', { name: '课程迭代' }).check();
  await chooseOption(page, '自动分配负责人', String(assignee.id));
  const confirmation = pane.getByRole('checkbox', { name: /确认由 .* 执行上述规则/ });
  const save = pane.getByRole('button', { name: '保存规则' });
  await expect(save).toBeDisabled();
  await confirmation.check();
  await pane.getByRole('checkbox', { name: '课程迭代' }).uncheck();
  await expect(save).toBeDisabled();
  await pane.getByRole('checkbox', { name: '课程迭代' }).check();
  if (!(await confirmation.isChecked())) await confirmation.check();
  await save.click();
  await expect(pane.getByRole('heading', { name: '上次自动规则结果待核对' })).toBeVisible();
  await expect(save).toBeDisabled();
  await page.reload();
  await page.getByRole('button', { name: '自动规则', exact: true }).click();
  await pane.getByRole('button', { name: '核对原目标' }).click();
  await expect(pane.getByText(/当前版本 1（原版本 0）/)).toContainText('@student');
  await pane.getByRole('checkbox', { name: /我已核对原目标/ }).check();
  await pane.getByRole('button', { name: '结束自动规则核对' }).click();
  await expect(pane.getByText(/规则已启用 · 版本 1/)).toBeVisible();
  await expect(save).toBeDisabled();
  expect(calls).toHaveLength(1);
});

test('a repository reader does not see the automation tab or request rule data', async ({ page }) => {
  const { me } = await projectWorkspaceFixture(page, { writer: false });
  await page.route('**/api/portal/v1/me', route => route.fulfill({ json: { ...me, mode: 'gitea',
    collaborationFeatures: { ...me.collaborationFeatures, webWrite: true, projectAutomation: { defaults: true, iterations: true, recurring: true } },
  } }));
  let calls = 0;
  await page.route(api + '**', route => { calls++; return route.abort(); });
  await page.goto(workspace);
  await expect(page.getByRole('button', { name: '字段管理', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '自动规则', exact: true })).toHaveCount(0);
  expect(calls).toBe(0);
});
