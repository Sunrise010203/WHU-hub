import type { ProjectBoard, ProjectCard, ProjectColumnMetadata, RepositoryProject } from '../../shared/projects';
import type { MembershipEdit, MembershipOperation, NativeMembershipContext } from '../../shared/project-membership';
import { expect, test, type Page } from '@playwright/test';
import { appearance, chooseOption } from './ui-helpers';

const root = '**/api/portal/v1/repos/1/projects', base = root + '/5';
const v1 = 'a'.repeat(64), v2 = 'b'.repeat(64);
const first: RepositoryProject = { id: 5, title: '学期项目', description: '地图和调研任务', state: 'open' };
const issue: ProjectCard = { id: 41, number: 3, kind: 'issue', title: '验收说明', state: 'open', updatedAt: '2026-12-01T00:00:00Z' };
const pull: ProjectCard = { ...issue, id: 51, kind: 'pull', number: 9, title: '合并课程地图' };
const colOne = { id: 2, title: '待办', color: '', default: true, sorting: 0 };
const colTwo = { id: 6, title: '处理中', color: '#115e40', default: false, sorting: 1 };
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const confirm = (page: Page) => page.getByRole('checkbox', { name: '我已核对并确认此次操作', exact: true });

async function setup(page: Page, writable = true) {
  await page.goto('/');
  await btn(page, '进入示例工作台').click();
  await expect(btn(page, '退出登录')).toBeVisible();
  const repo = await (await page.request.get('/api/portal/v1/repos/1')).json();
  await page.route('**/api/portal/v1/me', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), mode: 'gitea' } }));
  await page.route('**/api/portal/v1/repos/1', route => route.fulfill({ json: { ...repo, projectsEnabled: true, issuesEnabled: true, pullsEnabled: true, permissions: { read: true, write: writable, admin: false } } }));
}
function snapshot(project: RepositoryProject, columns: ProjectColumnMetadata[], card?: ProjectCard, columnId?: number | null): ProjectBoard {
  return { project, columns: columns.map(col => ({ ...col, cards: card && col.id === columnId ? [card] : [] })), complete: true, nonAtomic: true };
}

test('create, close and reopen project with scoped versions and explicit write confirmation', async ({ page }) => {
  await setup(page);
  let current = { ...first }, rev = v1;
  const catalog: RepositoryProject[] = [current];
  await page.route(root + '/manage', route => route.fulfill({ json: { projects: catalog, revision: v1, nonAtomic: true } }));
  await page.route(root, route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { projects: catalog, complete: true, nonAtomic: true } });
    expect(route.request().headers()['x-csrf-token']).toBeTruthy();
    const body = route.request().postDataJSON();
    expect(body).toEqual({ title: '新教学看板', description: '', template: 'basic_kanban', expectedRevision: v1, confirm: true, nonAtomic: true });
    const created: RepositoryProject = { id: 7, title: body.title, description: '', state: 'open' };
    catalog.push(created);
    return route.fulfill({ json: { project: created, revision: v2, nonAtomic: true } });
  });
  await page.route(base + '/manage', route => route.fulfill({ json: { project: current, revision: rev, nonAtomic: true } }));
  await page.route(base, route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: snapshot(current, []) });
    const params = route.request().postDataJSON();
    expect(params).toEqual({ title: current.title, description: current.description, state: current.state === 'open' ? 'closed' : 'open', expectedRevision: rev, confirm: true, nonAtomic: true });
    current = { ...current, state: params.state }; rev = v2;
    return route.fulfill({ json: { project: current, revision: rev, nonAtomic: true } });
  });
  await page.goto('/repo/1/projects');
  await btn(page, '创建任务看板').click();
  await page.getByLabel('看板名称').fill('新教学看板');
  await chooseOption(page, '看板模板', 'basic_kanban');
  await expect(btn(page, '确认创建看板')).toBeDisabled();
  await confirm(page).check(); await btn(page, '确认创建看板').click();
  await expect(page.getByRole('link', { name: /新教学看板/ })).toBeVisible();
  await page.getByRole('link', { name: /学期项目/ }).click();
  await btn(page, '编辑看板').click();
  await chooseOption(page, '设置看板状态', 'closed');
  await confirm(page).check(); await btn(page, '保存看板修改').click();
  await expect(page.locator('.board-title')).toContainText('已关闭');
  await expect(btn(page, '添加现有任务')).toHaveCount(0);
  await btn(page, '编辑看板').click();
  await chooseOption(page, '设置看板状态', 'open');
  await confirm(page).check(); await btn(page, '保存看板修改').click();
  await expect(btn(page, '添加现有任务')).toBeVisible();
});

