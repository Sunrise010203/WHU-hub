// New fictional repositories only; no existing database, production flags, or credentials are read.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import type { GiteaAdapter } from '../server/gitea';
import { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { verifyRepositoryArchivePortal } from './verify-repository-archive-portal';

export async function verifyRepositoryArchive(adapter: GiteaAdapter, owner: Identity, member: Identity, work: string, passwords: Map<string, string>, portal = false) {
  const service = new GiteaCollaboration(adapter), checks: string[] = [];
  const repo = await service.create(owner, { name: 'isolated-repository-archive', description: 'New disposable archive fixture', visibility: 'private', scenario: 'coursework' });
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const send = async (suffix: string, actor: Identity, method = 'GET', data?: unknown) => {
    const response = await fetch(adapter.config.giteaUrl + root + suffix, { method, redirect: 'manual', headers: { Authorization: `Bearer ${actor.accessToken}`, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const patch = (actor: Identity, archived: boolean) => send('', actor, 'PATCH', { archived });
  let complete = false;
  try {
    const user = await adapter.request<{ is_admin: boolean }>('/api/v1/user', owner); assert.equal(user.data.is_admin, false);
    const initial = await send('', owner); assert.equal(initial.status, 200); assert.equal(initial.body.archived, false); assert.equal(initial.body.permissions.admin, true);
    await service.setMember(owner, repo, member.user.login, 'read');
    for (const permission of ['read', 'write'] as const) {
      await service.setMember(owner, repo, member.user.login, permission);
      const denied = await patch(member, true); assert.ok([403, 404].includes(denied.status), `native ${permission} archive status ${denied.status}`);
      assert.equal((await send('', owner)).body.archived, false);
    }
    checks.push('ordinary non-site-admin owner has native admin; read and write collaborators cannot archive and no status change occurs');
    const issue = await service.open(owner, repo, 'issues', { title: 'preserved issue', body: 'archive is not deletion' });
    await adapter.request(root + '/branches', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ new_branch_name: 'preserved-draft', old_branch_name: 'main' }) });
    await adapter.request(root + '/contents/draft.txt', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branch: 'preserved-draft', message: 'archive fixture', content: Buffer.from('retained\n').toString('base64') }) });
    const pull = await service.open(owner, repo, 'pulls', { title: 'preserved PR', body: '', base: 'main', head: 'preserved-draft' });
    const refs = (await send('/branches', owner)).body.map((b: any) => ({ name: b.name, sha: b.commit.id }));
    assert.equal((await patch(owner, true)).status, 200);
    const archived = (await send('', owner)).body; assert.equal(archived.archived, true); assert.equal(archived.private, true); assert.equal(archived.permissions.admin, true);
    assert.deepEqual((await send('/branches', owner)).body.map((b: any) => ({ name: b.name, sha: b.commit.id })), refs);
    assert.equal((await service.detail(owner, repo, 'issues', issue.number)).state, 'open');
    // This Gitea version may deny archived PR-detail reads; the retained Issue alias remains readable.
    const archivedPull = await send(`/pulls/${pull.number}`, owner);
    assert.equal(archivedPull.status, 404, 'Gitea 28.2.0 hides PR detail while archived; restoration must prove retention');
    const alias = await send(`/issues/${pull.number}`, owner); assert.equal(alias.status, 200); assert.equal(alias.body.state, 'open'); assert.ok(alias.body.pull_request);
    assert.ok((await send('/topics', owner)).body.topics.includes('luojia-scenario-coursework'));
    checks.push(`native archive keeps admin authorization, private/coursework policy, both exact branch refs and open Issue/PR Issue-alias records; archived PR-detail GET status=${archivedPull.status}`);
    for (const actor of [owner, member]) {
      const file = await send('/contents/blocked.txt', actor, 'POST', { branch: 'main', message: 'must be refused', content: Buffer.from('blocked\n').toString('base64') });
      assert.ok(file.status >= 400 && file.status < 500, `archived content write status ${file.status}`);
      const issueWrite = await send('/issues', actor, 'POST', { title: 'must be refused' });
      assert.ok(issueWrite.status >= 400 && issueWrite.status < 500, `archived Issue write status ${issueWrite.status}`);
    }
    assert.deepEqual((await send('/branches', owner)).body.map((b: any) => ({ name: b.name, sha: b.commit.id })), refs);
    checks.push('native archived repository refuses owner and write-collaborator contents/Issue creation with 4xx; refs unchanged (not certification of every Git/SSH/job channel)');
    assert.ok([403, 404].includes((await patch(member, false)).status));
    assert.equal((await send('', owner)).body.archived, true);
    await service.setMember(owner, repo, member.user.login, 'admin');
    assert.equal((await send('', member)).body.permissions.admin, true);
    assert.equal((await patch(member, false)).status, 200);
    assert.equal((await send('', owner)).body.archived, false);
    assert.equal((await service.detail(owner, repo, 'pulls', pull.number)).state, 'open');
    assert.deepEqual((await send('/branches', owner)).body.map((b: any) => ({ name: b.name, sha: b.commit.id })), refs);
    await service.setMember(owner, repo, member.user.login, 'write');
    assert.equal((await send('/contents/restored.txt', member, 'POST', { branch: 'main', message: 'explicit restore allows ordinary native writes', content: Buffer.from('restored\n').toString('base64') })).status, 201);
    checks.push('write collaborator cannot restore; explicit admin collaborator can restore, refs retained and subsequent ordinary write succeeds');
    await service.setMember(owner, repo, member.user.login, null);
    assert.equal((await send('', member)).status, 404);
    assert.equal((await send('', owner)).body.archived, false);
    checks.push('revoked identity cannot read private archived/restored repository; no admin or service-account delegation');
    complete = true;
  } finally {
    writeFileSync(path.join(work, 'repository-archive-native-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), scope: 'REPOSITORY_ARCHIVE_NATIVE_GATE_ONLY', isolated: true, complete, verdict: complete ? 'LIMITED_NATIVE_GO' : 'NOT_ACCEPTED', scopeExpanded: false, checks }, null, 2));
  }
  const result = portal ? await verifyRepositoryArchivePortal(adapter, owner, member, repo, passwords, work) : 'native gate only';
  return `B repository archive: ${checks.length} native groups; ${result}; not backup/deletion or production acceptance`;
}
