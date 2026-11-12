// Disposable native capability gate, not product Blame or OAuth acceptance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyFileBlameGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  const send = async (p: string, actor = owner, method = 'GET', body?: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + p, { method, redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await r.text(); let data: unknown; try { data = raw ? JSON.parse(raw) : null; } catch { data = raw.slice(0, 256); }
    return { status: r.status, contentType: r.headers.get('content-type'), data };
  };
  try {
    const version = await send('/api/v1/version'); assert.equal(version.status, 200); observations.version = version.data;
    const spec = await send('/swagger.v1.json'); assert.equal(spec.status, 200); const schema = spec.data as any;
    assert.ok(schema.paths && schema.definitions);
    const blamePattern = /blame|\bannotate\b|\bannotations?\b/i;
    const blamePaths = Object.entries(schema.paths).filter(([p, operations]) => blamePattern.test(p + ' ' + JSON.stringify(operations))).map(([p]) => p);
    observations.nonBlameAnnotatedTag = schema.paths['/repos/{owner}/{repo}/git/tags/{sha}'];
    observations.apiCatalog = Object.fromEntries(Object.entries(schema.paths).map(([p, operations]) => [p, Object.fromEntries(Object.entries(operations as Record<string, any>).map(([method, operation]) => [method, { operationId: operation.operationId, summary: operation.summary, description: operation.description }]))]));
    observations.catalog = { info: schema.info, totalPaths: Object.keys(schema.paths).length, blamePaths, relatedPaths: Object.keys(schema.paths).filter(p => /\/repos\//.test(p) && /\/(commits|contents|git\/commits|git\/blobs)(\/|$)/.test(p)), blameOperations: Object.fromEntries(blamePaths.map(p => [p, schema.paths[p]])), blameDefinitions: Object.fromEntries(Object.entries(schema.definitions).filter(([name]) => blamePattern.test(name))) };
    checks.push('authenticated actual Swagger inspected; schema discovery alone is not a GO');
    const repo = await service.create(owner, { name: 'file-blame-native', description: 'Fictional private Blame fixture', visibility: 'private' });
    await service.setMember(owner, repo, reader.user.login, 'read'); const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
    const request = (suffix: string, actor = owner, method = 'GET', body?: unknown) => send(root + suffix, actor, method, body);
    const oldText = 'first 中文\n\nlast', newText = 'first 中文\nchanged\nlast\n';
    const create = await request('/contents/history.txt', owner, 'POST', { branch: 'main', message: 'Blame fixture create', content: Buffer.from(oldText).toString('base64') }); assert.equal(create.status, 201);
    const oldSha = (create.data as any).commit.sha, blob = (create.data as any).content.sha; assert.match(oldSha, /^[a-f0-9]{40}$/);
    const update = await request('/contents/history.txt', owner, 'PUT', { branch: 'main', sha: blob, message: 'Blame fixture update', content: Buffer.from(newText).toString('base64') }); assert.equal(update.status, 200);
    const newSha = (update.data as any).commit.sha; assert.match(newSha, /^[a-f0-9]{40}$/); assert.notEqual(oldSha, newSha);
    observations.fixture = { repoId: repo.id, oldSha, newSha, oldText, newText };
    for (const [key, sha, text] of [['old', oldSha, oldText], ['new', newSha, newText]]) {
      const r = await request('/contents/history.txt?ref=' + sha, reader); assert.equal(r.status, 200); const data = r.data as any; assert.equal(data.sha, key === 'old' ? blob : (update.data as any).content.sha); assert.equal(Buffer.from(data.content, 'base64').toString(), text);
      observations[key + 'FileControl'] = { status: r.status, blobSha: data.sha, bodyMatches: true };
      const commit = await request('/git/commits/' + sha, reader); assert.equal(commit.status, 200); assert.equal((commit.data as any).sha, sha);
    }
    const refs = await request('/git/refs'); assert.equal(refs.status, 200); const beforeRefs = (refs.data as any[]).map(r => [r.ref, r.object.sha]); observations.refsBeforeProbes = beforeRefs;
    checks.push('real two-commit UTF8/blank-line/final-newline fixture and authorized old/new content controls');
    // Explicitly a candidate, not an endpoint inferred to exist from Swagger.
    const candidate = (sha: string) => '/blame/history.txt?ref=' + sha;
    observations.candidateNotDocumented = !blamePaths.includes('/repos/{owner}/{repo}/blame/{filepath}');
    observations.candidatePath = root + candidate(oldSha);
    observations.ownerOldCandidate = await request(candidate(oldSha)); observations.readerOldCandidate = await request(candidate(oldSha), reader); observations.readerNewCandidate = await request(candidate(newSha), reader);
    if (blamePaths.length) throw Error('Native Blame operations discovered: freeze and verify their actual protocol before declaring GO/NO_GO.');
    for (const key of ['ownerOldCandidate', 'readerOldCandidate', 'readerNewCandidate']) assert.equal(observations[key].status, 404, key);
    checks.push('no documented Blame API; candidate returns404 for authenticated owner/read and both valid commits');
    assert.equal((await request('', owner, 'PATCH', { archived: true })).status, 200);
    observations.archivedFileControl = await request('/contents/history.txt?ref=' + oldSha, reader); assert.equal(observations.archivedFileControl.status, 200);
    // Keep only the authorized control outcome, not unrelated raw author/email/URL metadata.
    observations.archivedFileControl = { status: 200, bodyMatches: Buffer.from((observations.archivedFileControl.data as any).content, 'base64').toString() === oldText }; assert.equal(observations.archivedFileControl.bodyMatches, true);
    observations.archivedCandidate = await request(candidate(oldSha), reader); assert.equal(observations.archivedCandidate.status, 404);
    assert.equal((await request('', owner, 'PATCH', { archived: false })).status, 200);
    await service.setMember(owner, repo, reader.user.login, null);
    observations.revokedFileControl = { status: (await request('/contents/history.txt?ref=' + oldSha, reader)).status }; assert.equal(observations.revokedFileControl.status, 404);
    observations.revokedCandidate = await request(candidate(oldSha), reader); assert.equal(observations.revokedCandidate.status, 404);
    const finalRefs = await request('/git/refs'); assert.equal(finalRefs.status, 200); observations.refsAfterProbes = (finalRefs.data as any[]).map(r => [r.ref, r.object.sha]); assert.deepEqual(observations.refsAfterProbes, beforeRefs);
    checks.push('archived authorized file control, actual private revocation and refs invariant; candidate404 is not Blame semantics');
    completed = true;
    return `File Blame native gate: ${checks.length} groups; NO_GO (no validated authenticated fixed-commit Blame API), not product acceptance`;
  } finally {
    writeFileSync(path.join(work, 'file-blame-native.json'), JSON.stringify({ completed, gate: completed ? 'NO_GO' : 'UNRESOLVED', checks, observations, reason: completed ? 'Actual Swagger exposes no Blame operation; explicitly undocumented candidate404 with successful authorized commit/file controls. No line attribution protocol was validated.' : 'Probe did not complete; inspect failure, do not infer product capability.', scope: 'NATIVE_ONLY', realProductOAuth: false, productImplemented: false, localGitBlameFallback: false, uiScrapingFallback: false, productionEnabled: false }, null, 2));
  }
}
