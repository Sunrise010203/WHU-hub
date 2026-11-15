import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function prepareForkContentFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const base = await service.create(owner, { name: 'fork-content-base', description: '', visibility: 'private' }); await service.setMember(owner, base, member.user.login, 'read');
  const root = (repo: typeof base) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async (p: string, actor = owner, method = 'GET', body?: unknown, headers = {}) => {
    const r = await fetch(adapter.config.giteaUrl + p, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null };
  };
  const created = await send(root(base) + '/forks', member, 'POST', { name: 'fork-content-source' }); assert.equal(created.status, 202); const head = await adapter.repo(member, created.data.id);
  assert.equal((await send(root(head) + '/contents/contribution.txt', member, 'POST', { branch: 'main', message: 'Synthetic cross-Fork content fixture', content: Buffer.from('SYNTHETIC-PRIVATE-CODE\n').toString('base64') })).status, 201);
  const pull = await send(root(base) + '/pulls', member, 'POST', { title: 'Original cross-Fork PR', body: 'Original private PR body', base: 'main', head: head.owner + ':main', allow_maintainer_edit: false }); assert.equal(pull.status, 201);
  const label = await send(root(base) + '/labels', owner, 'POST', { name: 'preserved', color: '112233' }); assert.equal(label.status, 201);
  const milestone = await send(root(base) + '/milestones', owner, 'POST', { title: 'Preserved milestone' }); assert.equal(milestone.status, 201);
  assert.equal((await send(root(base) + '/issues/' + pull.data.number, owner, 'PATCH', { assignees: [owner.user.login], milestone: milestone.data.id })).status, 201);
  assert.equal((await send(root(base) + '/issues/' + pull.data.number + '/labels', owner, 'POST', { labels: [label.data.id] })).status, 200);
  const pullPath = root(base) + '/pulls/' + pull.data.number;
  const refs = async () => { const values = []; for (const repo of [base, head]) { const r = await send(root(repo) + '/git/refs', repo.id === base.id ? owner : member); assert.equal(r.status, 200); values.push(r.data.map((v: any) => [v.ref, v.object.sha]).sort()); } return values; };
  return { base, head, pull: (await send(pullPath)).data, root, send, pullPath, refs };
}
export const forkContentInvariant = (r: any) => ({ id: r.id, number: r.number, author: [r.user.id, r.user.login], created: r.created_at, state: r.state, merged: r.merged, head: [r.head.repo.id, r.head.ref, r.head.sha], base: [r.base.repo.id, r.base.ref, r.base.sha], labels: r.labels.map((v: any) => v.id).sort(), assignees: r.assignees.map((v: any) => v.id).sort(), milestone: r.milestone?.id ?? null, locked: r.is_locked, allowMaintainerEdit: r.allow_maintainer_edit });

