import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareProjectsFixture } from './verify-projects-read-gate';
import { projectFilterRefs } from './verify-project-board-filter-gate';

export async function verifyProjectMembershipGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const get = async (url: string) => (await adapter.request<any>(url, member)).data;
  try {
    const f = await prepareProjectsFixture(adapter, service, owner, member), refs = await projectFilterRefs(f), schema = (await adapter.request<any>('/swagger.v1.json', owner)).data;
    observations.api = Object.fromEntries(Object.entries(schema.paths).filter(([p]) => p.startsWith('/repos/{owner}/{repo}/projects')));
    observations.issueParameters = schema.paths['/repos/{owner}/{repo}/issues'].get.parameters.map((p: any) => ({ name: p.name, in: p.in }));
    assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false);
    observations.placedPages = []; for (let page = 1; page <= 3; page++) observations.placedPages.push(await get(f.root + '/issues?type=all&state=all&limit=20&page=' + page));
    assert.deepEqual(observations.placedPages.map((r: any[]) => r.length), [20, 2, 0]);
    const all = observations.placedPages.flat(); assert.ok(all.some((r: any) => r.number === f.pull.number && r.pull_request !== null));
    assert.ok(all.every((r: any) => Array.isArray(r.projects) && r.projects.some((p: any) => p.id === f.project.id)));
    checks.push('ordinary read all-state all-type repository directory enumerates placed Issue PR members with explicit projects and20/2/0 empty termination');
    const project = await f.send('/projects', 'POST', { title: 'No template members', template_type: 'none', card_type: 'text_only' });
    const issue = await f.send('/issues', 'POST', { title: 'Membership-only issue', body: 'NATIVE-MEMBERSHIP-BODY', projects: [project.id] });
    const alias = await get(f.root + '/issues/' + issue.number), columns = await get(f.root + '/projects/' + project.id + '/columns');
    assert.ok(alias.projects.some((p: any) => p.id === project.id));
    const placed = []; for (const col of columns) placed.push({ column: col, cards: await get(f.root + '/projects/' + project.id + '/columns/' + col.id + '/issues?limit=50') });
    observations.noTemplate = { project, alias, columns: placed, unassigned: !placed.some(v => v.cards.some((r: any) => r.id === issue.id)) };
    observations.issueDirectoryMember = (await get(f.root + '/issues?type=all&state=all&limit=50')).find((r: any) => r.id === issue.id);
    assert.ok(observations.issueDirectoryMember.projects.some((p: any) => p.id === project.id));
    checks.push('Issue projects option persists native membership and repository directory reflects no-template member independently of actual column placement');
    const before = await get(f.root + '/issues/' + f.issues[0].number);
    await f.send('/issues/' + f.issues[0].number, 'PATCH', { projects: [f.project.id, project.id] });
    const after = await get(f.root + '/issues/' + f.issues[0].number); assert.deepEqual(after.projects.map((p: any) => p.id).sort((a: number, b: number) => a - b), [f.project.id, project.id].sort((a, b) => a - b));
    assert.equal(after.body, before.body); const originalCards = await get(f.root + '/projects/' + f.project.id + '/columns/' + f.columns[0].id + '/issues?limit=50'); assert.ok(originalCards.some((r: any) => r.id === before.id));
    observations.addedSecondMembership = { before, after };
    try { observations.zeroColumn = { status: 200, data: await get(f.root + '/projects/' + project.id + '/columns/0/issues?limit=50') }; } catch (e: any) { observations.zeroColumn = { status: e.status }; assert.equal(e.status, 404); }
    try { const r = await adapter.request<any>(f.root + '/projects/' + project.id + '/issues/' + issue.id + '/move', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ column_id: 0 }) }); observations.moveToZero = { status: r.status }; } catch (e: any) { observations.moveToZero = { status: e.status }; assert.ok([400, 404, 422].includes(e.status)); }
    const current = await get(f.root + '/issues/' + issue.number), currentColumns = await get(f.root + '/projects/' + project.id + '/columns');
    const now = []; for (const col of currentColumns) now.push(...await get(f.root + '/projects/' + project.id + '/columns/' + col.id + '/issues?limit=50'));
    observations.afterZeroAttempt = { projects: current.projects, placedIds: now.map((r: any) => r.id), unassignedMember: current.projects.some((p: any) => p.id === project.id) && !now.some((r: any) => r.id === issue.id) };
    checks.push('explicit projects update preserves other native relationship and content; zero-column and move-zero results recorded without assuming support');
    await f.send('', 'PATCH', { has_pull_requests: false }); observations.pullDisabled = (await get(f.root + '/issues?type=all&state=all&limit=50')).map((r: any) => r.number); await f.send('', 'PATCH', { has_pull_requests: true });
    await service.setMember(owner, f.repo, member.user.login, null); await assert.rejects(get(f.root + '/issues?type=all&state=all&limit=20'), (e: any) => e.status === 404);
    assert.deepEqual(await projectFilterRefs(f), refs); observations.refsPreserved = true; observations.revokedStatus = 404;
    checks.push('actual membership revoke denies complete repository directory and native fixture changes preserve Git refs'); completed = true;
    return `Project membership native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'project-membership-native.json'), JSON.stringify({ completed, checks, observations, realOAuth: false, scope: 'NATIVE_ONLY_NOT_PRODUCT_ACCEPTANCE' }, null, 2)); }
}
