import {test,expect} from '@playwright/test';
import {appearance,chooseOption} from './ui-helpers';

test.beforeEach(async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'进入示例工作台',exact:true}).click();
  await expect(page.locator('.display-mode-switch')).toBeVisible();
});

test('neutral selection preserves mode geometry and the refined vector mark in both themes',async({page},info)=>{
  const switcher=page.getByRole('radiogroup',{name:'界面模式'}),box=(await switcher.boundingBox())!;
  for(const theme of ['light','dark']){
    await appearance(page,theme);await page.getByRole('radio',{name:'代码协作',exact:true}).click();
    await expect.poll(()=>page.locator('.display-mode-switch [aria-checked="true"]').evaluate(el=>{
      const rgb=getComputedStyle(el).color.match(/\d+/g)!.map(Number);return rgb[2]>=rgb[1];
    })).toBe(true);
    expect((await switcher.boundingBox())!.x).toBe(box.x);
    await expect(page.locator('.sidebar .brand-mark .luojia-mark')).toBeVisible();
    await page.locator('.workspace-options summary').click();
    await page.screenshot({path:info.outputPath(`controls-${theme}.png`),animations:'disabled'});
    await page.keyboard.press('Escape');
    await page.getByRole('radio',{name:'文档协作',exact:true}).click();
  }
});

test('version menu supports keyboard cancellation, an honest empty tag state and branch selection',async({page})=>{
  await page.getByRole('radio',{name:'代码协作',exact:true}).click();
  await page.goto('/repo/1');
  // Wait for the browser's immutable-version canonicalization before focusing
  // a control; the initial unpinned repository surface is replaced on resolve.
  await expect(page).toHaveURL(/ref=[a-f0-9]{40}/);
  await expect(page.getByRole('button',{name:'源码',exact:true})).toBeVisible();
  const type=page.getByRole('combobox',{name:'版本类型',exact:true});
  await type.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('End');
  await expect(type).toBeFocused();await expect(type).toHaveText('分支');
  await page.keyboard.press('Escape');await expect(type).toHaveText('分支');
  await page.keyboard.press('End');await page.keyboard.press('Enter');await expect(type).toHaveText('标签');
  const tag=page.getByRole('combobox',{name:'选择标签',exact:true});await expect(tag).toBeDisabled();
  await expect(page.getByText('此页暂无标签',{exact:true})).toBeVisible();
  await type.focus();await page.keyboard.press('Home');await page.keyboard.press('Enter');
  await chooseOption(page,'选择分支','develop');await expect(page).toHaveURL(/branch=develop/);
});

test('select popover closes with a retained inert exit and can reopen immediately',async({page})=>{
  await page.clock.install();
  await page.getByRole('radio',{name:'代码协作',exact:true}).click();
  await page.goto('/repo/1');const type=page.getByRole('combobox',{name:'版本类型',exact:true});
  await type.click();await expect(type).toHaveAttribute('aria-expanded','true');
  // Freeze the exit timer so host load cannot erase the intermediate state.
  await page.clock.pauseAt((await page.evaluate(()=>Date.now()))+5000);
  await page.keyboard.press('Escape');await expect(type).toBeFocused();
  const panel=page.locator('.compact-select-panel');
  await expect(panel).toHaveAttribute('aria-hidden','true');expect(await panel.evaluate(el=>(el as HTMLElement).inert)).toBe(true);
  await type.press('Enter');await page.clock.resume();
  await expect(page.getByRole('listbox',{name:'版本类型',exact:true})).toBeVisible();
  await page.getByRole('heading',{level:1}).first().click();await expect(type).toHaveAttribute('aria-expanded','false');
});

