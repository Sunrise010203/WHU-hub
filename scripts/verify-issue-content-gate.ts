// Disposable native observations only; not portal/OAuth acceptance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyIssueContentGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, reader: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const repo = await service.create(owner, { name: 'issue-milestone-native', description: '', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const request = async (url: string, method = 'GET', body?: unknown, actor = owner, headers = {}) => {
    const r = await fetch(adapter.config.giteaUrl + url, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const value = await r.text(); return { status: r.status, data: value ? JSON.parse(value) : null };
  };
  const send = (p: string, method = 'GET', body?: unknown, actor = owner, headers = {}) => request(root + p, method, body, actor, headers);
  const ok = async (p: string, method = 'GET', body?: unknown, actor = owner) => { const r = await send(p, method, body, actor); assert.ok(r.status >= 200 && r.status < 300, `${method} ${p}: ${r.status}`); return r.data; };
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('PASS Issue/milestone native: ' + name); };
  const refs = async () => (await ok('/git/refs')).map((r: any) => [r.ref, r.object.type, r.object.sha]).sort();
  try {
    observations.version = (await request('/api/v1/version')).data.version;
    await service.setMember(owner, repo, member.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    const issue = await ok('/issues', 'POST', { title: 'Original issue', body: 'Original\nbody' }, member);
    await ok('/branches', 'POST', { new_branch_name: 'topic', old_branch_name: 'main' });
    await ok('/contents/fixture.txt', 'POST', { branch: 'topic', message: 'Synthetic diff', content: Buffer.from('fixture\n').toString('base64') });
    const pr = await ok('/pulls', 'POST', { title: 'Original PR', body: 'PR body', base: 'main', head: 'topic' }, member);
    const milestone = await ok('/milestones', 'POST', { title: 'Original milestone', description: 'Original', due_on: '2026-12-01T00:00:00Z' });
    await step('milestone dates normalize to native calendar day; explicit null and zero-time clearing are observed', async () => {
      const changed = await send('/milestones/' + milestone.id, 'PATCH', { title: 'Writer milestone', description: 'Line one\nLine two', due_on: '2026-12-02T12:00:00Z' }, member); assert.equal(changed.status, 200); observations.deadlineNormalized = changed.data.due_on; assert.match(changed.data.due_on, /^2026-12-02T23:59:59(?:Z|[+-]\d{2}:\d{2})$/);
      const nullResult = await ok('/milestones/' + milestone.id, 'PATCH', { due_on: null }, member);
      observations.nullDateClears = nullResult.due_on === null; assert.equal(nullResult.due_on, null);
      const cleared = await ok('/milestones/' + milestone.id, 'PATCH', { due_on: '0001-01-01T00:00:00Z' }, member); observations.clearSentinel = { dueOn: cleared.due_on }; assert.equal(cleared.due_on, null);
      await ok('/milestones/' + milestone.id, 'PATCH', { state: 'closed' });
      const midnight = await ok('/milestones/' + milestone.id, 'PATCH', { due_on: '2026-12-03T00:00:00Z', description: 'Closed milestone edit' }, member); assert.equal(midnight.state, 'closed'); assert.ok(midnight.due_on.startsWith('2026-12-03T')); observations.midnightInput = midnight.due_on;
      const conditional = await send('/milestones/' + milestone.id, 'PATCH', { title: 'Wrong If-Match accepted' }, member, { 'If-Match': '"wrong"' }); assert.equal(conditional.status, 200); assert.equal(conditional.data.title, 'Wrong If-Match accepted'); observations.milestoneCAS = false;
      assert.equal((await send('/milestones/' + milestone.id, 'PATCH', { title: 'Denied' }, reader)).status, 403);
    });
    const label = await ok('/labels', 'POST', { name: 'keep', color: '112233' });
    for (const row of [issue, pr]) { await ok(`/issues/${row.number}`, 'PATCH', { milestone: milestone.id, assignees: [owner.user.login] }); await ok(`/issues/${row.number}/labels`, 'POST', { labels: [label.id] }); }
    const invariant = (r: any) => ({ number: r.number, author: r.user.id, state: r.state, labels: r.labels.map((l: any) => l.id), assignees: r.assignees.map((u: any) => u.id), milestone: r.milestone?.id ?? null, ...(r.head ? { head: r.head.sha, base: r.base.sha, merged: r.merged } : {}) });
    await step('writer and readonly author edit Issue/PR content without metadata or Git mutation; readonly nonauthor denied', async () => {
      const before = await refs(); observations.content = [];
      for (const kind of ['issues', 'pulls']) {
        const n = kind === 'issues' ? issue.number : pr.number, p = `/${kind}/${n}`, original = await ok(p);
        const edited = await send(p, 'PATCH', { title: 'Writer edit', body: 'Edited\nbody' }, member); assert.equal(edited.status, 201); assert.deepEqual(invariant(edited.data), invariant(original));
        const conditional = await send(p, 'PATCH', { title: 'Wrong conditional edit' }, owner, { 'If-Match': '"wrong"' }); assert.equal(conditional.status, 201); assert.equal(conditional.data.title, 'Wrong conditional edit');
        await service.setMember(owner, repo, member.user.login, 'read');
        const author = await send(p, 'PATCH', { title: 'Readonly author edit', body: 'Author body' }, member); assert.equal(author.status, 201); assert.deepEqual(invariant(author.data), invariant(original));
        assert.equal((await send(p, 'PATCH', { title: 'Unauthorized' }, reader)).status, 403);
        await service.setMember(owner, repo, member.user.login, 'write'); observations.content.push({ kind, patchStatus: edited.status, readonlyAuthorStatus: author.status, readonlyNonauthorStatus: 403, nativeCAS: false, metadataUnchanged: true });
      }
      assert.deepEqual(await refs(), before);
      await ok(`/issues/${issue.number}`, 'PATCH', { state: 'closed' }); assert.equal((await send(`/issues/${issue.number}`, 'PATCH', { title: 'Closed Issue edit' }, member)).status, 201);
    });
    await step('disabled native Issue/PR units are observed before portal policy decisions', async () => {
      observations.disabledUnits = {};
      for (const [kind, unit, number] of [['issues', 'has_issues', issue.number], ['pulls', 'has_pull_requests', pr.number]] as const) {
        await ok('', 'PATCH', { [unit]: false }); const read = await send(`/${kind}/${number}`), write = await send(`/${kind}/${number}`, 'PATCH', { title: 'Disabled unit native fixture' }, member);
        observations.disabledUnits[kind] = { readStatus: read.status, writeStatus: write.status, flag: (await ok(''))[unit] }; await ok('', 'PATCH', { [unit]: true });
      }
    });
    await step('foreign milestone IDs cannot mutate source; deletion detaches both Issue and PR, preserving content and refs', async () => {
      const foreign = await service.create(owner, { name: 'milestone-foreign', description: '', visibility: 'private' }), target = `/api/v1/repos/${foreign.owner}/${foreign.name}/milestones/${milestone.id}`, beforeMilestone = await ok('/milestones/' + milestone.id);
      observations.foreign = {}; for (const m of ['GET', 'PATCH', 'DELETE']) observations.foreign[m] = (await request(target, m, m === 'PATCH' ? { title: 'Foreign' } : undefined)).status;
      assert.equal(observations.foreign.GET, 404); assert.equal(observations.foreign.PATCH, 404); assert.deepEqual(await ok('/milestones/' + milestone.id), beforeMilestone);
      const before = await refs(), items = await Promise.all([issue, pr].map(r => ok(`/issues/${r.number}`)));
      assert.equal((await send('/milestones/' + milestone.id, 'DELETE', undefined, member)).status, 204); assert.equal((await send('/milestones/' + milestone.id)).status, 404);
      for (const original of items) { const after = await ok('/issues/' + original.number); assert.equal(after.milestone, null); assert.equal(after.title, original.title); assert.equal(after.body, original.body); assert.deepEqual(after.labels, original.labels); assert.deepEqual(after.assignees, original.assignees); }
      assert.deepEqual(await refs(), before); observations.deletion = { detachesIssueAndPr: true, preservesOtherMetadataAndRefs: true };
    });
    completed = true; return `Issue/milestone native: ${checks.length} groups; non-CAS, author permissions and detach semantics observed`;
  } finally { writeFileSync(path.join(work, 'issue-content-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY_NOT_PORTAL_ACCEPTANCE', productionEnabled: false }, null, 2)); }
}
