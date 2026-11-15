import assert from 'node:assert/strict';
import { projectMembershipFixture } from '../../../server/project-membership.test-fixture';
const closes:Array<()=>Promise<void>>=[];
const f=await projectMembershipFixture({after(fn){closes.push(fn);}}, {WEB_PROJECTS_ROADMAP_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true'});
try {
  const writer=await f.send('POST','/projects/4/roadmap',{});
  assert.equal(writer.statusCode,404,writer.body);
  assert.equal(f.writes().length,0);
  console.log(JSON.stringify({validCsrfPostStatus:writer.statusCode,noNativeWrites:true,scope:'Supplemental HTTP method smoke, not an additional capability or independent full-suite count'}));
} finally {for(const close of closes)await close();}
