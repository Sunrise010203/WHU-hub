import { expect, test, type Page } from '@playwright/test';
import { projectWorkspaceFixture, uid } from './project-workspace.fixture';
import { appearance, chooseOption } from './ui-helpers';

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

test('cross-board preview uses each target field and clears a denied result', async ({ page }, info) => {
  const { state, schema, view, me } = await projectWorkspaceFixture(page);
  const period = { id: uid(99), name: '第一阶段', startDate: '2026-12-01', endDate: '2026-12-04', archived: false };
  const field = { id: uid(91), name: '课程迭代', type: 'iteration' as const, iterations: [period], archived: false };
  state.fields.push(field);
  state.values[17][field.id] = period.id;
  await page.route('**/api/portal/v1/me', request => request.fulfill({
    json: { ...me, mode: 'gitea', collaborationFeatures: { ...me.collaborationFeatures, projectPortfolio: true } },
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
  let deny = false, previews = 0;
  await page.route('**/api/portal/v1/projects/roadmap/preview', request => {
    previews++;
    expect(request.request().postDataJSON()).toMatchObject({ ...window, targets: [first, second] });
    if (deny) return request.fulfill({ status: 403, json: { error: { message: '已失去额外看板的访问权限。' } } });
    return request.fulfill({ json: { ...window, complete: true, nonAtomic: true, coverage: { projects: 2, totalCards: 6, matchedCards: 6 }, groups: [
      { repository: { id: 1, owner: 'lab', name: 'campus' }, projectId: 5, roadmap: roadmap(5) },
      { repository: { id: 2, owner: 'lab', name: 'research' }, projectId: 6, roadmap: roadmap(6) },
    ] } });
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
  await page.setViewportSize({ width: 390, height: 844 });
  await appearance(page, 'dark');
  await panel.getByRole('heading', { name: '跨看板路线图', exact: true }).click();
  await page.screenshot({ path: info.outputPath('portfolio-390-dark.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  deny = true;
  await fn(page, '查看跨看板路线图').click();
  await expect(panel.getByRole('alert')).toContainText('已失去额外看板的访问权限');
  await expect(panel.getByRole('link', { name: /#17/ })).toHaveCount(0);
  expect(previews).toBe(2);
});
