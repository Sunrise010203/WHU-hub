import { expect, test, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

const base = '**/api/portal/v1/repos/1';
const issueLabels = base + '/issues/19/labels';
const revision = 'a'.repeat(64);
const label = { id: 7, name: '阶段/待审', description: '', color: '3178c6', exclusive: true, archived: false };
const inherited = { ...label, id: 12, name: '阶段/已审' };
const other = { ...label, id: 5, name: '普通问题', exclusive: false };
const archived = { ...label, id: 13, name: '阶段/已归档', archived: true };
const catalog = (labels = [label, inherited, other, archived]) => ({
  repositoryId: 1, ownerId: 41, ownerType: 'Organization', revision, nonAtomic: true, complete: true,
  items: labels.map(item => ({ label: item, source: item.id === inherited.id ? { kind: 'organization', id: 41 } : { kind: 'repository', id: 1 } })),
});
const before = [other, label], after = [other, inherited];
const preview = { label: inherited, labels: before, operation: 'add', removedLabelIds: [label.id], resultingLabelIds: [other.id, inherited.id], revision, nonAtomic: true };

async function setup(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible();
  const repo = await (await page.request.get('/api/portal/v1/repos/1')).json();
  await page.route('**/api/portal/v1/me', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), mode: 'gitea' } }));
  await page.route(base, route => route.fulfill({ json: { ...repo, ownerId: 41, ownerType: 'organization', issuesEnabled: true, permissions: { read: true, write: true, admin: false } } }));
  await page.route(base + '/issues/19', route => route.fulfill({ json: {
    number: 19, title: '协作报告', body: '这是标签验收使用的问题。', state: 'open',
    author: { id: 2, login: 'chen', name: '陈同学' }, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  } }));
}

async function openBindings(page: Page) {
  await page.goto('/repo/1/issues/19');
  await page.getByText('互斥与组织标签', { exact: true }).click();
}

test('creates an exclusive archived project label only after confirmation', async ({ page }) => {
  await setup(page);
  let saved = false;
  const created = { ...label, id: 19, name: '阶段/留档', color: '775599', archived: true };
  await page.route(base + '/labels/catalog', route => route.fulfill({ json: catalog(saved ? [label, inherited, created] : [label, inherited]) }));
  await page.route(base + '/labels/management', route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['x-csrf-token']).toBeTruthy();
    expect(route.request().postDataJSON()).toEqual({ name: created.name, color: created.color, description: '', exclusive: true, archived: true, confirm: true, nonAtomic: true });
    saved = true;
    return route.fulfill({ status: 201, json: { label: created, revision, nonAtomic: true, deletionDetachesAll: true } });
  });
  await page.goto('/repo/1/labels');
  await page.getByRole('button', { name: '新建问题标签', exact: true }).click();
  await page.getByLabel('标签名称').fill(created.name);
  await page.getByLabel('标签颜色').fill(created.color);
  await page.getByRole('checkbox', { name: '互斥标签', exact: true }).check();
  await page.getByRole('checkbox', { name: '归档标签', exact: true }).check();
  const submit = page.getByRole('button', { name: '创建问题标签', exact: true });
  await expect(submit).toBeDisabled();
  await page.getByRole('checkbox', { name: '我确认创建以上标签', exact: true }).check();
  await submit.click();
  await expect(page.getByText('已创建标签「阶段/留档」。')).toBeVisible();
  await expect(page.getByText('阶段/留档', { exact: true })).toBeVisible();
});

