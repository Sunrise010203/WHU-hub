import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyIssueMetadata(page: Page, portal: string, adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, password: string, work: string) {
  const checks: string[] = [], ids: Record<string, unknown> = {}; let completed = false;
  const browser = page.context().browser(); assert.ok(browser); const context = await browser.newContext();
  const native = (root: string, suffix: string, method = 'GET', body?: unknown) => adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  try {
    const reader = await context.newPage(); await reader.goto(portal + '/auth/login');
    await reader.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(member.user.login);
    await reader.getByLabel(/^(密码|Password)$/).fill(password); await reader.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const authorize = reader.getByRole('button', { name: /授权|Authorize/ }); await Promise.race([reader.waitForURL(portal + '/'), authorize.waitFor()]); if (new URL(reader.url()).origin !== portal) await authorize.click(); await reader.waitForURL(portal + '/');
    const ownerMe = await (await page.request.get(portal + '/api/portal/v1/me')).json(), memberMe = await (await reader.request.get(portal + '/api/portal/v1/me')).json(); assert.equal(ownerMe.user.id, owner.user.id); assert.equal(memberMe.user.id, member.user.id);
    const repo = await service.create(owner, { name: 'isolated-oauth-metadata', description: 'Disposable real OAuth metadata', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`, url = `${portal}/api/portal/v1/repos/${repo.id}`;
    const call = async (actor: Page, method: string, suffix: string, data?: unknown, status = 200) => {
      const me = actor === page ? ownerMe : memberMe;
      const r = await actor.request.fetch(url + suffix, { method, headers: { Origin: portal, 'X-CSRF-Token': me.csrfToken }, ...(data === undefined ? {} : { data }) }); assert.equal(r.status(), status, `${method} ${suffix}: ${await r.text()}`); return r.json();
    };
    const anonymous = await browser.newContext(); try { assert.equal((await anonymous.request.get(url + '/labels')).status(), 401); } finally { await anonymous.close(); }
    await service.setMember(owner, repo, member.user.login, 'read');
    const issue = await call(reader, 'POST', '/issues', { title: 'Metadata author fixture', body: 'Disposable metadata fixture' }), n = issue.number, p = `/issues/${n}`;
    ids.repoId = repo.id; ids.number = n;
    const one = await call(page, 'POST', '/labels', { name: 'triage', color: 'AABBCC', description: 'PRIVATE-METADATA-SENTINEL' }, 201), two = await call(page, 'POST', '/labels', { name: 'unrelated', color: '00aabb' }, 201);
    assert.equal(one.color, 'aabbcc');
    assert.equal((await call(reader, 'GET', '/labels')).items.length, 2); assert.deepEqual(await call(page, 'GET', p + '/labels'), { items: [], complete: true });
    await call(page, 'POST', p + '/labels', { labelId: one.id }); await call(page, 'POST', p + '/labels', { labelId: two.id }); await call(page, 'POST', p + '/labels', { labelId: two.id });
    await call(page, 'DELETE', p + '/labels/' + one.id); assert.deepEqual((await call(page, 'GET', p + '/labels')).items.map((r: any) => r.id), [two.id]);
    ids.labelIds = [one.id, two.id]; checks.push('five label endpoints: real OAuth, read-only reads, bounded empty/full snapshot and incremental/idempotent operations preserve other labels');

    const deniedWrites: Array<[string, string, unknown?]> = [['POST', '/labels', { name: 'denied', color: '00aabb' }], ['POST', p + '/labels', { labelId: one.id }], ['DELETE', p + '/labels/' + two.id], ['POST', p + '/assignees', { userId: member.user.id }], ['DELETE', p + '/assignees/' + owner.user.id], ['POST', '/milestones', { title: 'denied' }], ['PUT', p + '/milestone', { milestoneId: null }]];
    for (const [method, suffix, body] of deniedWrites) await call(reader, method, suffix, body, 403);
    checks.push('read-only Issue author cannot write labels, assignees or milestones; authorship does not elevate portal permissions');
    await service.setMember(owner, repo, member.user.login, 'write');
    const eligible = await call(page, 'GET', '/assignees'); assert.equal(eligible.complete, true); assert.ok(eligible.items.some((r: any) => r.id === member.user.id));
    assert.deepEqual(await call(page, 'GET', p + '/assignees'), { items: [], complete: true });
    await call(page, 'POST', p + '/assignees', { userId: owner.user.id }); await call(reader, 'POST', p + '/assignees', { userId: member.user.id }); await call(page, 'DELETE', p + '/assignees/' + member.user.id); await call(page, 'DELETE', p + '/assignees/' + member.user.id);
    assert.deepEqual((await call(page, 'GET', p + '/assignees')).items.map((r: any) => r.id), [owner.user.id]);
    checks.push('four assignee endpoints: stable IDs, actual eligible snapshot, single-user add/remove and repeated removal preserve another user');
    assert.deepEqual((await call(page, 'GET', '/milestones')).items, []);
    const first = await call(page, 'POST', '/milestones', { title: 'Release one', description: 'fixture' }, 201), second = await call(page, 'POST', '/milestones', { title: 'Release two' }, 201);
    assert.equal((await call(page, 'PATCH', '/milestones/' + first.id, { state: 'closed' })).state, 'closed');
    await call(reader, 'PATCH', '/milestones/' + first.id, { state: 'closed' }, 200);
    assert.equal((await call(page, 'GET', p + '/milestone')).milestone, null); await call(reader, 'PUT', p + '/milestone', { milestoneId: first.id });
    assert.equal((await call(page, 'GET', p + '/milestone')).milestone.id, first.id); await call(page, 'PUT', p + '/milestone', { milestoneId: null }); assert.equal((await call(page, 'GET', p + '/milestone')).milestone, null);
    ids.milestoneIds = [first.id, second.id]; checks.push('five milestone endpoints: create/list/close, closed assignment and explicit clear through real OAuth');

    const other = await service.create(owner, { name: 'isolated-oauth-metadata-other', description: '', visibility: 'private' }), otherRoot = `/api/v1/repos/${other.owner}/${other.name}`;
    const foreignLabel = (await native(otherRoot, '/labels', 'POST', { name: 'foreign', color: '00aabb' })).data, foreignMilestone = (await native(otherRoot, '/milestones', 'POST', { title: 'foreign' })).data;
    await call(page, 'POST', p + '/labels', { labelId: foreignLabel.id }, 404); await call(page, 'PUT', p + '/milestone', { milestoneId: foreignMilestone.id }, 404);
    const advanced = (await native(root, '/labels', 'POST', { name: 'scope/advanced', color: '00aabb', exclusive: true })).data; await call(page, 'POST', p + '/labels', { labelId: advanced.id }, 422);
    assert.equal((await call(page, 'GET', '/labels')).items.find((r: any) => r.id === advanced.id).exclusive, true);
    await native(root, '/branches', 'POST', { new_branch_name: 'metadata-pr', old_branch_name: 'main' }); await native(root, '/contents/metadata.txt', 'POST', { branch: 'metadata-pr', message: 'Disposable metadata PR', content: Buffer.from('fixture\n').toString('base64') });
    const pr = await service.open(owner, repo, 'pulls', { title: 'Metadata PR fixture', body: '', base: 'main', head: 'metadata-pr' });
    for (const suffix of ['labels', 'assignees', 'milestone']) await call(page, 'GET', `/issues/${pr.number}/${suffix}`, undefined, 404);
    await call(page, 'POST', `/issues/${pr.number}/labels`, { labelId: one.id }, 404); await call(page, 'POST', `/issues/${pr.number}/assignees`, { userId: owner.user.id }, 404); await call(page, 'PUT', `/issues/${pr.number}/milestone`, { milestoneId: first.id }, 404);
    await call(page, 'GET', p + '/labels?page=1', undefined, 400); await call(page, 'POST', '/labels', { name: 'x', color: 'abc' }, 400);
    for (const suffix of ['/labels', p + '/assignees', p + '/milestone']) {
      const r = await page.request.fetch(url + suffix, { method: suffix.endsWith('/milestone') ? 'PUT' : 'POST', data: {} }); assert.equal(r.status(), 403);
    }
    checks.push('cross-repository IDs, advanced labels, PR aliases, unsupported pagination and missing CSRF are rejected without unrelated metadata changes');

    for (let i = 0; i < 18; i++) { await call(i === 0 ? reader : page, 'POST', '/labels', { name: `page-label-${i}`, color: '00aabb' }, 201); await call(i === 0 ? reader : page, 'POST', '/milestones', { title: `page-milestone-${i}` }, 201); }
    const labelPage1 = await call(page, 'GET', '/labels?page=1'), labelPage2 = await call(page, 'GET', '/labels?page=2'); assert.equal(labelPage1.items.length, 20); assert.equal(labelPage2.items.length, 1); assert.equal(labelPage1.hasMore, true); assert.equal(labelPage2.hasMore, false);
    await call(page, 'POST', '/milestones', { title: 'page-milestone-last' }, 201);
    const m1 = await call(page, 'GET', '/milestones?state=all&page=1'), m2 = await call(page, 'GET', '/milestones?state=all&page=2'); assert.equal(m1.items.length, 20); assert.equal(m2.items.length, 1); assert.equal(new Set([...m1.items, ...m2.items].map((r: any) => r.id)).size, 21);
    checks.push('native repository label and milestone pagination crosses the 20-row boundary without dropped IDs or fabricated snapshot pagination');
    for (const suffix of ['/labels', p + '/labels', '/assignees', p + '/assignees', '/milestones', p + '/milestone']) for (const method of ['GET', 'HEAD']) {
      const invalid = await reader.request.fetch(url + suffix, { method, headers: { 'Content-Type': 'application/json' }, data: { unexpected: true } });
      assert.equal(invalid.status(), 400, `${method} ${suffix}: ${await invalid.text()}`);
      assert.equal(invalid.headers()['cache-control'], 'no-store, private');
      if (method === 'GET') assert.equal((await invalid.json()).error.code, 'INVALID_ISSUE_METADATA');
      else assert.equal(await invalid.text(), '');
      const valid = await reader.request.fetch(url + suffix, { method }); assert.equal(valid.status(), 200, `${method} ${suffix}`);
    }
    checks.push('all six metadata reads reject GET/HEAD bodies through real OAuth, while ordinary bodyless requests remain usable');
    const legacy = await call(reader, 'GET', p);
    for (const key of ['number', 'title', 'body', 'state', 'author'] as const) assert.deepEqual(legacy[key], issue[key]);
    assert.deepEqual(Object.keys(legacy).sort(), ['number', 'title', 'body', 'state', 'author', 'createdAt', 'updatedAt'].sort());
    await reader.goto(`${portal}/repo/${repo.id}/issues/${n}`);
    await reader.getByRole('heading', { name: `${issue.title} #${n}`, exact: true }).waitFor();
    await reader.locator('.collab-card').getByText(issue.body, { exact: true }).waitFor();
    await reader.screenshot({ path: path.join(work, 'oauth-issue-metadata-a-workspace.png'), fullPage: true });
    checks.push('A merged workspace renders the same Issue title/body after metadata writes; legacy Discussion shape and author/state remain unchanged');
    const beforeArchive = (await native(root, p)).data; assert.deepEqual(beforeArchive.labels.map((r: any) => r.id), [two.id]); assert.deepEqual(beforeArchive.assignees.map((r: any) => r.id), [owner.user.id]); assert.equal(beforeArchive.milestone, null); assert.equal(beforeArchive.title, issue.title); assert.equal(beforeArchive.body, issue.body);
    await native(root, '', 'PATCH', { archived: true });
    for (const [method, suffix, body] of [...deniedWrites, ['PATCH', '/milestones/' + second.id, { state: 'closed' }]] as Array<[string, string, unknown?]>) await call(page, method, suffix, body, 409);
    assert.deepEqual((await native(root, p)).data.labels, beforeArchive.labels); checks.push('all eight mutations reject archived repositories, including native-permitted label creation; prior metadata remains intact');
    await service.setMember(owner, repo, member.user.login, null);
    for (const suffix of ['/labels', '/assignees', '/milestones', p + '/labels', p + '/assignees', p + '/milestone']) {
      const r = await reader.request.get(url + suffix); assert.equal(r.status(), 404); assert.ok(!(await r.text()).includes('PRIVATE-METADATA-SENTINEL'));
    }
    checks.push('revoking a formerly writable OAuth member suppresses every next metadata read and all private label content');
    completed = true; return `B issue metadata: ${checks.length} real OAuth groups covering all 14 endpoints`;
  } finally {
    await context.close(); writeFileSync(path.join(work, 'portal-issue-metadata-report.json'), JSON.stringify({ completed, realOAuth: true, realGitea: true, checks, ids, modules: ['labels', 'assignees', 'milestones'], productionEnabled: false, frontendImplemented: false, modelOrRunnerUsed: false }, null, 2));
  }
}
