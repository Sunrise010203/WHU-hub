// New disposable native Wiki only; not product/OAuth acceptance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyWikiGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, low: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const send = async (p: string, method = 'GET', body?: unknown, actor = owner, headers = {}) => {
    const r = await fetch(adapter.config.giteaUrl + p, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null, total: r.headers.get('x-total-count'), link: r.headers.get('link') };
  };
  try {
    const spec = await send('/swagger.v1.json'); assert.equal(spec.status, 200);
    observations.schema = Object.fromEntries(Object.entries(spec.data.paths).filter(([p]) => p.includes('/wiki/')));
    observations.definitions = Object.fromEntries(Object.entries(spec.data.definitions).filter(([name]) => /Wiki|WikiPage/.test(name)));
    const repo = await service.create(owner, { name: 'wiki-native', description: '', visibility: 'private' }); observations.repoId = repo.id;
    await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, request = (suffix: string, method = 'GET', body?: unknown, actor = owner, headers = {}) => send(root + suffix, method, body, actor, headers);
    const refs = async () => (await request('/git/refs')).data.map((r: any) => [r.ref, r.object.sha]), beforeRefs = await refs();
    observations.repo = (await request('')).data;
    observations.empty = await request('/wiki/pages'); observations.emptyPage = await request('/wiki/page/Home');
    const input = (title: string, content: string) => ({ title, content_base64: Buffer.from(content).toString('base64'), message: 'Disposable Wiki check' });
    observations.readCreate = await request('/wiki/new', 'POST', input('ReadDenied', 'denied'), reader);
    observations.lowCreate = await request('/wiki/new', 'POST', input('LowDenied', 'denied'), low);
    observations.home = await request('/wiki/new', 'POST', input('Home', '# Native home\n正文'), writer); assert.equal(observations.home.status, 201);
    observations.guide = await request('/wiki/new', 'POST', input('Guide', '# Native guide'), writer); assert.equal(observations.guide.status, 201);
    observations.list = await request('/wiki/pages?limit=1&page=1', 'GET', undefined, reader); observations.list2 = await request('/wiki/pages?limit=1&page=2'); observations.list3 = await request('/wiki/pages?limit=1&page=3');
    observations.read = await request('/wiki/page/Guide', 'GET', undefined, reader); observations.duplicate = await request('/wiki/new', 'POST', input('Guide', 'duplicate'), writer);
    checks.push('native Wiki initialization, roles, scalar page and pagination observed');
    observations.readEdit = await request('/wiki/page/Guide', 'PATCH', input('Guide', 'Read denied'), reader);
    observations.edit = await request('/wiki/page/Guide', 'PATCH', input('Guide', '# Edited guide'), writer, { 'If-Match': '"wrong"' }); assert.equal(observations.edit.status, 200);
    observations.readDelete = await request('/wiki/page/Guide', 'DELETE', undefined, reader);
    observations.delete = await request('/wiki/page/Guide', 'DELETE', undefined, writer); observations.deleted = await request('/wiki/page/Guide'); observations.deleteAgain = await request('/wiki/page/Guide', 'DELETE', undefined, writer);
    observations.homeAfter = await request('/wiki/page/Home'); assert.deepEqual(observations.homeAfter.data, observations.home.data); assert.deepEqual(await refs(), beforeRefs);
    const gitDir = path.join(work, 'repositories', repo.owner, repo.name + '.wiki.git');
    observations.deletedContentRetainedInWikiGit = execFileSync('git', ['--git-dir', gitDir, 'show', observations.edit.data.last_commit.sha + ':Guide.md'], { encoding: 'utf8', windowsHide: true }) === '# Edited guide'; assert.equal(observations.deletedContentRetainedInWikiGit, true);
    checks.push('edit/delete, native non-CAS, read-only refusal and main refs checked');
    observations.nameNormalization = await request('/wiki/new', 'POST', input('Space Title', 'names'), writer);
    observations.safeName = await request('/wiki/new', 'POST', input('Guide-2_Test', 'safe name'), writer); observations.safeNameRead = await request('/wiki/page/Guide-2_Test');
    const canonicalName = observations.safeName.data.sub_url; observations.canonicalRead = await request('/wiki/page/' + encodeURIComponent(canonicalName));
    observations.canonicalEdit = await request('/wiki/page/' + encodeURIComponent(canonicalName), 'PATCH', input(observations.canonicalRead.data.title, 'canonical edit'), writer); assert.equal(observations.canonicalEdit.data.sub_url, canonicalName);
    observations.titleOmittedEdit = await request('/wiki/page/' + encodeURIComponent(canonicalName), 'PATCH', { content_base64: Buffer.from('title omitted edit').toString('base64'), message: 'No rename' }, writer); assert.equal(observations.titleOmittedEdit.status, 422); observations.afterTitleOmittedEdit = await request('/wiki/page/' + encodeURIComponent(canonicalName)); assert.deepEqual(observations.afterTitleOmittedEdit.data, observations.canonicalEdit.data);
    observations.afterNames = await request('/wiki/pages');
    await request('', 'PATCH', { archived: true }); observations.archived = { read: await request('/wiki/page/Home', 'GET', undefined, reader), edit: await request('/wiki/page/Home', 'PATCH', input('Home', 'archived edit'), writer), create: await request('/wiki/new', 'POST', input('Archived', 'archived create'), writer), delete: await request('/wiki/page/Home', 'DELETE', undefined, writer) };
    await request('', 'PATCH', { archived: false }); await request('', 'PATCH', { has_wiki: false }); observations.disabled = { repo: (await request('')).data, list: await request('/wiki/pages'), edit: await request('/wiki/page/Home', 'PATCH', input('Home', 'disabled edit'), writer), create: await request('/wiki/new', 'POST', input('Disabled', 'disabled create'), writer), delete: await request('/wiki/page/Home', 'DELETE', undefined, writer) };
    checks.push('name normalization and archived/disabled native behavior recorded');
    await request('', 'PATCH', { has_wiki: true });
    for (const p of (await request('/wiki/pages')).data) assert.equal((await request('/wiki/page/' + encodeURIComponent(p.sub_url), 'DELETE', undefined, writer)).status, 204);
    observations.afterDeletingAll = await request('/wiki/pages');
    assert.equal(observations.afterDeletingAll.status, 200); assert.deepEqual(observations.afterDeletingAll.data, []); assert.equal(observations.afterDeletingAll.total, '0');
    observations.externalSetup = await request('', 'PATCH', { has_wiki: true, external_wiki: { external_wiki_url: 'https://example.invalid/wiki' } }); observations.externalRepo = (await request('')).data; observations.externalList = await request('/wiki/pages');
    await service.setMember(owner, repo, reader.user.login, null); observations.revoked = await request('/wiki/pages', 'GET', undefined, reader); assert.equal(observations.revoked.status, 404);
    assert.deepEqual(await refs(), beforeRefs);
    for (const key of ['empty', 'emptyPage', 'safeNameRead', 'deleted', 'deleteAgain']) assert.equal(observations[key].status, 404, key);
    for (const key of ['readCreate', 'lowCreate', 'readEdit', 'readDelete']) assert.equal(observations[key].status, 403, key);
    assert.equal(observations.delete.status, 204); assert.equal(observations.duplicate.status, 400); assert.equal(observations.archived.read.status, 200);
    for (const key of ['create', 'edit', 'delete']) { assert.equal(observations.archived[key].status, 423, 'archive ' + key); assert.equal(observations.disabled[key].status, 404, 'disabled ' + key); }
    assert.equal(observations.disabled.list.status, 404); assert.equal(observations.externalSetup.status, 200); assert.equal(observations.externalRepo.has_wiki, true); assert.equal(observations.externalRepo.external_wiki.external_wiki_url, 'https://example.invalid/wiki'); assert.equal(observations.externalList.status, 404);
    checks.push('private revocation, external Wiki and main Git refs invariant'); completed = true;
    return `Wiki native: ${checks.length} groups; inspect actual limits, not product acceptance`;
  } finally { writeFileSync(path.join(work, 'wiki-native.json'), JSON.stringify({ completed, checks, observations, productionEnabled: false, scope: 'NATIVE_ONLY' }, null, 2)); }
}
