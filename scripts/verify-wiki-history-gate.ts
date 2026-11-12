// Disposable native-only probe. Not product OAuth acceptance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyWikiHistoryGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, reader: Identity, low: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const send = async (p: string, actor = owner, method = 'GET', body?: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + p, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + actor.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await r.text(); return { status: r.status, data: raw ? JSON.parse(raw) : null, total: r.headers.get('x-total-count') };
  };
  try {
    const schema = await send('/swagger.v1.json'); assert.equal(schema.status, 200); observations.schema = schema.data.paths['/repos/{owner}/{repo}/wiki/revisions/{pageName}']; observations.definition = schema.data.definitions.WikiCommitList;
    assert.equal(observations.schema.get.operationId, 'repoGetWikiPageRevisions');
    const repo = await service.create(owner, { name: 'wiki-history-native', description: '', visibility: 'private' }); observations.repoId = repo.id;
    await service.setMember(owner, repo, writer.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, request = (suffix: string, actor = owner, method = 'GET', body?: unknown) => send(root + suffix, actor, method, body);
    const refs = async () => (await request('/git/refs')).data.map((x: any) => [x.ref, x.object.sha]), before = await refs();
    observations.uninitialized = await request('/wiki/revisions/Home?page=1', reader); assert.equal(observations.uninitialized.status, 404);
    const input = (title: string, i: number) => ({ title, content_base64: Buffer.from(`# ${title} ${i} 中文`).toString('base64'), message: `Fixture ${title} ${i}` });
    const home = await request('/wiki/new', writer, 'POST', input('Home', 0)); assert.equal(home.status, 201);
    const guide = await request('/wiki/new', writer, 'POST', input('Guide', 0)); assert.equal(guide.status, 201); const expected = [home.data.last_commit.sha];
    for (let i = 1; i <= 51; i++) { const r = await request('/wiki/page/Home', writer, 'PATCH', input('Home', i)); assert.equal(r.status, 200); expected.unshift(r.data.last_commit.sha); }
    observations.currentPage = await request('/wiki/page/Home', reader); assert.equal(observations.currentPage.data.commit_count, 52);
    observations.pages = []; const actual: string[] = [];
    for (let page = 1; page <= 6; page++) { const r = await request(`/wiki/revisions/Home?page=${page}`, reader); observations.pages.push(r); assert.equal(r.status, 200); assert.equal(r.data.count, 52); assert.ok(Array.isArray(r.data.commits)); actual.push(...r.data.commits.map((x: any) => x.sha)); if (!r.data.commits.length) break; }
    assert.deepEqual(actual, expected); assert.equal(observations.pages.at(-1).data.commits.length, 0); assert.ok(observations.pages.length >= 3);
    observations.guide = await request('/wiki/revisions/Guide?page=1', reader); assert.equal(observations.guide.data.count, 1); assert.equal(observations.guide.data.commits[0].sha, guide.data.last_commit.sha);
    checks.push('documented native history has complete pagination/count and only the requested page commits');
    observations.low = await request('/wiki/revisions/Home?page=1', low); observations.missing = await request('/wiki/revisions/Missing?page=1', reader); assert.equal(observations.low.status, 403); assert.equal(observations.missing.status, 404);
    await request('', owner, 'PATCH', { archived: true }); observations.archived = await request('/wiki/revisions/Home?page=1', reader); assert.deepEqual(observations.archived.data, observations.pages[0].data); await request('', owner, 'PATCH', { archived: false });
    checks.push('ordinary reader allowed, insufficient scope/missing page denied, archive retains read');
    await request('', owner, 'PATCH', { has_wiki: false }); observations.disabled = await request('/wiki/revisions/Home?page=1', reader); assert.equal(observations.disabled.status, 404);
    assert.equal((await request('', owner, 'PATCH', { has_wiki: true })).status, 200);
    const external = await service.create(owner, { name: 'wiki-history-external-native', description: '', visibility: 'private' }); await service.setMember(owner, external, reader.user.login, 'read'); const externalRoot = `/api/v1/repos/${external.owner}/${external.name}`;
    assert.equal((await send(externalRoot, owner, 'PATCH', { has_wiki: true, external_wiki: { external_wiki_url: 'https://example.invalid/wiki' } })).status, 200); observations.external = await send(externalRoot + '/wiki/revisions/Home?page=1', reader); assert.equal(observations.external.status, 404);
    checks.push('disabled/external Wiki cannot return internal history');
    observations.beforeRevocation = await request('/wiki/revisions/Home?page=1', reader); assert.deepEqual(observations.beforeRevocation.data, observations.pages[0].data); assert.equal(observations.beforeRevocation.status, 200);
    await service.setMember(owner, repo, reader.user.login, null); observations.revoked = await request('/wiki/revisions/Home?page=1', reader); assert.equal(observations.revoked.status, 404); observations.refsBefore = before; observations.refsAfter = await refs(); assert.deepEqual(observations.refsAfter, before);
    checks.push('private revocation hides history and ordinary repository refs stay unchanged'); completed = true;
    return `Wiki history native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'wiki-history-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY', productImplemented: false }, null, 2)); }
}
