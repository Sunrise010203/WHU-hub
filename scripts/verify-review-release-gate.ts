// Only fresh disposable native fixtures. No product acceptance or credentials in the report.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyReviewReleaseGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const repo = await service.create(owner, { name: 'review-release-native', description: '', visibility: 'private' });
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const request = async (url: string, method = 'GET', body?: unknown, actor = owner, headers = {}) => {
    const r = await fetch(adapter.config.giteaUrl + url, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) });
    const text = await r.text(); return { status: r.status, data: text ? JSON.parse(text) : null };
  };
  const send = (suffix: string, method = 'GET', body?: unknown, actor = owner, headers = {}) => request(root + suffix, method, body, actor, headers);
  const ok = async (suffix: string, method = 'GET', body?: unknown, actor = owner) => { const r = await send(suffix, method, body, actor); assert.ok(r.status >= 200 && r.status < 300, `${method} ${suffix}: ${r.status}`); return r.data; };
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('PASS review/release gate: ' + name); };
  const refs = async () => (await ok('/git/refs')).map((r: any) => [r.ref, r.object.type, r.object.sha]).sort();
  try {
    observations.version = (await request('/api/v1/version')).data.version;
    await service.setMember(owner, repo, writer.user.login, 'write');
    const base = (await ok('/branches/main')).commit.id;
    await ok('/branches', 'POST', { new_branch_name: 'topic', old_branch_name: 'main' });
    const change = await ok('/contents/line.txt', 'POST', { branch: 'topic', message: 'Synthetic review line', content: Buffer.from('fixture\n').toString('base64') }, writer);
    const pull = await ok('/pulls', 'POST', { title: 'Same repository draft isolation', base: 'main', head: 'topic' }, writer);
    await step('same-repository create review can publish an existing unseen line draft', async () => {
      const p = `/pulls/${pull.number}/reviews`, pending = await ok(p, 'POST', { event: 'PENDING', body: 'Private pending', commit_id: change.commit.sha, comments: [{ path: 'line.txt', new_position: 1, old_position: 0, body: 'HIDDEN-LINE-SAME-REPO' }] });
      assert.equal(pending.state, 'PENDING'); assert.equal(pending.comments_count, 1);
      const submitted = await ok(p, 'POST', { event: 'COMMENT', body: 'Only explicitly reviewed text', commit_id: change.commit.sha });
      const after = await ok(`${p}/${pending.id}`), comments = await ok(`${p}/${pending.id}/comments`);
      observations.review = { pendingId: pending.id, submittedId: submitted.id, reusedId: pending.id === submitted.id, pendingAfterState: after.state, commentsCount: after.comments_count, hiddenLinePublished: after.state !== 'PENDING' && comments.some((c: any) => c.body === 'HIDDEN-LINE-SAME-REPO'), atomicIsolationEstablished: false, decision: 'NO_GO' };
      // Even a different upstream version that does not reuse a draft would not prove atomic isolation.
    });
    const created: any[] = [];
    await step('writer edits draft and published releases without changing author, publication state, tags or refs', async () => {
      for (const draft of [true, false]) {
        const name = draft ? 'light' : 'annotated';
        await ok('/tags', 'POST', { tag_name: name, target: base, ...(draft ? {} : { message: 'Synthetic annotated tag' }) });
        const r = await ok('/releases', 'POST', { tag_name: name, name, body: 'Before', draft, prerelease: false }); created.push(r);
        const before = await refs(), edited = await ok('/releases/' + r.id, 'PATCH', { name: 'Writer edit', body: 'New\nbody', prerelease: true }, writer);
        assert.equal(edited.author.id, owner.user.id); assert.equal(edited.draft, draft); assert.equal(edited.tag_name, name); assert.equal(edited.body, 'New\nbody'); assert.equal(edited.prerelease, true); assert.deepEqual(await refs(), before);
      }
      observations.edit = { nonAdminWriter: true, draftAndPublished: true, authorAndStatePreserved: true, refsUnchanged: true };
    });
    await step('wrong If-Match is not Release CAS and cross-repository IDs cannot mutate the source', async () => {
      const r = await send('/releases/' + created[0].id, 'PATCH', { name: 'Wrong If-Match accepted' }, writer, { 'If-Match': '"wrong"' });
      observations.ifMatch = { status: r.status, changed: (await ok('/releases/' + created[0].id)).name === 'Wrong If-Match accepted' }; assert.equal(r.status, 200); assert.equal(observations.ifMatch.changed, true);
      const foreign = await service.create(owner, { name: 'release-foreign', description: '', visibility: 'private' }), url = `/api/v1/repos/${foreign.owner}/${foreign.name}/releases/${created[0].id}`;
      const before = await ok('/releases/' + created[0].id); observations.crossRepository = {};
      for (const m of ['GET', 'PATCH', 'DELETE']) observations.crossRepository[m] = (await request(url, m, m === 'PATCH' ? { name: 'Foreign overwrite' } : undefined)).status;
      assert.equal(observations.crossRepository.GET, 404); assert.equal(observations.crossRepository.PATCH, 404); assert.deepEqual(await ok('/releases/' + created[0].id), before);
    });
    await step('read-only writes denied and archived repository behavior is recorded', async () => {
      await service.setMember(owner, repo, writer.user.login, 'read'); observations.readOnly = {};
      for (const m of ['PATCH', 'DELETE']) { const r = await send('/releases/' + created[0].id, m, m === 'PATCH' ? { body: 'Denied' } : undefined, writer); observations.readOnly[m] = r.status; assert.ok(r.status >= 400); }
      await ok('', 'PATCH', { archived: true }); const archived = await send('/releases/' + created[1].id, 'PATCH', { body: 'Archived fixture' }); observations.archivedEditStatus = archived.status;
      await ok('', 'PATCH', { archived: false }); await service.setMember(owner, repo, writer.user.login, 'write');
    });
    await step('deleting draft/published Release deletes its assets but preserves lightweight and annotated refs', async () => {
      observations.deletion = [];
      for (const row of created) {
        const form = new FormData(); form.append('attachment', new Blob(['Synthetic fixture, never executed']), 'fixture.txt');
        const asset = await ok(`/releases/${row.id}/assets`, 'POST', form), before = await refs(), tag = await ok('/tags/' + row.tag_name);
        const r = await send('/releases/' + row.id, 'DELETE', undefined, writer); assert.equal(r.status, 204); assert.equal((await send('/releases/' + row.id)).status, 404);
        assert.equal((await send(`/releases/${row.id}/assets/${asset.id}`)).status, 404); assert.deepEqual(await refs(), before); assert.deepEqual(await ok('/tags/' + row.tag_name), tag);
        observations.deletion.push({ draft: row.draft, deleteStatus: r.status, assetUnavailable: true, tagUnchanged: true, refsUnchanged: true });
      }
    });
    completed = true;
    return `review/release native: ${checks.length} groups; review NO_GO; Release non-CAS and asset deletion observed`;
  } finally { writeFileSync(path.join(work, 'review-release-native.json'), JSON.stringify({ completed, scope: 'NATIVE_ONLY_NOT_OAUTH_ACCEPTANCE', checks, observations, productionEnabled: false }, null, 2)); }
}
