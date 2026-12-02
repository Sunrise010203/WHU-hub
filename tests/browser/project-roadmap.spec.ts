import { expect, test, type Page } from '@playwright/test';
import { projectWorkspaceFixture, uid } from './project-workspace.fixture';
import { appearance, chooseOption } from './ui-helpers';
import type { ProjectPlanningNode } from '../../shared/project-planning';
import type { ProjectSchedulingDefinition } from '../../shared/project-scheduling-config';
import { projectResourceScheduling } from '../../server/project-resource-scheduling';

const route = '/repo/1/projects/5/workspace';
const fn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('route shows clipped intervals, unassigned task coverage and explicit denied re-read', async ({ page }, info) => {
  const { state, view } = await projectWorkspaceFixture(page);
  const period = { id: uid(63), name: '一阶段', startDate: '2026-11-30', endDate: '2026-12-10', archived: true };
  const later = { id: uid(64), name: '二阶段', startDate: '2026-12-15', endDate: '2026-12-26', archived: false };
  const field = { id: uid(62), name: '课程迭代', type: 'iteration' as const, iterations: [period, later], archived: false };
  state.fields.push(field);
  state.values[17][field.id] = period.id;
  state.values[31][field.id] = later.id;
  let reads = 0, failure = false;
  await page.route('**/api/portal/v1/repos/1/projects/5/roadmap?*', route => {
    reads++;
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('includeUnassigned')).toBe('true');
    expect(params.get('iterationFieldId')).toBe(field.id);
    expect(params.get('windowStart')).toBe('2026-12-01');
    expect(params.get('windowEnd')).toBe('2026-12-12');
    if (failure) return route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN', message: '已失去路线图访问权限。' } } });
    return route.fulfill({ json: { view: view({ includeUnassigned: 'true' }), timeline: {
      source: { iterationFieldId: field.id }, scale: 'week', windowStart: '2026-12-01', windowEnd: '2026-12-12',
      buckets: [{ startDate: '2026-12-01', endDate: '2026-12-07', offsetDays: 0, durationDays: 6 },
        { startDate: '2026-12-07', endDate: '2026-12-12', offsetDays: 6, durationDays: 5 }],
      bars: [{ cardId: 501, startDate: period.startDate, endDate: period.endDate, visibleStart: '2026-12-01', visibleEnd: period.endDate,
        offsetDays: 0, durationDays: 9, clippedStart: true, clippedEnd: false, iteration: period }],
      unscheduled: [{ cardId: 502, reason: 'missing_iteration' }], outsideWindow: [503],
    } } });
  });
  await page.goto(route);
  await fn(page, '路线图').click();
  await chooseOption(page, '路线图迭代字段', field.id);
  await page.getByLabel('窗口起始日', { exact: true }).fill('2026-12-01');
  await page.getByLabel('窗口截止日', { exact: true }).fill('2026-12-12');
  expect(reads).toBe(0);
  await fn(page, '读取路线图').click();
  await expect(page.getByText('1 项在窗口内 · 1 项待安排 · 1 项在窗口外', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /#17/ })).toHaveAttribute('href', '/repo/1/issues/17');
  await expect(page.locator('.project-roadmap-bar')).toHaveAttribute('data-clipped-start', 'true');
  await expect(page.getByText('未安排迭代', { exact: true })).toBeVisible();
  await page.getByText('在窗口外的任务', { exact: true }).click();
  await expect(page.getByRole('link', { name: /#31/ })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  await page.locator('.project-roadmap-result').screenshot({ path: info.outputPath('roadmap-375-dark.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  failure = true;
  await fn(page, '读取路线图').click();
  await expect(page.getByRole('alert')).toContainText('已失去路线图访问权限');
  await expect(page.locator('.project-roadmap-result')).toHaveCount(0);
  expect(reads).toBe(2);
});

test('personal roadmap settings can be saved and opened after reload', async ({ page }, info) => {
  const { state, view, me } = await projectWorkspaceFixture(page);
  const field = { id: uid(82), name: '课程迭代', type: 'iteration' as const, iterations: [{ id: uid(84), name: '一阶段', startDate: '2026-12-01', endDate: '2026-12-02', archived: false }], archived: false };
  state.fields.push(field);
  await page.route('**/api/portal/v1/me', async request => request.fulfill({
    json: { ...me, mode: 'gitea', collaborationFeatures: { ...me.collaborationFeatures, projectSavedRoadmaps: true } },
  }));
  const definition = { windowStart: '2026-12-01', windowEnd: '2026-12-02', scale: 'week', targets: [
    { repositoryId: 1, projectId: 5, source: { iterationFieldId: field.id }, query: { includeUnassigned: 'true', kind: 'all', state: 'all', sort: 'native' } },
  ] };
  const item = { schemaVersion: 1, id: uid(83), repoId: 1, projectId: 5, creator: me.user, visibility: 'personal',
    name: '课程交付', revision: 1, archived: false, definition };
  let saves = 0, opens = 0;
  await page.route('**/api/portal/v1/repos/1/projects/5/saved-roadmaps**', request => {
    if (request.request().method() === 'POST') {
      saves++;
      expect(request.request().postDataJSON()).toMatchObject({ name: item.name, visibility: 'personal', definition });
      return request.fulfill({ json: item });
    }
    if (new URL(request.request().url()).pathname.endsWith(item.id)) {
      opens++;
      return request.fulfill({ json: item });
    }
    return request.fulfill({ json: { items: saves ? [item] : [], page: 1, hasMore: false } });
  });
  await page.route('**/api/portal/v1/repos/1/projects/5/roadmap?*', request => {
    const { windowStart, windowEnd, scale, targets } = definition;
    expect(new URL(request.request().url()).searchParams.get('iterationFieldId')).toBe(field.id);
    return request.fulfill({ json: { view: view(targets[0].query), timeline: {
      windowStart, windowEnd, scale, source: targets[0].source,
      buckets: [{ startDate: windowStart, endDate: windowEnd, offsetDays: 0, durationDays: 1 }], bars: [],
      unscheduled: state.cards.map(card => ({ cardId: card.id, reason: 'missing_iteration' })), outsideWindow: [],
    } } });
  });
  await page.goto(route);
  await fn(page, '路线图').click();
  await chooseOption(page, '路线图迭代字段', field.id);
  await page.getByLabel('窗口起始日', { exact: true }).fill(definition.windowStart);
  await page.getByLabel('窗口截止日', { exact: true }).fill(definition.windowEnd);
  await fn(page, '读取路线图').click();
  await page.getByLabel('个人路线图名称', { exact: true }).fill(item.name);
  await fn(page, '保存当前路线图').click();
  await expect(page.getByText('路线图已保存。', { exact: true })).toBeVisible();
  await page.reload();
  await fn(page, '路线图').click();
  await fn(page, '打开 课程交付').click();
  await expect(page.getByLabel('窗口起始日', { exact: true })).toHaveValue(definition.windowStart);
  await expect(page.getByText('0 项在窗口内 · 3 项待安排 · 0 项在窗口外', { exact: true })).toBeVisible();
  expect(saves).toBe(1);
  expect(opens).toBe(1);
  await page.screenshot({ path: info.outputPath('saved-roadmap-desktop.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  await page.getByRole('region', { name: '已保存路线图', exact: true }).screenshot({ path: info.outputPath('saved-roadmap-375-dark.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('cross-board roadmap and resource preview bind dates, membership and access', async ({ page }, info) => {
  const { state, schema, view, me } = await projectWorkspaceFixture(page);
  const period = { id: uid(99), name: '第一阶段', startDate: '2026-12-01', endDate: '2026-12-04', archived: false };
  const field = { id: uid(91), name: '课程迭代', type: 'iteration' as const, iterations: [period], archived: false };
  state.fields.push(field);
  state.values[17][field.id] = period.id;
  await page.route('**/api/portal/v1/me', request => request.fulfill({
    json: { ...me, mode: 'gitea', collaborationFeatures: { ...me.collaborationFeatures, webWrite: true, projectPortfolio: true,
      projectResourceScheduling: true, projectSchedulingConfigs: true } },
  }));
  const window = { windowStart: '2026-12-01', windowEnd: '2026-12-08', scale: 'week' };
  const first = { repositoryId: 1, projectId: 5, source: { iterationFieldId: field.id }, query: { includeUnassigned: 'true' } };
  const second = { ...first, repositoryId: 2, projectId: 6 };
  const board = { id: 6, title: '第二仓库看板', description: '', state: 'open' };
  const roadmap = (id: number) => {
    const data = view({ includeUnassigned: 'true' });
    return { view: id === 5 ? data : { ...data, project: board }, timeline: {
      ...window, source: first.source, bars: [{ cardId: 501, startDate: period.startDate, endDate: period.endDate, visibleStart: period.startDate,
        visibleEnd: period.endDate, offsetDays: 0, durationDays: 3, clippedStart: false, clippedEnd: false, iteration: period }],
      buckets: [{ startDate: '2026-12-01', endDate: '2026-12-07', offsetDays: 0, durationDays: 6 },
        { startDate: '2026-12-07', endDate: '2026-12-08', offsetDays: 6, durationDays: 1 }],
      unscheduled: state.cards.slice(1).map(card => ({ cardId: card.id, reason: 'missing_iteration' })), outsideWindow: [],
    } };
  };
  await page.route('**/api/portal/v1/repos/1/projects/5/roadmap?*', request => request.fulfill({ json: roadmap(5) }));
  await page.route('**/api/portal/v1/repos/2/projects', request => request.fulfill({ json: { projects: [board], complete: true, nonAtomic: true } }));
  await page.route('**/api/portal/v1/repos/2/projects/6/custom-fields', request => request.fulfill({ json: schema() }));
  const groups = [
    { repository: { id: 1, owner: 'lab', name: 'campus' }, projectId: 5, roadmap: roadmap(5) },
    { repository: { id: 2, owner: 'lab', name: 'research' }, projectId: 6, roadmap: roadmap(6) },
  ];
  const portfolio = { ...window, complete: true, nonAtomic: true, coverage: { projects: 2, totalCards: 6, matchedCards: 6 }, groups };
  let deny = false, previews = 0, changed = false, releaseSecondResource = false;
  await page.route('**/api/portal/v1/projects/roadmap/preview', request => {
    previews++;
    expect(request.request().postDataJSON()).toMatchObject({ ...window, targets: [first, second] });
    if (deny) return request.fulfill({ status: 403, json: { error: { message: '已失去额外看板的访问权限。' } } });
    return request.fulfill({ json: portfolio });
  });
  const nodes: ProjectPlanningNode[] = groups.map(({ repository, projectId }) => ({
    key: repository.id + ':' + projectId, repositoryId: repository.id, issueId: projectId, number: 17,
    title: repository.id === 1 ? '实验报告' : '资料整理', state: 'open', kind: 'issue',
    occurrences: [{ projectId, matched: true, schedule: { startDate: '2026-12-01', endDate: '2026-12-04' } }],
  }));
  const plan = (graphNodes: ProjectPlanningNode[]) => ({ portfolio, complete: true, nonAtomic: true, graph: {
    scope: 'selected-project-members-and-recursive-relations', nodes: graphNodes, edges: [], boundaryNodes: 0,
  }, analysis: { status: 'ready' } });
  await page.route('**/api/portal/v1/projects/planning/recursive-preview', request => {
    expect(request.request().headers()['x-csrf-token']).toBeTruthy();
    expect(request.request().postDataJSON()).toMatchObject({ ...window, targets: [first, second] });
    return request.fulfill({ json: plan(nodes) });
  });
  await page.route('**/api/portal/v1/projects/planning/resource-preview', request => {
    const { planning, scheduling } = request.request().postDataJSON();
    expect(planning).toMatchObject({ ...window, targets: [first, second] });
    expect(scheduling.calendars[0].exceptions).toEqual([{ date: '2026-12-02', working: false }]);
    expect(scheduling.tasks.map((task: { demands: Array<{ units: number }> }) => task.demands[0]?.units)).toEqual([1, releaseSecondResource ? undefined : 1]);
    const graphNodes = changed ? [{ ...nodes[0], title: '实验报告新版' }, nodes[1]] : nodes;
    return request.fulfill({ json: { complete: true, nonAtomic: true, planning: plan(graphNodes),
      schedule: projectResourceScheduling(graphNodes, [], scheduling) } });
  });
  let saved: { schemaVersion: 1; id: string; revision: number; name: string; archived: boolean;
    anchor: { repositoryId: number; projectId: number }; definition: ProjectSchedulingDefinition } | undefined;
  await page.route('**/api/portal/v1/repos/1/projects/5/scheduling-configs/**', request => {
    const parts = new URL(request.request().url()).pathname.split('/');
    const action = parts.at(-1);
    if (action === 'create') {
      const body = request.request().postDataJSON();
      expect(body).toMatchObject({ actorId: me.user.id, confirm: true, name: '录音室排期',
        definition: { planning: { targets: [first, second] }, scheduling: { calendars: [{ exceptions: [{ date: '2026-12-02', working: false }] }] } } });
      expect(body.revision).toBeUndefined();
      saved = { schemaVersion: 1, id: parts.at(-2)!, revision: 1, name: body.name, archived: false,
        anchor: { repositoryId: 1, projectId: 5 }, definition: body.definition };
    }
    if (action === 'preview') {
      expect(parts.at(-2)).toBe(saved?.id);
      expect(request.request().postDataJSON()).toEqual({ revision: 1 });
      return request.fulfill({ json: { configuration: saved, complete: true, nonAtomic: true, preview: {
        planning: plan(nodes), schedule: projectResourceScheduling(nodes, [], saved!.definition.scheduling), complete: true, nonAtomic: true,
      } } });
    }
    expect(saved).toBeTruthy();
    expect(action === 'create' ? parts.at(-2) : action).toBe(saved?.id);
    return request.fulfill({ json: saved });
  });
  await page.goto(route);
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await fn(page, '路线图').click();
  await chooseOption(page, '路线图迭代字段', field.id);
  await page.getByLabel('窗口起始日', { exact: true }).fill(window.windowStart);
  await page.getByLabel('窗口截止日', { exact: true }).fill(window.windowEnd);
  await fn(page, '读取路线图').click();
  await fn(page, '加入看板').click();
  const panel = page.getByRole('region', { name: '跨看板路线图', exact: true });
  await panel.getByLabel('站内仓库地址', { exact: true }).fill('/repo/2');
  await panel.getByLabel('站内仓库地址', { exact: true }).press('Tab');
  await chooseOption(page, '选择看板', '6');
  await chooseOption(page, '附加看板迭代字段', field.id);
  await fn(page, '查看跨看板路线图').click();
  await expect(panel.getByRole('heading', { name: 'lab/research · 第二仓库看板', exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: /#17/ }).last()).toHaveAttribute('href', '/repo/2/issues/17');
  await panel.screenshot({ path: info.outputPath('portfolio-desktop.png'), animations: 'disabled' });
  const resources = page.getByRole('region', { name: '资源排程', exact: true });
  await fn(page, '读取排程任务').click();
  await resources.getByRole('button', { name: '添加日历例外' }).click();
  await resources.getByLabel('日历例外日期').fill('2026-12-02');
  await resources.getByRole('button', { name: '添加共享资源' }).click();
  await resources.getByLabel('资源 1 名称').fill('录音室');
  await resources.getByText('campus #17 实验报告', { exact: true }).click();
  await resources.getByText('research #17 资料整理', { exact: true }).click();
  await resources.getByLabel('录音室每日需求').first().fill('1');
  await resources.getByLabel('录音室每日需求').last().fill('1');
  await fn(page, '预览资源排程').click();
  const rows = resources.getByRole('row');
  await expect(rows.filter({ hasText: '实验报告' })).toContainText('2026-12-01');
  await expect(rows.filter({ hasText: '资料整理' })).toContainText('2026-12-03');
  await rows.last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('resource-schedule-desktop.png'), animations: 'disabled' });
  const configurations = page.getByRole('region', { name: '已保存的排程方案' });
  await configurations.getByRole('button', { name: '保存当前排程', exact: true }).click();
  await configurations.getByLabel('方案名称').fill('录音室排期');
  await configurations.getByRole('button', { name: '确认保存当前排程', exact: true }).click();
  await expect(configurations.getByRole('heading', { name: /录音室排期 · 版本 1/ })).toBeVisible();
  await resources.getByLabel('录音室每日需求').last().fill('0');
  await expect(resources.getByRole('table')).toHaveCount(0);
  releaseSecondResource = true;
  changed = true;
  await fn(page, '预览资源排程').click();
  await expect(resources.getByRole('alert')).toContainText('任务、依赖或日期已变化');
  await expect(resources.getByRole('table')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await appearance(page, 'dark');
  await panel.getByRole('heading', { name: '跨看板路线图', exact: true }).click();
  await page.screenshot({ path: info.outputPath('portfolio-390-dark.png'), animations: 'disabled' });
  await resources.getByRole('alert').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('resource-schedule-390-dark.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  deny = true;
  await fn(page, '查看跨看板路线图').click();
  await expect(panel.getByRole('alert')).toContainText('已失去额外看板的访问权限');
  await expect(panel.getByRole('link', { name: /#17/ })).toHaveCount(0);
  expect(previews).toBe(2);
  await page.reload();
  await expect(configurations.getByRole('heading', { name: /录音室排期 · 版本 1/ })).toBeVisible();
  await configurations.getByRole('button', { name: '按当前任务重新排程' }).click();
  await expect(configurations.getByRole('row').filter({ hasText: '资料整理' })).toContainText('2026-12-03');
  await configurations.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('saved-scheduling-390-dark.png'), animations: 'disabled' });
});
