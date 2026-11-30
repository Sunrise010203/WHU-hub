import { test, expect } from '@playwright/test';
import { appearance } from './ui-helpers';

test('repository compare shortcut opens the history and shows the selected commit diff', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.goto('/repo/1');
  await page.getByRole('link', { name: '对比提交', exact: true }).click();
  await page.getByLabel('历史分支').selectOption('develop');
  const commits = page.getByRole('checkbox', { name: /^选择提交/ });
  await expect(commits).toHaveCount(2);
  await commits.nth(1).check();
  await commits.nth(0).check();
  await page.getByRole('button', { name: '查看所选差异', exact: true }).click();
  await expect(page.getByLabel('两次提交的逐行差异')).toContainText('diff --git');
});
test('home uses a bounded recent-project overview and unavailable AI has no form or send request', async ({ page }, info) => {
  const reads: string[] = []; let posts=0;
  page.on('request',r=>{if(r.url().includes('/workspace/repos?'))reads.push(r.url());if(r.url().endsWith('/assistant')&&r.method()==='POST')posts++;});
  await page.route('**/api/portal/v1/ai/status',r=>r.fulfill({json:{configured:false,providerOrigin:'',model:''}}));
  await page.goto('/');await page.getByRole('button',{name:'进入示例工作台',exact:true}).click(); await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(page.locator('.home-ai-availability')).toContainText('当前环境未启用 AI 问答。');
  await expect(page.getByLabel('向 AI 提问',{exact:true})).toHaveCount(0);
  await expect(page.locator('.home-grid .repository-card')).toHaveCount(4);
  expect(new URL(reads.at(-1)!).searchParams.get('limit')).toBe('4');
  await expect(page.getByRole('searchbox',{name:'搜索项目名称',exact:true})).toHaveCount(0);
  await page.screenshot({path:info.outputPath('home-overview-light-1440.png'),fullPage:true,animations:'disabled'});
  await page.setViewportSize({width:768,height:1000});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.getByRole('link',{name:'全部项目',exact:true}).click();await expect(page).toHaveURL(/\/projects$/);
  const full = await (await page.request.get('/api/portal/v1/workspace/repos?scope=mine&query=&page=1&limit=12')).json();
  expect(full.items.length).toBeGreaterThan(4);
  await expect(page.locator('.home-grid .repository-card')).toHaveCount(full.items.length);
  expect(new URL(reads.at(-1)!).searchParams.get('limit')).toBe('12');expect(posts).toBe(0);
});
test('home AI read error stays distinct from unconfigured; narrow dark overview remains usable', async ({ page },info) => {
  await page.route('**/api/portal/v1/ai/status',r=>r.fulfill({status:503,json:{error:{message:'配置服务暂不可用'}}}));
  await page.goto('/');await page.getByRole('button',{name:'进入示例工作台',exact:true}).click(); await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(page.getByText('AI 配置暂不可读取。',{exact:false})).toBeVisible();
  await expect(page.getByText('AI 助手尚未配置。',{exact:true})).toHaveCount(0);
  await page.setViewportSize({width:375,height:844});await appearance(page,'dark');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath('home-overview-dark-375.png'),fullPage:true,animations:'disabled'});
});
