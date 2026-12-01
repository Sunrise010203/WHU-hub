import { expect, test, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

const base = '**/api/portal/v1/repos/1';
const v1 = 'a'.repeat(64), v2 = 'b'.repeat(64);
const label = { id: 7, name: '进度/待核对', description: '', color: '3178c6', exclusive: true, archived: false };
const organizationLabel = { id: 12, name: '课程共享', description: '', color: '228866', exclusive: false, archived: false };
const milestone = { id: 5, title: '第一阶段', description: '说明', state: 'open', openIssues: 2, closedIssues: 1 };

async function setup(page: Page, { personal = false, readOnly = false } = {}) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible();
  const repo = await (await page.request.get('/api/portal/v1/repos/1')).json();
  await page.route('**/api/portal/v1/me', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), mode: 'gitea' } }));
  await page.route(base, route => route.fulfill({ json: { ...repo, ownerId: 41, ownerType: personal ? 'individual' : 'organization',
    issuesEnabled: true, permissions: { read: true, write: !readOnly, admin: false } } }));
}

test('organizational label catalogue shows source; stale edit preserves draft without changing an inherited label', async ({ page }, info) => {
  await setup(page);
  let current = { ...label }, rev = v1, attempt = 0;
  const snapshot = () => ({ label: current, revision: rev, nonAtomic: true, deletionDetachesAll: true });
  await page.route(base + '/labels/catalog', route => route.fulfill({ json: {
    repositoryId: 1, ownerId: 41, ownerType: 'Organization', revision: rev, nonAtomic: true, complete: true,
    items: [{ label: current, source: { kind: 'repository', id: 1 } }, { label: organizationLabel, source: { kind: 'organization', id: 41 } }],
  } }));
  await page.route(base + '/labels/7/management', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: snapshot() });
    const body = route.request().postDataJSON();
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().headers()['x-csrf-token']).toBeTruthy();
    expect(body).toMatchObject({ name: '进度/需要复核', exclusive: true, archived: true, confirm: true, nonAtomic: true });
    if (++attempt === 1) {
      expect(body.expectedRevision).toBe(v1);
      current.description = '另一位同学补充的说明';
      rev = v2;
      return route.fulfill({ status: 409, json: { error: { code: 'ADVANCED_LABEL_CONTEXT_CHANGED', message: '标签已变化。' } } });
    }
    expect(body.expectedRevision).toBe(v2);
    expect(body.description).toBe('小组核对后的说明');
    current = { ...current, name: body.name, description: body.description, archived: body.archived };
    return route.fulfill({ json: snapshot() });
  });
  await page.goto('/repo/1/issues');
  await page.getByRole('link', { name: '问题标签', exact: true }).click();
  await expect(page.getByText(/^继承自组织/)).toBeVisible();
  await expect(page.getByRole('button', { name: /标签 #12/ })).toHaveCount(0);
  await page.getByRole('button', { name: '编辑标签 #7', exact: true }).click();
  await page.getByLabel('标签名称', { exact: true }).fill('进度/需要复核');
  await page.getByRole('checkbox', { name: '归档标签', exact: true }).check();
  const save = page.getByRole('button', { name: '保存标签修改' });
  const confirm = page.getByRole('checkbox', { name: '我确认保存此标签的修改' });
  await expect(save).toBeDisabled();
  await confirm.check(); await save.click();
  await expect(page.getByText('标签已变化。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重新读取当前标签' }).click();
  await expect(page.getByText(/另一位同学补充的说明/)).toBeVisible();
  await expect(page.getByLabel('标签名称', { exact: true })).toHaveValue('进度/需要复核');
  await expect(confirm).not.toBeChecked();
  await page.getByLabel('标签说明', { exact: true }).fill('小组核对后的说明');
  await page.getByRole('region', { name: '编辑标签', exact: true }).screenshot({ path: info.outputPath('label-edit-light.png'), animations: 'disabled' });
  await confirm.check(); await save.click();
  await expect(page.getByText('已保存标签 #7。', { exact: true })).toBeVisible();
  await expect(page.locator('.definition-list')).toContainText('已归档');
  expect(attempt).toBe(2);
});

test('personal repository uses the ordinary lifecycle only when the advanced switch is explicitly off', async ({ page }) => {
  await setup(page, { personal: true });
  const local = { ...label, name: '普通标签', exclusive: false };
  const disabled = { error: { code: 'ISSUE_ADVANCED_LABELS_DISABLED', message: '高级接口未开放。' } };
  let removed = false;
  await page.route(base + '/labels/catalog', route => route.fulfill({ status: 503, json: disabled }));
  await page.route(base + '/labels?*', route => route.fulfill({ json: { items: removed ? [] : [local], page: 1, hasMore: false } }));
  await page.route(base + '/labels/7/management', route => route.fulfill({ status: 503, json: disabled }));
  await page.route(base + '/labels/7', route => route.fulfill({ json: { label: local, revision: v1, nonAtomic: true, deletionDetachesAll: true } }));
  await page.route(base + '/labels/7/delete', route => {
    expect(route.request().postDataJSON()).toEqual({ expectedRevision: v1, confirm: true, nonAtomic: true, confirmDetach: true });
    removed = true;
    return route.fulfill({ json: { deleted: true, id: 7, nonAtomic: true } });
  });
  await page.goto('/repo/1/labels');
  await page.getByRole('button', { name: '删除标签 #7', exact: true }).click();
  await expect(page.getByText(/删除会解除这个标签与所有问题的关联/)).toBeVisible();
  await expect(page.getByRole('button', { name: '确认删除标签' })).toBeDisabled();
  await page.getByRole('checkbox', { name: '我确认删除并解除全部标签关联' }).check();
  await page.getByRole('button', { name: '确认删除标签' }).click();
  await expect(page.getByText('已删除标签 #7。')).toBeVisible();
  await expect(page.getByText('此页暂无问题标签。')).toBeVisible();
});

test('milestone date editing retains state and deletion uncertainty allows only an exact read after reload', async ({ page }, info) => {
  await setup(page);
  let current = { ...milestone, dueDate: '2027-01-14' as string | null, dueOn: '2027-01-14T00:00:00Z' as string | null };
  let deleted = false, writes = 0, version = v1, reads = 0;
  await page.route(base + '/milestones?*', route => route.fulfill({ json: { items: deleted ? [] : [current], page: 1, hasMore: false } }));
  await page.route(base + '/milestones/5/management', route => {
    if (route.request().method() === 'PATCH') {
      writes++;
      const input = route.request().postDataJSON();
      expect(input).toMatchObject({ dueDate: '2027-02-15', expectedRevision: v1, confirm: true, nonAtomic: true });
      current = { ...current, dueDate: input.dueDate, dueOn: input.dueDate + 'T00:00:00Z' };
      version = v2;
    } else reads++;
    return deleted ? route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '里程碑不存在。' } } }) :
      route.fulfill({ json: { milestone: current, revision: version, nonAtomic: true, deletionDetachesAll: true } });
  });
  await page.route(base + '/milestones/5/delete', route => {
    writes++; deleted = true;
    expect(route.request().postDataJSON()).toMatchObject({ expectedRevision: v2, confirmDetach: true });
    return route.fulfill({ status: 503, json: { error: { code: 'MILESTONE_WRITE_UNCERTAIN', message: '删除结果不明。' } } });
  });
  await page.goto('/repo/1/milestones');
  await page.setViewportSize({ width: 375, height: 844 }); await appearance(page, 'dark');
  await page.getByRole('button', { name: '编辑里程碑 #5' }).click();
  await page.getByLabel('截止日期').fill('2027-02-15');
  await page.getByRole('checkbox', { name: '我确认保存此里程碑的修改' }).check();
  const editor = page.getByRole('region', { name: '编辑里程碑', exact: true });
  await editor.screenshot({ path: info.outputPath('milestone-edit-dark.png'), animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.getByRole('button', { name: '保存里程碑修改' }).click();
  await expect(page.getByText('已保存里程碑 #5。')).toBeVisible();
  await page.getByRole('button', { name: '删除里程碑 #5' }).click();
  await page.getByRole('checkbox', { name: '我确认删除并解除全部里程碑关联' }).check();
  await page.getByRole('button', { name: '确认删除里程碑' }).click();
  await expect(page.getByRole('heading', { name: '上次里程碑编辑或删除结果待核对' })).toBeVisible();
  const earlier = reads;
  await page.reload();
  await page.getByRole('button', { name: '核对原目标', exact: true }).click();
  await expect(page.getByText(/当前项目中未找到原里程碑 #5/)).toBeVisible();
  await page.getByRole('checkbox', { name: /我已核对原目标/ }).check();
  await page.getByRole('button', { name: '结束里程碑编辑或删除核对' }).click();
  expect(reads).toBe(earlier + 1);
  expect(writes).toBe(2);
});

test('missing organization catalogue preserves visibility and prevents management of unknown sources', async ({ page }) => {
  await setup(page);
  await page.route(base + '/labels/catalog', route => route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '无标签来源接口。' } } }));
  await page.route(base + '/labels?*', route => route.fulfill({ json: { items: [label], page: 1, hasMore: false } }));
  await page.goto('/repo/1/labels');
  await expect(page.getByText('进度/待核对', { exact: true })).toBeVisible();
  await expect(page.getByText(/来源待核对/)).toBeVisible();
  await expect(page.getByRole('button', { name: /编辑标签|删除标签/ })).toHaveCount(0);
});
