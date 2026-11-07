// Native-only probes in verify-collaboration's fresh disposable Gitea. Never enables a portal API.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyReleaseCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string, requireProductContract = false) {
  const checks: string[] = [], observations: Record<string, any> = {};
  const capabilities = { reads: 'NOT_RUN', draftCreation: 'NOT_RUN', publication: 'EXCLUDED_NO_CONDITIONAL_UPDATE' };
  const blockers: string[] = []; let completed = false;
  // Raw statuses are necessary: the product adapter intentionally hides native403 as404.
  const request = async (url: string, actor = owner, method = 'GET', body?: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + url, { method, redirect: 'manual', signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${actor.accessToken}`, ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) });
    const chunks: Uint8Array[] = []; let size = 0; const reader = r.body?.getReader();
    if (reader) for (;;) { const next = await reader.read(); if (next.done) break; size += next.value.byteLength; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('Release probe response too large'); } chunks.push(next.value); }
    const text = Buffer.concat(chunks).toString('utf8'); return { status: r.status, data: text ? JSON.parse(text) : null };
  };
  const step = async (label: string, check: () => Promise<void>) => { await check(); checks.push(label); console.log(`PASS B Release native observation: ${label}`); };
  const repo = await service.create(owner, { name: 'isolated-release-gate', description: 'Disposable Release semantics only', visibility: 'private' });
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const send = (suffix: string, method = 'GET', body?: unknown, actor = owner) => request(root + suffix, actor, method, body);
  const ok = async (suffix: string, method = 'GET', body?: unknown, actor = owner) => {
    const r = await send(suffix, method, body, actor); assert.ok(r.status >= 200 && r.status < 300, `${method} ${suffix}: ${r.status}`); return r.data;
  };
  const refs = async () => (await ok('/git/refs')).map((r: any) => ({ ref: r.ref, type: r.object.type, sha: r.object.sha })).sort((a: any, b: any) => a.ref.localeCompare(b.ref));
  const tag = (name: string, sha: string, message = '') => ok('/tags', 'POST', { tag_name: name, target: sha, message });
  const release = (name: string, draft: boolean, actor = member, extra: Record<string, unknown> = {}) => send('/releases', 'POST', { tag_name: name, name: `Release ${name}`, body: '说明\n\tfixture\n', draft, prerelease: true, ...extra }, actor);
  const snapshotRelease = (r: any) => ({ id: r.id, tag_name: r.tag_name, name: r.name, body: r.body, draft: r.draft, prerelease: r.prerelease, authorId: r.author?.id, assets: r.assets });
  let draft: any, baseline = '', advanced = '';
  try {
    observations.version = (await request('/api/v1/version')).data.version;
    observations.oauthScopes = [...OAUTH_SCOPES];
    await service.setMember(owner, repo, member.user.login, 'write');
    baseline = (await ok('/branches/main')).commit.id;
    await ok('/contents/advanced.txt', 'POST', { branch: 'main', message: 'Advance only fixture', content: Buffer.from('new fixture\n').toString('base64') });
    advanced = (await ok('/branches/main')).commit.id; assert.notEqual(advanced, baseline);
    await step('lightweight, annotated and same-name branch/tag resolve different exact objects', async () => {
      await ok('/branches', 'POST', { new_branch_name: 'v1/设计', old_ref_name: advanced });
      await tag('v1/设计', baseline); await tag('v2/附注', baseline, 'Annotated fixture\n');
      const light = await ok('/tags/' + encodeURIComponent('v1/设计')), annotated = await ok('/tags/' + encodeURIComponent('v2/附注'));
      assert.equal(light.id, baseline); assert.equal(light.commit.sha, baseline); assert.notEqual(annotated.id, baseline); assert.equal(annotated.commit.sha, baseline);
      assert.equal((await ok('/branches/' + encodeURIComponent('v1/设计'))).commit.id, advanced);
      const tagObject = await ok('/git/tags/' + annotated.id); assert.equal(tagObject.object.sha, baseline); assert.equal(tagObject.object.type, 'commit');
      assert.equal((await ok('/git/commits/' + baseline + '?stat=false&verification=false&files=false')).sha, baseline);
      observations.tags = { lightweightObjectIsCommit: true, annotatedObjectDiffers: true, sameNameBranchDiffers: true };
    });
    await step('existing-tag draft preserves fields, writer author and every ref', async () => {
      const before = await refs(), created = await release('v1/设计', true); assert.equal(created.status, 201); draft = created.data;
      assert.equal(draft.draft, true); assert.equal(draft.prerelease, true); assert.equal(draft.author.id, member.user.id); assert.equal(draft.body, '说明\n\tfixture\n');
      assert.equal(draft.tag_name, 'v1/设计'); assert.deepEqual(snapshotRelease(await ok('/releases/' + draft.id)), snapshotRelease(draft)); assert.deepEqual(await refs(), before);
      const a = await release('v2/附注', true); assert.equal(a.status, 201); assert.equal(a.data.draft, true); assert.deepEqual(await refs(), before);
      observations.existingTagDraft = { status: created.status, draft: draft.draft, authorMatches: true, fieldsPreserved: true, refsUnchanged: true };
    });
    await step('duplicate same-tag POST observes native refusal or reuse without hiding mutations', async () => {
      const beforeRefs = await refs(), before = snapshotRelease(await ok('/releases/' + draft.id));
      const duplicate = await release('v1/设计', true, owner, { name: 'Duplicate must not replace', body: 'unreviewed duplicate', prerelease: false });
      const after = snapshotRelease(await ok('/releases/' + draft.id)), unchanged = JSON.stringify(before) === JSON.stringify(after);
      const rejected = duplicate.status >= 400, refsUnchanged = JSON.stringify(beforeRefs) === JSON.stringify(await refs());
      observations.duplicate = { status: duplicate.status, rejected, sameReturnedId: duplicate.data?.id === draft.id, originalUnchanged: unchanged, refsUnchanged };
      if (!rejected || !unchanged || !refsUnchanged) blockers.push('DUPLICATE_RELEASE_NOT_REJECTED_WITHOUT_MUTATION');
    });
    await step('tag deleted after prevalidation: no preflight or cleanup disguises native ref side effects', async () => {
      await tag('race-deleted', baseline); const observed = await ok('/tags/race-deleted'); assert.equal(observed.commit.sha, baseline);
      assert.equal((await send('/tags/race-deleted', 'DELETE')).status, 204); assert.equal((await send('/tags/race-deleted')).status, 404);
      const before = await refs(), created = await release('race-deleted', true, member), after = await refs();
      const refsUnchanged = JSON.stringify(before) === JSON.stringify(after), current = await send('/tags/race-deleted');
      observations.deletedTagRace = { status: created.status, refsUnchanged, tagAfterStatus: current.status, storedDraft: created.data?.draft === true, returnedId: created.data?.id ?? null };
      if (!refsUnchanged || current.status !== 404) blockers.push('DRAFT_POST_RECREATES_DELETED_TAG');
      // An absent tag saved as a draft is observable uncertainty, not successful creation under the portal contract.
    });
    await step('missing tag and moved tag do not silently qualify as a fixed-SHA draft', async () => {
      const before = await refs(), missing = await release('never-existed', true), after = await refs();
      observations.missingTag = { status: missing.status, refsUnchanged: JSON.stringify(before) === JSON.stringify(after), storedDraft: missing.data?.draft === true };
      if (JSON.stringify(before) !== JSON.stringify(after)) blockers.push('DRAFT_POST_CREATES_MISSING_TAG');
      await tag('race-moved', baseline); await ok('/tags/race-moved', 'DELETE'); await tag('race-moved', advanced);
      const movedBefore = await refs(), moved = await release('race-moved', true); assert.equal((await ok('/tags/race-moved')).commit.sha, advanced);
      observations.movedTag = { status: moved.status, refsUnchanged: JSON.stringify(movedBefore) === JSON.stringify(await refs()), nativeHasExpectedShaCAS: false };
      // Readback may detect movement but cannot make these multi-step calls atomic.
      if (!observations.movedTag.refsUnchanged) blockers.push('DRAFT_POST_MOVES_TAG');
    });
    await step('published/drafts filters each cross page20 with 21 tagged fixtures', async () => {
      // Separate repo avoids mixing race probes into pagination assertions.
      const pageRepo = await service.create(owner, { name: 'isolated-release-pages', description: '', visibility: 'private' });
      const p = `/api/v1/repos/${pageRepo.owner}/${pageRepo.name}`; await service.setMember(owner, pageRepo, member.user.login, 'write');
      const sha = (await request(p + '/branches/main')).data.commit.id;
      const expected: Record<string, number[]> = { true: [], false: [] };
      for (const isDraft of [true, false]) for (let i = 0; i < 21; i++) {
        const tagName = `${isDraft ? 'draft' : 'published'}-${i}`;
        assert.equal((await request(p + '/tags', owner, 'POST', { tag_name: tagName, target: sha })).status, 201);
        const r = await request(p + '/releases', member, 'POST', { tag_name: tagName, name: tagName, body: '', draft: isDraft, prerelease: false });
        assert.equal(r.status, 201); assert.equal(r.data.draft, isDraft); expected[String(isDraft)].push(r.data.id);
      }
      observations.pagination = {};
      for (const actor of [owner, member]) for (const isDraft of [true, false]) {
        const pages: any[][] = [];
        for (const page of [1, 2, 3]) {
          const r = await request(p + `/releases?draft=${isDraft}&page=${page}&limit=20`, actor); assert.equal(r.status, 200); assert.ok(Array.isArray(r.data)); pages.push(r.data);
        }
        const matching = pages.flat().every(r => r.draft === isDraft), ids = pages.flat().map(r => r.id).sort((a, b) => a - b);
        const exact = JSON.stringify(ids) === JSON.stringify(expected[String(isDraft)].sort((a, b) => a - b));
        observations.pagination[`${actor === owner ? 'owner' : 'writer'}:${isDraft ? 'drafts' : 'published'}`] = { lengths: pages.map(p => p.length), matching, exact };
        if (!matching || !exact || pages[0].length !== 20 || pages[1].length !== 1 || pages[2].length !== 0) blockers.push('NATIVE_DRAFT_FILTER_NOT_EXACT');
      }
      await service.setMember(owner, pageRepo, member.user.login, 'read');
      observations.readOnly = {};
      for (const isDraft of [true, false]) {
        const r = await request(p + `/releases?draft=${isDraft}&page=1&limit=20`, member);
        observations.readOnly[isDraft ? 'drafts' : 'published'] = { status: r.status, length: Array.isArray(r.data) ? r.data.length : null, includesDraft: Array.isArray(r.data) && r.data.some((r: any) => r.draft) };
        if (observations.readOnly[isDraft ? 'drafts' : 'published'].includesDraft) blockers.push('READ_ONLY_LIST_LEAKS_DRAFT');
      }
      const published = await request(p + '/releases/' + expected.false[0], member), hidden = await request(p + '/releases/' + expected.true[0], member);
      assert.equal(published.status, 200); observations.readOnly.detail = { publishedStatus: published.status, draftStatus: hidden.status };
      if (hidden.status === 200) blockers.push('READ_ONLY_DETAIL_LEAKS_DRAFT');
      observations.paginationRepoId = pageRepo.id;
    });
    await step('read-only writes, archive, cross-repo ID, revocation and disabled Release unit', async () => {
      await service.setMember(owner, repo, member.user.login, 'read'); const denied = await release('read-denied', true); observations.readOnly.createStatus = denied.status; assert.ok(denied.status >= 400);
      const foreign = await service.create(owner, { name: 'isolated-release-other', description: '', visibility: 'private' });
      observations.crossRepoStatus = (await request(`/api/v1/repos/${foreign.owner}/${foreign.name}/releases/${draft.id}`)).status; assert.equal(observations.crossRepoStatus, 404);
      await ok('', 'PATCH', { archived: true }); observations.archived = { readStatus: (await send('/releases/' + draft.id)).status, createStatus: (await release('archive-denied', true, owner)).status };
      assert.equal(observations.archived.readStatus, 200); assert.ok(observations.archived.createStatus >= 400); await ok('', 'PATCH', { archived: false });
      await service.setMember(owner, repo, member.user.login, null);
      observations.revoked = { listStatus: (await send('/releases', 'GET', undefined, member)).status, detailStatus: (await send('/releases/' + draft.id, 'GET', undefined, member)).status, createStatus: (await release('revoked-denied', true)).status };
      for (const status of Object.values(observations.revoked)) assert.equal(status, 404);
      await ok('', 'PATCH', { has_releases: false });
      const disabled = await ok(''); assert.equal(disabled.has_releases, false);
      observations.disabledUnit = { flagActuallyFalse: disabled.has_releases === false, listStatus: (await send('/releases')).status, detailStatus: (await send('/releases/' + draft.id)).status, createStatus: (await release('unit-disabled', true, owner)).status,
        portalMustCheckHasReleases: true };
      // Native disabling is not a uniform API guard; the portal must explicitly inspect current has_releases.
      await ok('', 'PATCH', { has_releases: true }); assert.equal((await ok('')).has_releases, true);
    });
    await step('native draft publication has no body snapshot CAS; fixture-only unexpected content exposure', async () => {
      const before = await ok('/releases/' + draft.id), text = 'Concurrent fixture body not in the reviewed snapshot';
      await ok('/releases/' + draft.id, 'PATCH', { body: text });
      const form = new FormData(); form.append('attachment', new Blob(['Synthetic concurrent fixture, never executed'], { type: 'text/plain' }), 'unreviewed-fixture.txt');
      const attachment = await send('/releases/' + draft.id + '/assets', 'POST', form); assert.equal(attachment.status, 201);
      const published = await send('/releases/' + draft.id, 'PATCH', { draft: false }); assert.equal(published.status, 200); assert.equal(published.data.draft, false); assert.equal(published.data.body, text);
      assert.ok(published.data.assets.some((asset: any) => asset.id === attachment.data.id));
      observations.publication = { reviewedBodyDiffers: before.body !== text, patchDraftFalsePublishesConcurrentBody: true, concurrentAssetIncluded: true, productPublicationImplemented: false, nativeFixtureOnly: true };
    });
    capabilities.reads = blockers.some(b => ['NATIVE_DRAFT_FILTER_NOT_EXACT', 'READ_ONLY_LIST_LEAKS_DRAFT', 'READ_ONLY_DETAIL_LEAKS_DRAFT'].includes(b)) ? 'NO_GO_NATIVE_READ_CONTRACT' : 'GO_NATIVE_FILTER_AND_PRIVACY_ONLY';
    capabilities.draftCreation = blockers.some(b => !b.startsWith('READ_ONLY_') && b !== 'NATIVE_DRAFT_FILTER_NOT_EXACT') ? 'NO_GO_NATIVE_WRITE_SIDE_EFFECTS' : 'GO_WITH_POST_WRITE_UNCERTAINTY';
    completed = true;
    if (requireProductContract && (!capabilities.reads.startsWith('GO_') || !capabilities.draftCreation.startsWith('GO_'))) throw new Error('Native Release foundation contract is NO_GO; portal integration cannot claim success');
    return `B Release native: ${checks.length} groups; reads=${capabilities.reads}, drafts=${capabilities.draftCreation}; NOT_PORTAL_ACCEPTANCE`;
  } finally {
    writeFileSync(path.join(work, 'release-capabilities.json'), JSON.stringify({ completed, scope: 'RELEASE_NATIVE_GATE_ONLY', capabilities, blockers: [...new Set(blockers)], checks, observations, productImplemented: false, productEnabled: false }, null, 2));
  }
}