test('column creation, edit, permutation and default remain explicit and use separate revisions', async ({ page }, info) => {
  await setup(page);
  let columns = [colOne, colTwo], rev = v1;
  const context = () => ({ project: first, columns, revision: rev, nonAtomic: true });
  const writes: string[] = [];
  await page.route(base, route => route.fulfill({ json: snapshot(first, columns) }));
  for (const suffix of ['/columns/manage', '/columns/permutation/manage', '/columns/default/manage']) {
    await page.route(base + suffix, route => route.fulfill({ json: context() }));
  }
  await page.route(base + '/columns', route => {
    const body = route.request().postDataJSON();
    expect(body).toEqual({ title: '验收', color: '#117722', expectedRevision: v1, confirm: true, nonAtomic: true });
    const column = { id: 7, title: body.title, color: body.color, default: false, sorting: 2 };
    columns = [...columns, column]; rev = v2; writes.push('add');
    return route.fulfill({ json: { column, revision: rev, nonAtomic: true } });
  });
  await page.route(base + '/columns/7', route => {
    const body = route.request().postDataJSON();
    expect(body.title).toBe('完成验收'); expect(body.expectedRevision).toBe(v2);
    columns = columns.map(col => col.id === 7 ? { ...col, title: body.title } : col);
    writes.push('edit');
    return route.fulfill({ json: { column: columns[2], revision: rev, nonAtomic: true } });
  });
  await page.route(base + '/columns/permutation', route => {
    const body = route.request().postDataJSON();
    expect(body.columnIds).toEqual([6, 2, 7]); expect(body.expectedRevision).toBe(v2);
    columns = body.columnIds.map((id: number, sorting: number) => ({ ...columns.find(col => col.id === id)!, sorting }));
    writes.push('order');
    return route.fulfill({ json: context() });
  });
  await page.route(base + '/columns/default/6', route => {
    expect(route.request().postDataJSON()).toEqual({ expectedRevision: v2, confirm: true, nonAtomic: true });
    columns = columns.map(col => ({ ...col, default: col.id === 6 }));
    writes.push('default');
    return route.fulfill({ json: { ...context(), column: columns[0] } });
  });
  await page.goto('/repo/1/projects/5');
  await btn(page, '新增看板列').click();
  await page.getByLabel('列名称').fill('验收'); await page.getByLabel(/列颜色/).fill('#117722');
  await confirm(page).check(); await btn(page, '确认新增列').click();
  await btn(page, '编辑「验收」列').click();
  await page.getByLabel('列名称').fill('完成验收');
  await confirm(page).check(); await btn(page, '保存列修改').click();
  await btn(page, '调整列顺序').click();
  await btn(page, '上移 处理中').click();
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  const order = page.getByRole('region', { name: '调整列顺序' });
  await order.screenshot({ path: info.outputPath('column-order-dark.png'), animations: 'disabled' });
  await confirm(page).check(); await btn(page, '确认列顺序').click();
  await expect(page.locator('.board-column h4')).toHaveText(['处理中', '待办', '完成验收']);
  await btn(page, '设置默认列').click();
  await chooseOption(page, '新默认列', '6');
  await confirm(page).check(); await btn(page, '确认设置默认列').click();
  await expect(page.getByRole('region', { name: '处理中', exact: true })).toContainText('默认');
  expect(writes).toEqual(['add', 'edit', 'order', 'default']);
});

