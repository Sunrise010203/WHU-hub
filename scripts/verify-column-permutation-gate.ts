import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function prepareColumnPermutationFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const repo = await service.create(owner, { name: 'column-permutation', description: '', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const send = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const project = await send('/projects', 'POST', { title: 'Board', description: 'Preserved description', template_type: 'basic_kanban', card_type: 'text_only' }), p = '/projects/' + project.id, columns = await send(p + '/columns');
  const control = await send('/projects', 'POST', { title: 'Control', template_type: 'basic_kanban', card_type: 'text_only' }), cp = '/projects/' + control.id, controlColumns = await send(cp + '/columns');
  const issue = await send('/issues', 'POST', { title: 'Preserved Issue', body: 'SYNTHETIC-ISSUE-BODY' }); await send('/branches', 'POST', { new_branch_name: 'topic', old_branch_name: 'main' }); await send('/contents/fixture.txt', 'POST', { branch: 'topic', message: 'Synthetic fixture', content: Buffer.from('fixture\n').toString('base64') });
  const pull = await send('/pulls', 'POST', { title: 'Preserved PR', body: 'SYNTHETIC-PR-BODY', base: 'main', head: 'topic' }), alias = await send('/issues/' + pull.number);
  await send(p + '/columns/' + columns[0].id + '/issues/' + issue.id, 'POST'); await send(p + '/columns/' + columns[1].id + '/issues/' + alias.id, 'POST'); await send(cp + '/columns/' + controlColumns[0].id + '/issues/' + issue.id, 'POST');
  const preserved = async () => {
    const config = (r: any) => [r.id, r.title, r.description, r.state, r.template_type, r.card_type];
    const metadata = (rows: any[], sorting: boolean) => rows.map(r => [r.id, r.project_id, r.title, r.color ?? '', r.default, ...(sorting ? [r.sorting] : [])]).sort((a, b) => a[0] - b[0]);
    const discussion = (r: any) => [r.id, r.number, r.title, r.body, r.state, r.labels?.map((l: any) => l.id) ?? [], r.assignees?.map((u: any) => u.id) ?? [], r.milestone?.id ?? null];
    const cards = async (root: string, cols: any[]) => Promise.all(cols.map(async c => [c.id, (await send(root + '/columns/' + c.id + '/issues')).map(discussion)]));
    return { project: config(await send(p)), columns: metadata(await send(p + '/columns'), false), cards: await cards(p, columns), control: config(await send(cp)), controlColumns: metadata(await send(cp + '/columns'), true), controlCards: await cards(cp, controlColumns), issue: discussion(await send('/issues/' + issue.number)), pull: discussion(await send('/issues/' + pull.number)), refs: (await send('/git/refs')).map((r: any) => [r.ref, r.object.sha]) };
  };
  await service.setMember(owner, repo, member.user.login, 'write');
  return { repo, root, send, project, p, columns, preserved };
}

export async function verifyColumnPermutationGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const f = await prepareColumnPermutationFixture(adapter, service, owner, member);
  const patch = async (id: number, sorting: number) => { const r = await fetch(adapter.config.giteaUrl + f.root + f.p + '/columns/' + id, { method: 'PATCH', redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + member.accessToken, 'Content-Type': 'application/json', 'If-Match': '"wrong"' }, body: JSON.stringify({ sorting }) }); const body = await r.text(); return { status: r.status, data: body ? JSON.parse(body) : null }; };
  try {
    const before = await f.preserved(), ids = f.columns.map((c: any) => c.id).reverse(); observations.before = f.columns; observations.writes = [];
    assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, false);
    for (let i = 0; i < ids.length; i++) { const r = await patch(ids[i], i); assert.equal(r.status, 200); assert.equal(r.data.sorting, i); observations.writes.push(r); }
    const after = await f.send(f.p + '/columns'); assert.deepEqual(after.map((c: any) => c.id), ids); assert.deepEqual(after.map((c: any) => c.sorting), ids.map((_: number, i: number) => i)); assert.deepEqual(await f.preserved(), before); observations.after = after;
    checks.push('nonadmin writer applies complete explicit permutation using sorting0..n-1 despite wrong If-Match; metadata cards and refs preserved');
    for (const col of f.columns) assert.equal((await patch(col.id, col.sorting)).status, 200); assert.deepEqual((await f.send(f.p + '/columns')).map((c: any) => c.id), f.columns.map((c: any) => c.id));
    const target = f.columns.at(-1); assert.equal((await patch(target.id, -128)).status, 200); observations.failedSecond = await patch(2147483647, 1); assert.equal(observations.failedSecond.status, 404); assert.equal((await f.send(f.p + '/columns')).find((c: any) => c.id === target.id).sorting, -128); assert.equal((await patch(target.id, target.sorting)).status, 200); assert.deepEqual(await f.preserved(), before);
    checks.push('separate native PATCH calls are not a transaction: failing next request preserves applied prefix; fixture explicitly restores');
    await service.setMember(owner, f.repo, member.user.login, 'read'); observations.downgraded = await patch(target.id, 1); assert.equal(observations.downgraded.status, 403); await service.setMember(owner, f.repo, member.user.login, 'write'); await service.setMember(owner, f.repo, member.user.login, null); observations.revoked = await patch(target.id, 1); assert.equal(observations.revoked.status, 404); assert.deepEqual(await f.preserved(), before);
    checks.push('actual downgrade and revocation deny subsequent native sort writes; restored state and preservation independently checked'); completed = true;
    return `Column permutation native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'column-permutation-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
