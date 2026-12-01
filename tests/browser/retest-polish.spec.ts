import { test, expect } from '@playwright/test';
import { appearance } from './ui-helpers';
async function login(page: import('@playwright/test').Page) {
  await page.goto('/'); await page.getByRole('button',{name:'进入示例工作台',exact:true}).click();
  await expect(page.locator('.doc-desk-columns > section:first-child li')).toHaveCount(4);
}
test('layout settings close outside and Escape; mode switch never moves',async({page})=>{
  await login(page);
  const switcher=page.getByRole('radiogroup',{name:'界面模式'}), before=await switcher.boundingBox();
  await page.getByRole('radio',{name:'代码协作',exact:true}).click();
  const after=await switcher.boundingBox(); expect(after?.x).toBe(before?.x); expect(after?.y).toBe(before?.y);
  await appearance(page,'dark');
  await page.locator('.workspace-options summary').click();
  await expect(page.locator('.workspace-options')).toHaveAttribute('open','');
  const layout = page.getByRole('region', { name: '工作区布局', exact: true });
  await expect(layout.getByRole('button', { name: '恢复默认布局', exact: true })).toBeVisible();
  expect(await layout.locator('p').evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(12);
  await page.keyboard.press('Escape'); await expect(page.locator('.workspace-options')).not.toHaveAttribute('open','');
  await page.locator('.workspace-options summary').click(); await page.getByRole('heading',{level:1}).click();
  await expect(page.locator('.workspace-options')).not.toHaveAttribute('open','');
  const grip=page.getByRole('separator',{name:'调整左侧导航宽度'});
  expect(await grip.evaluate(e=>getComputedStyle(e,'::before').backgroundImage)).toContain('gradient');
  await grip.hover(); expect(await grip.evaluate(e=>getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
});
test('next-step guide covers sidebar and traps background across dark and narrow viewport',async({page},info)=>{
  await login(page); await appearance(page,'dark'); await page.goto('/projects/new');
  await page.getByLabel('项目名称',{exact:true}).fill(`retest-modal-${Date.now()}`);
  await page.getByLabel('项目说明',{exact:true}).fill('弹窗遮罩测试说明');
  await page.getByRole('button',{name:'创建项目',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'项目已创建',exact:true})).toBeVisible();
  for(const width of [1440,375]){
    await page.setViewportSize({width,height:812});
    const overlay=page.locator('.next-step-overlay'), box=await overlay.boundingBox();
    expect(box?.x).toBe(0); expect(box?.y).toBe(0); expect(box?.width).toBe(width); expect(box?.height).toBe(812);
    expect(await page.locator('#root').evaluate(e=>(e as HTMLElement).inert)).toBe(true);
    expect(await page.evaluate(()=>!!document.elementFromPoint(5,100)?.closest('.next-step-overlay'))).toBe(true);
    await page.screenshot({path:info.outputPath(`guide-dark-${width}.png`),animations:'disabled'});
  }
  await page.keyboard.press('Escape'); await expect(page.locator('.next-step-overlay')).toHaveCount(0);
  expect(await page.locator('#root').evaluate(e=>(e as HTMLElement).inert)).toBe(false);
});