test('uncertain creation survives reload and reads the original name before allowing another create', async ({ page }) => {
  await setup(page);
  const original = { ...label, id: 19, name: '阶段/待确认' };
  let count = 0, reread = 0;
  await page.route(base + '/labels/catalog', route => route.fulfill({ json: catalog([label]) }));
  await page.route(base + '/labels/management', route => {
    count++;
    return route.fulfill({ status: 503, json: { error: { code: 'ADVANCED_LABEL_WRITE_UNCERTAIN', message: '标签结果未知。' } } });
  });
  await page.route(base + '/labels?*', route => route.fulfill({ json: { items: [original], page: 1, hasMore: false } }));
  await page.route(base + '/labels/19/management', route => {
    expect(route.request().method()).toBe('GET');
    reread++;
    return route.fulfill({ json: { label: original, revision, nonAtomic: true, deletionDetachesAll: true } });
  });
  await page.goto('/repo/1/labels');
  await page.getByRole('button', { name: '新建问题标签', exact: true }).click();
  await page.getByLabel('标签名称').fill(original.name);
  await page.getByRole('checkbox', { name: '我确认创建以上标签', exact: true }).check();
  await page.getByRole('button', { name: '创建问题标签', exact: true }).click();
  await expect(page.getByRole('heading', { name: '上次标签操作结果待核对' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '核对原目标', exact: true }).click();
  await expect(page.getByText(/当前存在标签 #19「阶段\/待确认」/)).toBeVisible();
  await page.getByRole('checkbox', { name: /我已核对原目标/ }).check();
  await page.getByRole('button', { name: '结束标签操作核对' }).click();
  expect(count).toBe(1);
  expect(reread).toBe(1);
});

test('previews replacing local exclusive label with an inherited label and preserves other labels', async ({ page }, info) => {
  await setup(page);
  let labels = before, previews = 0, applies = 0;
  await page.route(base + '/labels/catalog', route => route.fulfill({ json: catalog() }));
  await page.route(issueLabels, route => route.fulfill({ json: { items: labels, complete: true } }));
  await page.route(issueLabels + '/preview', route => {
    previews++; expect(route.request().postDataJSON()).toEqual({ labelId: inherited.id, operation: 'add' });
    return route.fulfill({ json: preview });
  });
  await page.route(issueLabels + '/apply', route => {
    applies++;
    expect(route.request().postDataJSON()).toEqual({ labelId: inherited.id, operation: 'add', expectedRevision: revision, nonAtomic: true, confirm: true });
    labels = after;
    return route.fulfill({ json: { labels, nonAtomic: true } });
  });
  await openBindings(page);
  await page.setViewportSize({ width: 375, height: 844 }); await appearance(page, 'dark');
  await expect(page.getByRole('button', { name: '核对添加 阶段/已归档', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '核对添加 阶段/已审', exact: true }).click();
  const plan = page.getByRole('region', { name: '标签变更预览' });
  await expect(plan).toContainText('将移除 阶段/待审');
  await expect(plan).toContainText('提交后标签 普通问题、阶段/已审');
  expect(applies).toBe(0);
  await expect(page.getByRole('button', { name: '确认修改标签' })).toBeDisabled();
  await plan.screenshot({ path: info.outputPath('exclusive-preview-dark.png'), animations: 'disabled' });
  await page.getByRole('checkbox', { name: '我已核对标签变更' }).check();
  await page.getByRole('button', { name: '确认修改标签' }).click();
  await expect(page.locator('.metadata-current')).toContainText('阶段/已审');
  await expect(page.locator('.metadata-current')).not.toContainText('阶段/待审');
  expect(previews).toBe(1); expect(applies).toBe(1);
});

test('invalid replacement preview stays read-only, and partial outcome can be reconciled without resubmitting', async ({ page }) => {
  await setup(page);
  let invalid = true, applied = 0;
  await page.route(base + '/labels/catalog', route => route.fulfill({ json: catalog() }));
  await page.route(issueLabels, route => route.fulfill({ json: { items: applied ? after : before, complete: true } }));
  await page.route(issueLabels + '/preview', route => route.fulfill({ json: invalid ? { ...preview, removedLabelIds: [other.id] } : preview }));
  await page.route(issueLabels + '/apply', route => {
    applied++;
    return route.fulfill({ status: 503, json: { error: { code: 'ADVANCED_LABEL_WRITE_UNCERTAIN', message: '标签绑定结果未知。' } } });
  });
  await openBindings(page);
  const select = page.getByRole('button', { name: '核对添加 阶段/已审', exact: true });
  await select.click();
  await expect(page.getByText(/标签预览与所选操作不一致/)).toBeVisible();
  await expect(page.getByRole('button', { name: '确认修改标签' })).toHaveCount(0);
  invalid = false;
  await select.click(); await page.getByRole('checkbox', { name: '我已核对标签变更' }).check();
  await page.getByRole('button', { name: '确认修改标签' }).click();
  await expect(page.getByRole('heading', { name: '上次标签绑定结果待核对' })).toBeVisible();
  await page.reload(); await page.getByRole('button', { name: '核对原目标', exact: true }).click();
  await expect(page.getByText(/问题 #19 当前关联「阶段\/已审」/)).toBeVisible();
  await page.getByRole('checkbox', { name: /我已核对原目标/ }).check();
  await page.getByRole('button', { name: '结束标签绑定核对' }).click();
  expect(applied).toBe(1);
});
