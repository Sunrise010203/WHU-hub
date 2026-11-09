// Real local Gitea only. All test writes target NEW dedicated repos/org.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {root,portal,credentials,nativeApi} from './a04-local-common.mjs';
const out=path.join(root,'.runtime/discovery-20261108'),local=credentials(),stamp=Date.now(),prefix=`discovery-${stamp}`;
const browser=await chromium.launch({channel:'msedge',headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),checks=[],errors=[];
const report={localOnly:true,checks,sharedPush:false,onlineDeployment:false,fixtures:[]};page.on('pageerror',e=>errors.push(e.message));
const pass=message=>{checks.push(message);console.log('PASS '+message);};
const read=async url=>{const r=await page.request.get(portal+'/api/portal/v1'+url);assert.equal(r.status(),200);return r.json();};
const shot=async name=>page.screenshot({path:path.join(out,name+'.png'),fullPage:true,animations:'disabled'});
try{
 assert.equal((await(await fetch(portal+'/local-a04/health')).json()).profile,'A04_LOCAL_REAL');
 const originals=await Promise.all([2,3,8,9].map(async id=>{const r=await nativeApi(`/repositories/${id}`,local.users.lin);return{id,name:r.name,sha:(await nativeApi(`/repos/lin/${r.name}/branches/main`,local.users.lin)).commit.id};}));
 await page.goto(portal);await page.getByRole('link',{name:'登录代码平台',exact:true}).click();await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(local.users.lin.login);await page.getByLabel(/^(密码|Password)$/).fill(local.users.lin.password);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();await page.waitForURL(u=>u.href===portal+'/'||u.pathname==='/login/oauth/authorize');if(page.url()!==portal+'/')await page.getByRole('button',{name:/授权|Authorize/}).click();await page.waitForURL(portal+'/');
 const before=await read('/discovery/leaderboard');assert.equal(before.limited,false);
 const totals=Object.fromEntries(before.items.map(p=>[p.login,p.totalStars]));
 const make=async(who,name,privateRepo=false,org)=>{const r=await nativeApi(org?`/orgs/${org}/repos`:'/user/repos',who,'POST',{name,private:privateRepo,auto_init:true,default_branch:'main',description:'仅本机搜索与排行榜验收样例'});report.fixtures.push({id:r.id,name:r.name,owner:r.owner.login,private:privateRepo});fs.writeFileSync(path.join(out,'real-fixtures.json'),JSON.stringify(report.fixtures,null,2));return r;};
 const a=await make(local.users.lin,prefix+'-lin-a'),b=await make(local.users.lin,prefix+'-lin-b'),c=await make(local.users.zhou,prefix+'-zhou'),secret=await make(local.users.lin,prefix+'-private',true);
 const orgName=`discovery-lab-${stamp}`;await nativeApi('/orgs',local.users.lin,'POST',{username:orgName,full_name:'本机排行榜排除组织',visibility:'public'});const org=await make(local.users.lin,prefix+'-org',false,orgName);
 const star=(user,repo)=>nativeApi(`/user/starred/${repo.owner.login}/${repo.name}`,user,'PUT');
 await star(local.users.zhou,a);await star(local.users.chen,a);await star(local.users.zhou,b);await star(local.users.lin,c);await star(local.users.zhou,org);await star(local.users.chen,org);
 for(const user of [local.users.zhou,local.users.chen]){await nativeApi(`/repos/lin/${secret.name}/collaborators/${user.login}`,local.users.lin,'PUT',{permission:'read'});await star(user,secret);}
 const result=await read('/discovery/leaderboard'),lin=result.items.find(p=>p.login==='lin'),zhou=result.items.find(p=>p.login==='zhou');
 assert.equal(result.limited,false);assert.equal(lin.totalStars,(totals.lin||0)+3);assert.equal(zhou.totalStars,(totals.zhou||0)+1);assert.ok(!JSON.stringify(result).includes(secret.name));assert.ok(!result.items.some(p=>p.login===orgName));
 pass('Real native Stars sum across each person\'s public repositories; starred private repo and organisation repo never enter the leaderboard');
 const fav=await read(`/repos?scope=mine&query=${stamp}&filter=starred&sort=stars&page=1&limit=12`);assert.ok(fav.items.some(r=>r.id===c.id));assert.ok(!fav.items.some(r=>r.id===a.id));
 pass('My favourites reads actual Gitea starring and includes a public project outside my memberships');
 const owned=await read(`/repos?scope=campus&query=${stamp}&filter=owned&sort=stars&page=1&limit=1`);assert.equal(owned.items[0].id,a.id);assert.equal(owned.total,2);
 const second=await read(`/repos?scope=campus&query=${stamp}&filter=owned&sort=stars&page=2&limit=1`);assert.equal(second.items[0].id,b.id);
 pass('Actual upstream Stars/owner filters are applied before pagination, and campus scope excludes private projects');
 await page.goto(portal+'/leaderboard');await expect(page.getByRole('heading',{name:'Star 排行',exact:true})).toBeVisible();await expect(page.locator('.ranking-total').first()).toBeVisible();await page.getByRole('button',{name:/展开 lin 的项目/}).click();await expect(page.getByRole('link',{name:new RegExp(a.name)})).toBeVisible();await shot('real-leaderboard-1440');
 await page.getByRole('searchbox',{name:'搜索排行榜用户'}).fill('zhou');await expect(page.locator('.ranking-number')).toHaveCount(1);assert.equal(await page.locator('.ranking-number').innerText(),String(zhou.rank));await page.getByRole('searchbox',{name:'搜索排行榜用户'}).fill('');await expect(page.locator('.ranking-total')).toHaveCount(result.items.length);
 await page.setViewportSize({width:375,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await shot('real-leaderboard-375');
 await page.locator('.workspace-options summary').click();await page.getByLabel('外观',{exact:true}).selectOption('dark');await page.keyboard.press('Escape');await shot('real-leaderboard-dark-375');
 await page.setViewportSize({width:1440,height:1000});await page.getByRole('radio',{name:'专业 Git',exact:true}).click();await shot('real-leaderboard-dark-1440');
 await page.locator('.workspace-options summary').click();await page.getByLabel('外观',{exact:true}).selectOption('light');await page.keyboard.press('Escape');await page.goto(portal+'/explore');await page.getByRole('searchbox',{name:'搜索项目名称'}).fill(stamp.toString());await expect(page.locator('.repository-card')).toHaveCount(4);const menu=page.locator('.repository-search-options');await menu.locator('summary').click();await shot('real-search-menu-1440');await page.getByRole('menuitemradio',{name:'Star 最多',exact:true}).click();await menu.locator('summary').click();await page.getByRole('menuitemradio',{name:'我创建的',exact:true}).click();await expect(page.locator('.repository-card')).toHaveCount(2);await shot('real-search-results-1440');
 await page.setViewportSize({width:375,height:844});await menu.locator('summary').click();await shot('real-search-menu-375');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.keyboard.press('Escape');
 // Turning a formerly ranked repo private must remove its entire Star contribution.
 await nativeApi(`/repos/lin/${b.name}`,local.users.lin,'PATCH',{private:true});const changed=await read('/discovery/leaderboard');assert.equal(changed.items.find(p=>p.login==='lin').totalStars,(totals.lin||0)+2);assert.ok(!JSON.stringify(changed).includes(b.name));await nativeApi(`/repos/lin/${b.name}`,local.users.lin,'PATCH',{private:false});
 pass('Changing a real public repo to private removes its Stars and name from the next ranking response');
 const anonymous=await browser.newContext();assert.equal((await anonymous.request.get(portal+'/api/portal/v1/discovery/leaderboard')).status(),401);await anonymous.close();
 for(const original of originals)assert.equal((await nativeApi(`/repos/lin/${original.name}/branches/main`,local.users.lin)).commit.id,original.sha);
 assert.deepEqual(errors,[]);report.originalRepositoriesPreserved=originals;report.ranking=result;report.passed=true;pass('Anonymous access blocked; prior upload/PR/conflict main commits unchanged; real browser UI has no runtime errors');
}catch(error){report.passed=false;report.error=error.message;await page.screenshot({path:path.join(out,'real-failure.png'),fullPage:true}).catch(()=>{});throw error;}
finally{fs.writeFileSync(path.join(out,'real-report.json'),JSON.stringify(report,null,2));await browser.close();}
