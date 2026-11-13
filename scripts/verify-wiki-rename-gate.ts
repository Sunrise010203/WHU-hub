// Disposable native-only Wiki rename probe; not product OAuth acceptance.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyWikiRenameGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, low: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const send = async (p: string, actor = owner, method = 'GET', body?: unknown, headers = {}) => {
    const r = await fetch(adapter.config.giteaUrl + p, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null };
  };
  try {
    const spec = await send('/swagger.v1.json'); assert.equal(spec.status, 200); observations.schema = spec.data.paths['/repos/{owner}/{repo}/wiki/page/{pageName}'].patch;
    const repo = await service.create(owner, { name: 'wiki-rename-native', description: '', visibility: 'private' }); observations.repoId = repo.id;
    await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, request = (suffix: string, actor = owner, method = 'GET', body?: unknown, headers = {}) => send(root + suffix, actor, method, body, headers);
    const input = (title: string, body = '# Guide 中文\n[Guide](Guide)\n') => ({ title, content_base64: Buffer.from(body).toString('base64'), message: 'Disposable explicit Wiki rename' });
    const refs = async () => (await request('/git/refs')).data.map((x: any) => [x.ref, x.object.sha]), beforeRefs = await refs();
    assert.equal((await request('/wiki/new', writer, 'POST', input('Home', '# Home\n[Guide](Guide)'))).status, 201);
    const original = await request('/wiki/new', writer, 'POST', input('Guide')); assert.equal(original.status, 201);
    assert.equal((await request('/wiki/new', writer, 'POST', input('Occupied', 'KEEP-OTHER-PAGE'))).status, 201);
    const home = (await request('/wiki/page/Home')).data, occupied = (await request('/wiki/page/Occupied')).data;
    observations.read = await request('/wiki/page/Guide', reader, 'PATCH', input('ReaderDenied')); observations.low = await request('/wiki/page/Guide', low, 'PATCH', input('ScopeDenied')); assert.equal(observations.read.status, 403); assert.equal(observations.low.status, 403);
    observations.renamed = await request('/wiki/page/Guide', writer, 'PATCH', input('Renamed'), { 'If-Match': '"wrong"' }); assert.equal(observations.renamed.status, 200); assert.equal(observations.renamed.data.sub_url, 'Renamed'); assert.equal(observations.renamed.data.title, 'Renamed'); assert.equal(observations.renamed.data.content_base64, original.data.content_base64);
    observations.old = await request('/wiki/page/Guide'); assert.equal(observations.old.status, 404); observations.repeat = await request('/wiki/page/Guide', writer, 'PATCH', input('Renamed')); assert.equal(observations.repeat.status, 200); observations.oldAfterRepeat = await request('/wiki/page/Guide'); assert.equal(observations.oldAfterRepeat.status, 404); assert.deepEqual(observations.repeat.data, observations.renamed.data);
    observations.history = await request('/wiki/revisions/Renamed?page=1'); observations.oldHistory = await request('/wiki/revisions/Guide?page=1');
    const gitDir = path.join(work, 'repositories', repo.owner, repo.name + '.wiki.git'); observations.originalHistoryRetained = execFileSync('git', ['--git-dir', gitDir, 'show', original.data.last_commit.sha + ':Guide.md'], { encoding: 'utf8', windowsHide: true }) === Buffer.from(original.data.content_base64, 'base64').toString(); assert.equal(observations.originalHistoryRetained, true);
    assert.deepEqual((await request('/wiki/page/Home')).data, home); assert.deepEqual((await request('/wiki/page/Occupied')).data, occupied);
    observations.restored = await request('/wiki/page/Renamed', writer, 'PATCH', input('Guide')); assert.equal(observations.restored.status, 200); assert.equal(observations.restored.data.content_base64, original.data.content_base64); assert.equal((await request('/wiki/page/Renamed')).status, 404);
    checks.push('single native PATCH changes only explicit page name/title and retains body, other pages, old Git bytes; restoration is a new operation, If-Match is not CAS');
    observations.collision = await request('/wiki/page/Guide', writer, 'PATCH', input('Occupied')); observations.afterCollision = await request('/wiki/page/Occupied'); observations.sourceAfterCollision = await request('/wiki/page/Guide');
    assert.equal(observations.collision.status, 200); assert.equal(observations.afterCollision.data.content_base64, original.data.content_base64); assert.notEqual(observations.afterCollision.data.content_base64, occupied.content_base64); assert.equal(observations.sourceAfterCollision.status, 404);
    observations.noOverwriteSupported = false; observations.nativeCAS = false;
    checks.push('NO_GO: native rename overwrites an existing target and removes the source; no target-absence CAS, repeated missing-source PATCH may succeed');
    // Fresh disposable source for role checks, not a proposed product compensation.
    assert.equal((await request('/wiki/new', writer, 'POST', input('Guide'))).status, 201);
    await request('', owner, 'PATCH', { archived: true }); observations.archive = await request('/wiki/page/Guide', writer, 'PATCH', input('ArchiveDenied')); assert.equal(observations.archive.status, 423); await request('', owner, 'PATCH', { archived: false });
    await request('', owner, 'PATCH', { has_wiki: false }); observations.disabled = await request('/wiki/page/Guide', writer, 'PATCH', input('DisabledDenied')); assert.equal(observations.disabled.status, 404); await request('', owner, 'PATCH', { has_wiki: true });
    checks.push('ordinary read and insufficient scope cannot rename; nonadmin writer can; archived and disabled Wiki refuse');
    await service.setMember(owner, repo, writer.user.login, 'read'); observations.downgraded = await request('/wiki/page/Guide', writer, 'PATCH', input('DowngradeDenied')); assert.equal(observations.downgraded.status, 403);
    await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, writer.user.login, null); observations.revoked = { read: await request('/wiki/page/Guide', writer), write: await request('/wiki/page/Guide', writer, 'PATCH', input('RevokeDenied')) }; assert.equal(observations.revoked.read.status, 404); assert.equal(observations.revoked.write.status, 404);
    observations.refsBefore = beforeRefs; observations.refsAfter = await refs(); assert.deepEqual(observations.refsAfter, beforeRefs); checks.push('actual downgrade and revocation block writes and ordinary repository refs are unchanged'); completed = true;
    return `Wiki rename native: ${checks.length} groups; rename NO_GO (native target overwrite)`;
  } finally { writeFileSync(path.join(work, 'wiki-rename-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY', decision: completed ? 'NO_GO' : 'INCOMPLETE', productImplemented: false }, null, 2)); }
}
