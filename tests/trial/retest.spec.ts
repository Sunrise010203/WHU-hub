import { test, expect } from '@playwright/test';
import { TEST_TASKS } from '../../src/testing-content';
async function login(page: import('@playwright/test').Page){await page.goto('/');await page.getByRole('button',{name:'进入示例工作台',exact:true}).click();await expect(page.getByRole('heading',{name:'文档工作台',exact:true})).toBeVisible();}
test('trial groups unavailable tools; direct links explain differences and local modes stay fixed',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message)); await login(page);
  await expect(page.getByRole('navigation',{name:'主要导航'}).getByRole('link',{name:'课程作业'})).toHaveCount(0);
  const group=page.locator('.trial-capability-nav');await expect(group).not.toHaveAttribute('open','');
  await group.locator('summary').click();await expect(group.getByRole('link')).toHaveCount(3);
  for(const [path,title]of [['/teaching','课程作业'],['/challenges','揭榜挂帅'],['/sites','静态网站']]){
    await page.goto(path);await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
    await expect(page.getByRole('link',{name:'返回我的项目',exact:true})).toBeVisible();
    await expect(page.locator('.capability-limit')).toContainText('本测试站');
  }
  await page.goto('/');await expect(page.locator('.doc-desk-columns .doc-desk-list').first().locator('li')).toHaveCount(4);
  await expect(page.locator('.home-ai-availability')).toHaveCount(0);
  await page.screenshot({path:info.outputPath('trial-home-1440.png'),animations:'disabled'});
  const control=page.getByRole('radiogroup',{name:'界面模式'}),before=await control.boundingBox();
  await page.getByRole('radio',{name:'代码协作',exact:true}).click();expect((await control.boundingBox())?.x).toBe(before?.x);
  await expect(page.locator('.home-grid .repository-card')).toHaveCount(4);
  await page.setViewportSize({width:375,height:812});await page.getByRole('button',{name:'打开导航',exact:true}).click();
  await expect(page.getByRole('button',{name:'退出登录',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath('trial-nav-375.png'),animations:'disabled'}); expect(errors).toEqual([]);
});
test('task page, form and downloads share names and retention; feedback stays local',async({page})=>{
  await page.goto('/testing'); await expect(page.getByText('调整界面布局',{exact:true})).toBeVisible();
  await expect(page.getByText(/样例项目和讨论按浏览器隔离，保留七天/)).toBeVisible();
  const sheet=await (await page.request.get('/testing-task-sheet.md')).text(),form=await (await page.request.get('/feedback-template.md')).text();
  await page.getByRole('link',{name:'直接填写反馈 →'}).click();
  for(const task of TEST_TASKS){expect(sheet).toContain(task.title);expect(form).toContain(task.title);await expect(page.getByRole('combobox',{name:task.title+'完成情况'})).toBeVisible();}
  for(const label of ['操作是否容易理解','整体视觉是否舒服','文字与重点是否清楚','操作结果是否让你确定'])await page.getByRole('combobox',{name:label,exact:true}).selectOption('4');
  await page.getByLabel('如果只改一处，你最希望先改什么？',{exact:true}).fill('[验收测试] 内存夹具，不会写入云端反馈。');
  await page.reload();await expect(page.getByLabel('如果只改一处，你最希望先改什么？',{exact:true})).toHaveValue('[验收测试] 内存夹具，不会写入云端反馈。');
  await expect(page.getByRole('button',{name:'提交反馈',exact:true})).toBeDisabled();
  await page.getByRole('checkbox').check();await page.getByRole('button',{name:'提交反馈',exact:true}).click();
  await expect(page.getByRole('heading',{name:'我们收到了。',exact:true})).toBeVisible();
});
test('trial tasks and feedback follow dark appearance with readable controls',async({page},info)=>{
  await page.addInitScript(()=>localStorage.setItem('luojia:appearance','dark'));
  for(const route of ['/testing','/testing/feedback']){
    await page.goto(route);await expect(page.locator('.trial-page')).toBeVisible();
    const colors=await page.locator('.trial-page').evaluate(e=>({color:getComputedStyle(e).color,expected:getComputedStyle(document.documentElement).getPropertyValue('--ui-text').trim()}));
    expect(colors.color).toBe('rgb(220, 230, 241)');
  }
  await page.setViewportSize({width:375,height:812});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath('trial-feedback-dark-375.png'),animations:'disabled'});
});
test('feedback validation explains missing ratings inline and focuses the first field without sending',async({page})=>{
  let posts=0;page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/api/testing/feedback'))posts++;});
  await page.goto('/testing/feedback');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'提交反馈',exact:true}).click();
  const ease=page.getByRole('combobox',{name:'操作是否容易理解',exact:true});await expect(ease).toBeFocused();await expect(ease).toHaveAttribute('aria-invalid','true');await expect(page.locator('#feedback-ease-error')).toContainText('选择 1 到 5 分');expect(posts).toBe(0);
  await ease.selectOption('4');await expect(ease).not.toHaveAttribute('aria-invalid','true');await page.getByRole('button',{name:'提交反馈',exact:true}).click();await expect(page.getByRole('combobox',{name:'整体视觉是否舒服',exact:true})).toBeFocused();expect(posts).toBe(0);
});
