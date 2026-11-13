import {test,expect} from '@playwright/test';

test('trial upload reads a complete fixed commit snapshot without enabling real writes',async({page})=>{
  const endpoint='/api/portal/v1/repos/1/fixed-tree';
  expect((await page.request.get(endpoint+'?commit='+'a'.repeat(40))).status()).toBe(401);
  await page.goto('/');await page.getByRole('button',{name:'进入示例工作台',exact:true}).click();
  await expect(page.locator('.home-grid .repository-card').first()).toBeVisible();
  const root=await(await page.request.get('/api/portal/v1/repos/1/tree?ref=main&path=')).json();
  const snapshot=await page.request.get(endpoint+'?commit='+root.commitSha);
  expect(snapshot.status()).toBe(200);
  const data=await snapshot.json();expect(data.commitSha).toBe(root.commitSha);expect(data.complete).toBe(true);
  expect(data.entries.some((entry:{path:string})=>entry.path.includes('/'))).toBe(true);
  expect(new Set(data.entries.map((entry:{path:string})=>entry.path)).size).toBe(data.entries.length);
  expect((await page.request.get(endpoint+'?commit=main')).status()).toBe(400);
  expect((await page.request.get(endpoint+'?commit='+root.commitSha+'&path=src')).status()).toBe(400);
  expect((await page.request.get(endpoint+'?commit='+'f'.repeat(40))).status()).toBe(404);
  expect((await page.request.get('/api/portal/v1/repos/0/fixed-tree?commit='+root.commitSha)).status()).toBe(400);
  await page.goto('/repo/1/upload');await page.getByRole('button',{name:'新增文本文件',exact:true}).click();
  await page.getByLabel('文件路径 1',{exact:true}).fill('trial-preview-only.txt');
  await page.getByLabel('文件内容 1',{exact:true}).fill('No Git write.');
  await page.getByLabel('提交说明',{exact:true}).fill('Preview only');
  await page.getByRole('button',{name:'核对文件差异'}).click();
  await expect(page.getByRole('heading',{name:'提交前核对',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'上传代码并提交审核',exact:true})).toBeDisabled();
});