export async function verifyForkContentGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, reader: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const f = await prepareForkContentFixture(adapter, service, owner, member), original = forkContentInvariant(f.pull), refs = await f.refs();
    const schema = await fetch(adapter.config.giteaUrl + '/swagger.v1.json').then(r => r.json()); observations.editSchema = schema.definitions.EditPullRequestOption;
    const author = await f.send(f.pullPath, member, 'PATCH', { title: 'Read base author edit', body: 'Changed by author' }); assert.equal(author.status, 201); assert.deepEqual(forkContentInvariant(author.data), original);
    const writer = await f.send(f.pullPath, owner, 'PATCH', { title: 'Base writer edit', body: 'Changed by maintainer' }); assert.equal(writer.status, 201); assert.deepEqual(forkContentInvariant(writer.data), original);
    observations.allowed = { authorBaseRead: author.status, baseWriter: writer.status, maintainerEditDisabled: !f.pull.allow_maintainer_edit }; checks.push('actual cross-Fork readonly-base author and base writer edit title/body with maintainer-edit disabled; PR metadata and both refs preserved');
    observations.versionFields = { pull: Object.fromEntries(Object.entries(writer.data).filter(([k]) => /version/i.test(k))), issue: Object.fromEntries(Object.entries((await f.send(f.root(f.base) + '/issues/' + f.pull.number)).data).filter(([k]) => /version/i.test(k))) };
    observations.contentVersionProbes = [];
    for (const version of [-1, 1, 999999999]) { const before = (await f.send(f.pullPath)).data, response = await f.send(f.pullPath, owner, 'PATCH', { title: 'Version probe ' + version, content_version: version }); observations.contentVersionProbes.push({ supplied: version, status: response.status, returnedVersion: response.data?.content_version, afterTitle: (await f.send(f.pullPath)).data.title, beforeTitle: before.title }); assert.equal(response.status, 409); assert.equal(observations.contentVersionProbes.at(-1).afterTitle, before.title); }
    const version = (await f.send(f.pullPath)).data.content_version; assert.ok(Number.isSafeInteger(version) && version >= 0);
    const conditional = await f.send(f.pullPath, member, 'PATCH', { title: 'Matching content version', body: 'Matching version body', content_version: version }); assert.equal(conditional.status, 201); assert.equal(conditional.data.content_version, version + 1); assert.deepEqual(forkContentInvariant(conditional.data), original);
    const raceVersion = conditional.data.content_version, raced = await Promise.all(['A', 'B'].map(s => f.send(f.pullPath, member, 'PATCH', { title: 'Concurrent version ' + s, content_version: raceVersion })));
    observations.versionRace = { supplied: raceVersion, statuses: raced.map(r => r.status).sort(), storedVersion: (await f.send(f.pullPath)).data.content_version }; assert.ok(raced.some(r => r.status === 201) && raced.every(r => [201, 409].includes(r.status)));
    const bodyVersion = (await f.send(f.pullPath)).data.content_version, bodyRaced = await Promise.all(['A', 'B'].map(s => f.send(f.pullPath, member, 'PATCH', { title: 'Concurrent full payload ' + s, body: 'Different concurrent body ' + s, content_version: bodyVersion })));
    observations.bodyVersionRace = { supplied: bodyVersion, statuses: bodyRaced.map(r => r.status).sort(), storedVersion: (await f.send(f.pullPath)).data.content_version, responseVersions: bodyRaced.map(r => r.data?.content_version ?? null) }; assert.ok(bodyRaced.some(r => r.status === 201) && bodyRaced.every(r => [201, 409].includes(r.status)));
    const bypassVersion = (await f.send(f.pullPath)).data.content_version, externalTitle = await f.send(f.pullPath, owner, 'PATCH', { title: 'External title-only interleaving' }), staleFull = await f.send(f.pullPath, member, 'PATCH', { title: 'Stale full payload overrides title', body: 'Full payload with unchanged native version', content_version: bypassVersion });
    observations.titleVersionBypass = { supplied: bypassVersion, externalStatus: externalTitle.status, externalVersion: externalTitle.data.content_version, fullStatus: staleFull.status, fullVersion: staleFull.data.content_version, externalTitleOverwritten: staleFull.data.title !== externalTitle.data.title }; assert.equal(externalTitle.status, 201); assert.equal(externalTitle.data.content_version, bypassVersion); assert.equal(staleFull.status, 201); assert.equal(staleFull.data.content_version, bypassVersion + 1); assert.ok(observations.titleVersionBypass.externalTitleOverwritten);
    // The earlier independent run proved [201,201]. A single later [201,409] cannot turn this into CAS.
    observations.atomicContentVersionGate = 'NO_GO';
    checks.push('sequential stale versions refused, matching version increments; simultaneous results recorded as non-atomic, earlier double201 disproves CAS');
    await service.setMember(owner, f.base, reader.user.login, 'read'); await service.setMember(member, f.head, reader.user.login, 'read');
    observations.readonlyNonauthor = (await f.send(f.pullPath, reader, 'PATCH', { title: 'Read nonauthor must fail' })).status; assert.equal(observations.readonlyNonauthor, 403);
    await service.setMember(owner, f.base, reader.user.login, 'write'); const nonOwnerWriter = await f.send(f.pullPath, reader, 'PATCH', { title: 'Nonowner base writer edit' }); assert.equal(nonOwnerWriter.status, 201); assert.deepEqual(forkContentInvariant(nonOwnerWriter.data), original); observations.nonOwnerWriter = nonOwnerWriter.status;
    await service.setMember(member, f.head, owner.user.login, 'read');
    assert.equal((await f.send(f.pullPath, owner, 'PATCH', { title: 'Wrong If-Match still edits' }, { 'If-Match': '"wrong"' })).status, 201);
    await f.send(f.root(f.base), owner, 'PATCH', { archived: true }); observations.archivedBase = (await f.send(f.pullPath, member, 'PATCH', { title: 'Archived native probe' })).status; await f.send(f.root(f.base), owner, 'PATCH', { archived: false });
    await f.send(f.root(f.base), owner, 'PATCH', { has_pull_requests: false }); observations.disabledBase = (await f.send(f.pullPath, member, 'PATCH', { title: 'Disabled native probe' })).status; await f.send(f.root(f.base), owner, 'PATCH', { has_pull_requests: true });
    observations.nativeCAS = false; checks.push('wrong conditional is not CAS and actual archive/unit behavior recorded for independent portal guards');
    assert.equal((await f.send(f.pullPath, owner, 'PATCH', { state: 'closed' })).status, 201); const closed = await f.send(f.pullPath, member, 'PATCH', { title: 'Closed cross-Fork edit' }); assert.equal(closed.status, 201); assert.equal(closed.data.state, 'closed'); assert.equal(closed.data.merged, false); await f.send(f.pullPath, owner, 'PATCH', { state: 'open' });
    await service.setMember(owner, f.base, member.user.login, null); observations.baseRevoked = (await f.send(f.pullPath, member)).status; assert.equal(observations.baseRevoked, 404); await service.setMember(owner, f.base, member.user.login, 'read');
    await service.setMember(member, f.head, owner.user.login, null); observations.headRevoked = (await f.send(f.root(f.head), owner)).status; observations.baseStillVisible = (await f.send(f.pullPath, owner)).status;
    assert.deepEqual(await f.refs(), refs); observations.refsPreserved = true; checks.push('closed-unmerged editing and actual base/head permission observations; both Git ref sets unchanged');
    completed = true; return `Cross-Fork PR content native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'fork-content-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_GATE_ONLY_NOT_PRODUCT_ACCEPTANCE' }, null, 2)); }
}