test('attach, move and detach an existing PR, reconcile uncertain detach by reading the original card', async ({ page }) => {
  await setup(page);
  let columnId: number | null = null, reads = 0;
  const actions: string[] = [];
  const columns = [colOne, colTwo];
  const context = () => ({ project: first, card: pull, columnId, columns: columns.map(({ id, title }) => ({ id, title })), revision: v1, nonAtomic: true });
  await page.route(base, route => route.fulfill({ json: snapshot(first, columns, pull, columnId) }));
  for (const suffix of ['/cards/9/manage', '/cards/9/detach/manage']) {
    await page.route(base + suffix, route => { reads++; return route.fulfill({ json: context() }); });
  }
  await page.route(base + '/cards/9/placement', route => {
    const body = route.request().postDataJSON(); actions.push(body.action);
    expect(body).toEqual({ action: columnId === null ? 'attach' : 'move', columnId: columnId === null ? 2 : 6, expectedRevision: v1, confirm: true, nonAtomic: true });
    columnId = body.columnId;
    return route.fulfill({ json: { card: pull, columnId, revision: v2, nonAtomic: true } });
  });
  await page.route(base + '/cards/9/detach', route => {
    expect(route.request().postDataJSON()).toEqual({ action: 'detach', expectedRevision: v1, confirm: true, nonAtomic: true });
    actions.push('detach'); columnId = null;
    return route.fulfill({ status: 503, json: { error: { code: 'PROJECT_CARD_WRITE_UNCERTAIN', message: '卡片操作待核对。' } } });
  });
  await page.goto('/repo/1/projects/5');
  await btn(page, '添加现有任务').click();
  await page.getByLabel('任务编号').fill('9'); await btn(page, '核对任务').click();
  await expect(page.getByRole('region', { name: '添加现有任务' })).toContainText('修改审核 #9');
  await chooseOption(page, '目标任务列', '2'); await confirm(page).check(); await btn(page, '确认放入目标列').click();
  await expect(page.getByRole('region', { name: '待办', exact: true })).toContainText(pull.title);
  await btn(page, '移动任务 #9').click();
  await chooseOption(page, '目标任务列', '6'); await confirm(page).check(); await btn(page, '确认放入目标列').click();
  await expect(page.getByRole('region', { name: '处理中', exact: true })).toContainText(pull.title);
  await btn(page, '移出任务 #9').click();
  await confirm(page).check(); await btn(page, '确认移出任务').click();
  await expect(page.getByRole('heading', { name: '上次看板操作结果待核对' })).toBeVisible();
  const before = reads;
  await page.reload(); await expect(btn(page, '添加现有任务')).toBeDisabled();
  await btn(page, '核对原目标').click();
  await expect(page.getByText(/原任务 #9.*当前未绑定此看板/)).toBeVisible();
  await page.getByRole('checkbox', { name: /我已核对原目标/ }).check();
  await btn(page, '结束看板操作核对').click();
  expect(reads).toBe(before + 1); expect(actions).toEqual(['attach', 'move', 'detach']);
});

test('read-only boards preserve task navigation and do not load action contexts', async ({ page }) => {
  await setup(page, false);
  await page.route(base, route => route.fulfill({ json: snapshot(first, [colOne, colTwo], issue, colOne.id) }));
  let contextReads = 0;
  await page.route(/\/projects\/5\/(?:.*\/)?(?:manage|reliable)(?:\?.*)?$/, route => { contextReads++; return route.abort(); });
  await page.goto('/repo/1/projects/5');
  await expect(page.getByRole('link', { name: /验收说明/ })).toBeVisible();
  await expect(btn(page, '编辑看板')).toHaveCount(0);
  await expect(btn(page, '移动任务 #3')).toHaveCount(0);
  await expect(btn(page, '完整成员与排序')).toHaveCount(0);
  expect(contextReads).toBe(0);
});

const memberRoot = base + '/membership';
const unbound: ProjectCard = { ...issue, id: 59, number: 17, title: '课程材料整理' };
const checkMembership = (page: Page) => page.getByRole('checkbox', { name: '我已核对并确认成员变更', exact: true });

async function membershipFixture(page: Page, options: { failApply?: 'unknown' | 'stale'; closed?: boolean; disabled?: boolean } = {}) {
  await setup(page);
  const repo = await (await page.request.get('/api/portal/v1/repos/1')).json();
  const project = { ...first, state: options.closed ? 'closed' as const : 'open' as const };
  let alive = true;
  let columns = [colOne, colTwo];
  let rows: NativeMembershipContext['members'] = [
    { id: 101, issue_id: 41, project_id: 5, stored_column_id: 2, column_id: 2, unassigned: false, sorting: '2' },
    { id: 102, issue_id: 51, project_id: 5, stored_column_id: 2, column_id: 2, unassigned: false, sorting: '9' },
  ];
  const observed = [issue, pull, unbound];
  const writes: MembershipEdit[] = [], previews: MembershipEdit[] = [], recoveryIds: string[] = [];
  let receipt: MembershipOperation | undefined, stale = options.failApply === 'stale';
  function context(targetId: number): NativeMembershipContext {
    const ids = new Set([...rows.map(row => row.issue_id), targetId]);
    return {
      capability: 'project-membership-guarded-v1', projects_write: true, repository_id: 1, owner: repo.owner, repository: repo.name,
      repository_archived: false, project_id: 5, target_id: targetId, revision: v1, complete: true, exists: alive,
      project: alive ? { id: 5, repository_id: 1, title: project.title, description: project.description, creator_id: 1, is_closed: project.state === 'closed', template_type: 0, card_type: 0, created_unix: 0, updated_unix: 0, closed_date_unix: 0 } : null,
      columns: columns.map(col => ({ ...col, project_id: 5, creator_id: 1, created_unix: 0, updated_unix: 0 })),
      members: rows, other_memberships: [],
      issues: observed.filter(card => ids.has(card.id)).map(card => ({
        issue: { id: card.id, number: card.number, kind: card.kind, title: card.title, state: card.state, repository_id: 1, owner: repo.owner, repository: repo.name },
        content_sha256: v1, updated_unix: 0,
      })),
    };
  }
  await page.route(base, route => alive ? route.fulfill({ json: {
    ...snapshot(project, columns), columns: columns.map(col => ({ ...col, cards: rows.filter(row => row.column_id === col.id)
      .map(row => observed.find(card => card.id === row.issue_id)!) })),
  } }) : route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '不可访问。' } } }));
  await page.route(memberRoot + '/reliable?targetId=0', route => options.disabled
    ? route.fulfill({ status: 503, json: { error: { code: 'PROJECT_MEMBERSHIP_DISABLED', message: '未启用。' } } })
    : route.fulfill({ json: { context: context(0), revision: v1, complete: true, nonAtomic: true } }));
  await page.route(base + '/cards/17/manage', route => route.fulfill({ json: {
    project, card: unbound, columnId: null, columns: columns.map(({ id, title }) => ({ id, title })), revision: v1, nonAtomic: true,
  } }));
  await page.route(memberRoot + '/preview', route => {
    const body = route.request().postDataJSON(), edit: MembershipEdit = body.edits[0];
    expect(body.edits.length).toBe(1);
    expect(route.request().headers()['x-csrf-token']).toBeTruthy();
    previews.push(edit);
    return route.fulfill({ json: { ...body, contexts: [context('targetId' in edit ? edit.targetId : 0)], willChange: [true], revision: v2, complete: true, nonAtomic: true } });
  });
  await page.route(memberRoot + '/apply', route => {
    const body = route.request().postDataJSON(), edit: MembershipEdit = body.edits[0];
    expect(body).toMatchObject({ expectedRevision: v2, confirm: true, nonAtomic: true });
    expect(body.edits).toEqual([previews.at(-1)]);
    if (stale) {
      stale = false;
      return route.fulfill({ status: 409, json: { error: { code: 'PROJECT_MEMBERSHIP_CHANGED', message: '看板已更新。' } } });
    }
    writes.push(edit);
    if (edit.operation === 'reorder') rows = rows.map(row => edit.issueIds.includes(row.issue_id)
      ? { ...row, sorting: String(edit.issueIds.indexOf(row.issue_id)) } : row);
    if (edit.operation === 'detach') rows = rows.filter(row => row.issue_id !== edit.targetId);
    if (edit.operation === 'place' || edit.operation === 'attach' || edit.operation === 'delete-column') {
      if (edit.operation === 'attach') rows = [...rows, { id: 103, issue_id: edit.targetId, project_id: 5, column_id: null, stored_column_id: 0, unassigned: true, sorting: '0' }];
      rows = rows.map(row => (edit.operation === 'delete-column' ? row.column_id === edit.columnId : row.issue_id === edit.targetId) ? {
        ...row, column_id: edit.position.unassigned ? null : edit.position.columnId, stored_column_id: edit.position.columnId, unassigned: edit.position.unassigned,
      } : row);
      if (edit.operation === 'delete-column') columns = columns.filter(col => col.id !== edit.columnId);
    }
    if (edit.operation === 'delete-project') { alive = false; rows = []; columns = []; }
    receipt = { operationId: body.operationId, projectId: 5, state: 'completed', steps: [{ edit, status: 'verified' }], createdAt: '2026-12-01T04:00:00Z' };
    return options.failApply === 'unknown'
      ? route.fulfill({ status: 503, json: { error: { code: 'PROJECT_MEMBERSHIP_OUTCOME_UNKNOWN', message: '请核对。' } } })
      : route.fulfill({ json: receipt });
  });
  await page.route(memberRoot + '/operations/*', route => {
    recoveryIds.push(route.request().url().split('/').at(-1)!);
    const edit = receipt!.steps[0].edit;
    return route.fulfill({ json: { operation: receipt, current: [context('targetId' in edit ? edit.targetId : 0)], nonAtomic: true } });
  });
  await page.goto('/repo/1/projects/5');
  return { writes, previews, recoveryIds, receipt: () => receipt };
}

