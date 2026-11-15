import assert from 'node:assert/strict';
import { projectViewFixture, projectViewFlags } from '../../../server/project-view.test-fixture';
async function main(){
 const close:Array<()=>Promise<void>>=[];
 try{
  const env={...projectViewFlags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true'};
  assert.equal(Object.hasOwn(env,'WEB_PROJECTS_MULTI_SELECT_ENABLED'),false);
  const f=await projectViewFixture({after(fn){close.push(fn);}},env);f.repo.permissions.push=true;
  const r=await f.send('POST','/projects/4/custom-fields',{revision:0,name:'Omitted flag',type:'multi_select',options:['A']});assert.equal(r.statusCode,503,r.body);assert.equal(r.json().error.code,'PROJECT_MULTI_SELECT_DISABLED');assert.equal((await f.send('GET','/projects/4/custom-fields')).json().revision,0);
  console.log(JSON.stringify({scope:'SUPPLEMENTARY_UNIT_FIXTURE_NOT_NATIVE_OR_OAUTH',flagOmitted:true,status:503,code:'PROJECT_MULTI_SELECT_DISABLED',revision:0}));
 }finally{for(const fn of close.reverse())await fn();}
}main().catch(error=>{console.error(error);process.exitCode=1;});
