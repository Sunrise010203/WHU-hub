import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';

export async function prepareIssueSearchFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const repos: Repository[] = [];
  for (const name of ['search-alpha', 'search-beta', 'search-hidden']) {
    const repo = await service.create(owner, { name, description: '', visibility: 'private' }); repos.push(repo);
    if (name !== 'search-hidden') await service.setMember(owner, repo, member.user.login, 'read');
  }
  const send = async (index: number, suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(`/api/v1/repos/${repos[index].owner}/${repos[index].name}` + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const issues = []; for (let n = 0; n < 21; n++) issues.push(await send(n % 2, '/issues', 'POST', { title: 'needle-work item ' + n, body: 'PRIVATE-BODY-' + n }));
  const closed = await send(0, '/issues', 'POST', { title: 'needle-work closed', body: 'PRIVATE-CLOSED' }); await send(0, '/issues/' + closed.number, 'PATCH', { state: 'closed' });
  await send(2, '/issues', 'POST', { title: 'needle-work hidden', body: 'PRIVATE-HIDDEN' });
  await send(0, '/branches', 'POST', { new_branch_name: 'topic', old_branch_name: 'main' }); await send(0, '/contents/fixture.txt', 'POST', { branch: 'topic', message: 'Fixture', content: Buffer.from('fixture\n').toString('base64') }); await send(0, '/pulls', 'POST', { title: 'needle-work PR excluded', body: 'PRIVATE-PR', base: 'main', head: 'topic' });
  return { repos, issues, closed, send };
}
export async function verifyIssueSearchGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const get = async (suffix: string, actor = member) => { const r = await fetch(adapter.config.giteaUrl + '/api/v1' + suffix, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken } }); const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null, total: r.headers.get('x-total-count') }; };
  const search = (state = 'open', page = 1, actor = member) => get(`/repos/issues/search?q=needle-work&type=issues&state=${state}&page=${page}&limit=20`, actor);
  try {
    const spec = await adapter.request<any>('/swagger.v1.json', owner); observations.schema = spec.data.paths['/repos/issues/search']; assert.ok(observations.schema);
    const f = await prepareIssueSearchFixture(adapter, service, owner, member);
    observations.pages = [await search(), await search('open', 2), await search('open', 3)];
    assert.deepEqual(observations.pages.map((p: any) => p.status), [200, 200, 200]); assert.deepEqual(observations.pages.map((p: any) => p.data.length), [20, 1, 0]);
    const hits = observations.pages.flatMap((p: any) => p.data); assert.deepEqual(hits.map((r: any) => r.id).sort((a: number,b: number)=>a-b), f.issues.map(r=>r.id).sort((a,b)=>a-b)); assert.ok(hits.every((r: any)=>!r.pull_request && f.repos.slice(0,2).some(p=>p.id===r.repository.id)));
    checks.push('ordinary Issue search spans two readable private repositories with21 hits and20/1/0 windows, excluding PR and hidden repository');
    observations.closed = await search('closed'); observations.all = [await search('all'), await search('all',2)]; assert.equal(observations.closed.data.length,1); assert.equal(observations.closed.data[0].id,f.closed.id); assert.equal(observations.all.flatMap((p:any)=>p.data).length,22);
    observations.owner = [await search('open',1,owner),await search('open',2,owner)]; assert.equal(observations.owner.flatMap((p:any)=>p.data).length,22); observations.none = await get('/repos/issues/search?q=definitely-no-hit&type=issues&state=open&page=1&limit=20'); assert.deepEqual(observations.none.data,[]);
    checks.push('query/state and actor-specific access are native, not fake repository-list filtering');
    await f.send(0,'','PATCH',{archived:true}); observations.archived = await search(); assert.equal(observations.archived.status,200); await f.send(0,'','PATCH',{archived:false});
    await f.send(0,'','PATCH',{has_issues:false}); observations.disabled = await search(); assert.ok(observations.disabled.data.some((r:any)=>r.repository.id===f.repos[0].id)); observations.disabledDetail = await get(`/repos/${f.repos[0].owner}/${f.repos[0].name}/issues/${f.issues[0].number}`); assert.equal(observations.disabledDetail.status,404); await f.send(0,'','PATCH',{has_issues:true});
    observations.beforeRevocation = await get(`/repositories/${f.repos[0].id}`); assert.equal(observations.beforeRevocation.status,200); await f.send(0,'/collaborators/'+member.user.login,'DELETE'); observations.revokedRepo = await get(`/repositories/${f.repos[0].id}`); assert.equal(observations.revokedRepo.status,404); observations.revokedSearch = await search(); assert.ok(observations.revokedSearch.data.every((r:any)=>r.repository.id!==f.repos[0].id));
    checks.push('archive and disabled-unit behavior observed separately, current private repository membership revocation hides all its search hits'); completed=true;
    return `Issue search native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work,'issue-search-native.json'),JSON.stringify({completed,checks,observations,scope:'NATIVE_ONLY',realOAuth:false},null,2)); }
}
