import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareReleaseAssets } from './verify-release-assets-gate';

export async function verifyReleaseAssetDeleteGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const raw = async (url: string, method = 'DELETE', actor = member, headers = {}) => {
    const r = await fetch(adapter.config.giteaUrl + url, { method, headers: { Authorization: 'Bearer ' + actor.accessToken, ...headers }, redirect: 'manual', signal: AbortSignal.timeout(10000) });
    const bytes = Buffer.from(await r.arrayBuffer()); assert.ok(bytes.length <= 4 * 1024 * 1024); return { status: r.status, responseBytes: bytes.length };
  };
  const step = (name: string) => { checks.push(name); console.log('PASS Release asset delete native: ' + name); };
  const projection = (rows: any[]) => rows.map(({ id, name, uuid, size, created_at }: any) => ({ id, name, uuid, size, created_at }));
  try {
    const f = await prepareReleaseAssets(adapter, service, owner, member), target = f.assets[0], suffix = '/releases/' + f.releases[0].id + '/assets/' + target.id;
    const refs = await f.send('/git/refs'), before = await f.send('/releases/' + f.releases[0].id), catalog = projection(before.assets);
    const spec = (await adapter.request<any>('/swagger.v1.json', owner)).data; observations.schema = spec.paths['/repos/{owner}/{repo}/releases/{id}/assets/{attachment_id}'].delete;
    observations.read = await raw(f.root + suffix); assert.equal(observations.read.status, 403);
    await service.setMember(owner, f.repo, member.user.login, 'write'); assert.equal((await adapter.repo(member, f.repo.id)).permissions.admin, false);
    observations.foreignRelease = await raw(f.root + '/releases/' + f.releases[2].id + '/assets/' + target.id);
    observations.foreignRepo = await raw(`/api/v1/repos/${f.foreign.owner}/${f.foreign.name}` + suffix);
    assert.equal(observations.foreignRelease.status, 404); assert.equal(observations.foreignRepo.status, 404);
    step('read member and foreign repository/Release targets cannot delete attachment');
    observations.deleted = await raw(f.root + suffix, 'DELETE', member, { 'If-Match': '"wrong"' }); assert.equal(observations.deleted.status, 204); assert.equal(observations.deleted.responseBytes, 0);
    const after = await f.send('/releases/' + f.releases[0].id); assert.deepEqual(projection(after.assets), catalog.filter(a => a.id !== target.id));
    for (const k of ['id', 'name', 'body', 'draft', 'prerelease', 'tag_name', 'author']) assert.deepEqual(after[k], before[k]);
    observations.repeated = await raw(f.root + suffix); observations.metadata = await raw(f.root + suffix, 'GET'); observations.directBytes = await raw('/attachments/' + target.uuid, 'GET');
    assert.equal(observations.repeated.status, 404); assert.equal(observations.metadata.status, 404); assert.equal(observations.directBytes.status, 404);
    observations.published = { selectedId: target.id, peersPreserved: true, nativeIgnoredIfMatch: true, rawUuidLookupNoLongerReadable: true };
    step('nonadmin writer deletes exactly published target, wrong If-Match ignored, repeated metadata and UUID lookup return404');
    observations.draft = await raw(f.root + '/releases/' + f.releases[1].id + '/assets/' + f.assets[1].id); assert.equal(observations.draft.status, 204);
    await f.send('', 'PATCH', { archived: true }); observations.archived = await raw(f.root + '/releases/' + f.releases[2].id + '/assets/' + f.assets[2].id); assert.ok([204, 403].includes(observations.archived.status)); await f.send('', 'PATCH', { archived: false });
    const other = f.root + '/releases/' + f.releases[0].id + '/assets/' + f.publishedAssets[1].id;
    await f.send('', 'PATCH', { has_releases: false }); observations.disabled = await raw(other); assert.equal(observations.disabled.status, 403); await f.send('', 'PATCH', { has_releases: true });
    step('draft deletion and actual archived/disabled Release unit behavior recorded');
    await service.setMember(owner, f.repo, member.user.login, 'read'); observations.downgraded = await raw(other); assert.equal(observations.downgraded.status, 403);
    await service.setMember(owner, f.repo, member.user.login, 'write'); await service.setMember(owner, f.repo, member.user.login, null); observations.revoked = await raw(other); assert.equal(observations.revoked.status, 404);
    assert.deepEqual(await f.send('/git/refs'), refs); assert.deepEqual(projection((await f.send('/releases/' + f.releases[0].id)).assets), catalog.filter(a => a.id !== target.id));
    observations.refsAndPeersPreserved = true; step('actual downgrade/revocation deny DELETE while peers and all refs remain intact'); completed = true;
  } finally { writeFileSync(path.join(work, 'release-asset-delete-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY', realOAuth: false, productionEnabled: false, mockedResponses: false }, null, 2)); }
  return `Release asset deletion native ${checks.length} groups; not product acceptance`;
}