async function membershipAction(page: Page, operation: MembershipEdit['operation']) {
  await btn(page, '完整成员与排序').click();
  await chooseOption(page, '成员管理操作', operation);
}
async function confirmMembership(page: Page) {
  await btn(page, '核对成员变更').click();
  await expect(btn(page, '应用成员变更')).toBeDisabled();
  await checkMembership(page).check();
  await btn(page, '应用成员变更').click();
}

test('a complete board reorders exact cards, attaches by discussion number and shows unassigned tasks', async ({ page }, info) => {
  const f = await membershipFixture(page);
  await membershipAction(page, 'reorder');
  await chooseOption(page, '选择任务列', '2');
  await btn(page, '上移 #9 合并课程地图').click();
  await confirmMembership(page);
  await expect(page.getByText('已完成调整列内任务顺序。')).toBeVisible();
  await membershipAction(page, 'attach');
  await page.getByRole('textbox', { name: '问题或修改审核编号' }).fill('17');
  await btn(page, '查找任务').click();
  await btn(page, '选用 问题 #17 课程材料整理').click();
  await chooseOption(page, '任务目的地', '0');
  await confirmMembership(page);
  await expect(page.getByText('已完成添加任务到任意位置。')).toBeVisible();
  await membershipAction(page, 'place');
  await expect(page.getByRole('list', { name: '未分配任务' })).toContainText('课程材料整理');
  await chooseOption(page, '选择任务', '59');
  await chooseOption(page, '任务目的地', '6');
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  await page.getByRole('region', { name: '完整成员与排序' }).screenshot({ path: info.outputPath('membership-dark.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await confirmMembership(page);
  await expect(page.getByRole('region', { name: '处理中', exact: true })).toContainText('课程材料整理');
  expect(f.writes).toEqual([
    { operation: 'reorder', columnId: 2, issueIds: [51, 41] },
    { operation: 'attach', targetId: 59, position: { unassigned: true, columnId: 0 } },
    { operation: 'place', targetId: 59, position: { unassigned: false, columnId: 6 } },
  ]);
});

test('deleting a column requires a transfer destination and an unknown result is read back after reload', async ({ page }) => {
  const f = await membershipFixture(page, { failApply: 'unknown' });
  await membershipAction(page, 'delete-column');
  await chooseOption(page, '选择任务列', '2');
  await expect(btn(page, '核对成员变更')).toHaveCount(0);
  await chooseOption(page, '任务目的地', '6');
  await btn(page, '核对成员变更').click();
  await expect(page.getByRole('region', { name: '成员变更预览' })).toContainText('2 项任务将移到「处理中」');
  await checkMembership(page).check(); await btn(page, '应用成员变更').click();
  await expect(page.getByRole('heading', { name: '上次看板操作结果待核对' })).toBeVisible();
  await page.reload();
  await expect(btn(page, '完整成员与排序')).toBeDisabled();
  await btn(page, '核对原目标').click();
  await expect(page.getByText(/当前已无列 #2/)).toBeVisible();
  await page.getByRole('checkbox', { name: /我已核对原目标/ }).check();
  await btn(page, '结束看板操作核对').click();
  await expect(page.getByRole('region', { name: '处理中', exact: true })).toContainText('验收说明');
  expect(f.writes).toHaveLength(1);
  expect(f.recoveryIds).toEqual([f.receipt()!.operationId]);
});

test('closed board deletion shows its consequences and requires the exact board name', async ({ page }) => {
  const f = await membershipFixture(page, { closed: true });
  await membershipAction(page, 'delete-project');
  await btn(page, '核对成员变更').click();
  await expect(page.getByRole('region', { name: '成员变更预览' })).toContainText('原问题和修改审核将保留');
  await checkMembership(page).check();
  await expect(btn(page, '确认删除看板')).toBeDisabled();
  await page.getByRole('textbox', { name: /输入「学期项目」/ }).fill('学期项目');
  await checkMembership(page).check();
  await btn(page, '确认删除看板').click();
  await expect(page.getByText('已删除看板，原问题与修改审核仍保留。')).toBeVisible();
  await expect(page.getByRole('link', { name: '所有任务看板' })).toBeVisible();
  expect(f.writes).toEqual([{ operation: 'delete-project' }]);
});

test('stale member changes require a fresh snapshot and explicit preview before retrying', async ({ page }) => {
  const f = await membershipFixture(page, { failApply: 'stale' });
  await membershipAction(page, 'detach');
  await chooseOption(page, '选择任务', '41');
  await confirmMembership(page);
  await expect(page.getByText(/看板成员或权限已经变化/)).toBeVisible();
  await expect(btn(page, '核对成员变更')).toBeDisabled();
  await btn(page, '重新读取完整成员').click();
  await expect(btn(page, '应用成员变更')).toHaveCount(0);
  await confirmMembership(page);
  await expect(page.getByText('已完成移出任务。')).toBeVisible();
  expect(f.previews).toHaveLength(2);
  expect(f.writes).toEqual([{ operation: 'detach', targetId: 41 }]);
});

test('native feature disabled leaves the basic controls usable after closing the panel', async ({ page }) => {
  const f = await membershipFixture(page, { disabled: true });
  await btn(page, '完整成员与排序').click();
  await expect(page.getByText(/当前环境未开放完整成员管理/)).toBeVisible();
  await expect(page.getByRole('combobox', { name: '成员管理操作' })).toHaveCount(0);
  await btn(page, '关闭成员管理').click();
  await expect(btn(page, '添加现有任务')).toBeEnabled();
  expect(f.writes).toHaveLength(0);
});