test('mobile appearance choices stay on screen and preserve form data and mode',async({page},info)=>{
  await page.setViewportSize({width:375,height:812});await page.goto('/projects/new');
  const field=page.getByLabel('项目名称',{exact:true});await field.fill('preserve-this-name');
  await page.locator('.workspace-options summary').click();const picker=page.getByRole('combobox',{name:'外观',exact:true});
  await picker.click();const list=page.getByRole('listbox',{name:'外观',exact:true});
  const box=(await list.boundingBox())!;expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(375);
  await page.screenshot({path:info.outputPath('appearance-menu-375.png'),animations:'disabled'});
  await list.getByRole('option',{name:'深色',exact:true}).click();
  await expect(page.locator('.settings-panel')).toHaveAttribute('data-state','open');
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('preserve-this-name');
  await page.getByRole('radio',{name:'代码协作',exact:true}).click();await expect(field).toHaveValue('preserve-this-name');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('system reduced motion removes new transitions while selections remain operable',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('radio',{name:'代码协作',exact:true}).click();
  await page.goto('/repo/1');
  const type=page.getByRole('combobox',{name:'版本类型',exact:true});await type.click();
  const duration=await type.evaluate(el=>getComputedStyle(el).transitionDuration);expect(duration).toBe('0s');
  await page.keyboard.press('End');await page.keyboard.press('Enter');await expect(type).toHaveText('标签');
  await expect(page.locator('.compact-select-panel')).toHaveCount(0);
  expect(await page.locator('#main-content').evaluate(el=>el.getAnimations().length)).toBe(0);
});

test('sort menu remains above project cards during every painted entrance frame',async({page},info)=>{
  await page.getByRole('radio',{name:'代码协作',exact:true}).click();
  await page.goto('/projects');await expect(page.locator('.repository-card').first()).toBeVisible();
  const result=await page.evaluate(async()=>{
    const details=document.querySelector<HTMLDetailsElement>('.repository-search-options')!;
    details.open=false;await new Promise(resolve=>setTimeout(resolve,220));
    details.querySelector<HTMLElement>('summary')!.click();
    const samples:Array<{opacity:number;visible:boolean;above:boolean}>=[],start=performance.now();
    while(performance.now()-start<240){
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const menu=document.querySelector<HTMLElement>('.repository-search-menu')!,box=menu.getBoundingClientRect();
      const style=getComputedStyle(details,'::details-content');
      samples.push({opacity:parseFloat(style.opacity),visible:style.contentVisibility==='visible',above:!!document.elementFromPoint(box.left+50,box.top+120)?.closest('.repository-search-menu')});
    }
    return samples;
  });
  await info.attach('sort-entrance-frames.json',{body:JSON.stringify(result),contentType:'application/json'});
  expect(result.some(frame=>frame.opacity>0&&frame.opacity<1)).toBe(true);
  // The closed, zero-opacity frame has no painted menu to hit-test yet.
  const painted=result.filter(frame=>frame.opacity>0&&frame.visible);
  expect(painted.length).toBeGreaterThan(0);
  expect(painted.every(frame=>frame.above)).toBe(true);
  await page.getByRole('menuitemradio',{name:'最新创建',exact:true}).click();
  await expect(page).toHaveURL(/sort=created/);
});

test('desktop navigation closes with a transition while draft values survive',async({page})=>{
  await page.goto('/projects/new');await page.getByLabel('项目名称',{exact:true}).fill('keep-navigation-draft');
  const widths=await page.evaluate(async()=>{
    const main=document.querySelector<HTMLElement>('.main-shell')!,startX=main.getBoundingClientRect().left;
    document.querySelector<HTMLButtonElement>('[aria-label="收起全局导航"]')!.click();
    const values:number[]=[],start=performance.now();
    while(performance.now()-start<320){await new Promise(resolve=>requestAnimationFrame(resolve));values.push(main.getBoundingClientRect().left);}
    return{startX,values};
  });
  expect(widths.values.some(value=>value>1&&value<widths.startX-1)).toBe(true);
  await expect.poll(()=>page.locator('.main-shell').evaluate(el=>el.getBoundingClientRect().left)).toBe(0);
  await expect(page.locator('#global-navigation')).toBeHidden();
  await expect(page.getByLabel('项目名称',{exact:true})).toHaveValue('keep-navigation-draft');
  await page.getByRole('button',{name:'展开全局导航',exact:true}).click();
  await expect(page.locator('#global-navigation')).toBeVisible();
});
