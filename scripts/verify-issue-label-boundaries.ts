// Explicit independent investigation in fresh fixtures; pagination NO_GO remains unchanged.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Repository, PullRequest } from '../shared/contracts';
import type { Identity } from '../server/domain';
import { PortalError } from '../server/domain';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import { inspectLabelMutation } from './issue-label-boundary-probe';

export async function verifyIssueLabelBoundaries(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, provisioner: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, unknown> = {};
  const traffic: Array<{ method: string; path: string; status: number; credential: string }> = [];
  let phase = 'setup', probeCompleted = false;
  const rootOf = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async (url: string, actor: Identity, method = 'GET', body?: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + url, { method, headers: { Authorization: `Bearer ${actor.accessToken}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    traffic.push({ method, path: url, status: r.status, credential: actor === provisioner ? 'fixture-org-provisioner' : 'unchanged-portal-scopes' });
    let size = 0; const chunks: Uint8Array[] = [], reader = r.body?.getReader();
    if (reader) for (;;) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('Probe response exceeds 4MiB'); } chunks.push(chunk.value); }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return { status: r.status, data: text ? JSON.parse(text) : undefined };
  };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log(`OBSERVED B label boundary: ${name}`); };
  const idsOf = (r: Awaited<ReturnType<typeof send>>) => {
    assert.equal(r.status, 200); assert.ok(Array.isArray(r.data));
    const ids: number[] = r.data.map((v: { id: number }) => v.id);
    inspectLabelMutation(200, ids, ids, 1); return ids.sort((a, b) => a - b);
  };
  const readIds = async (url: string, actor = owner) => idsOf(await send(url, actor));
  const createLabel = async (root: string, name: string, options: Record<string, unknown> = {}, actor = owner) => {
    const r = await send(root + '/labels', actor, 'POST', { name, color: '00aabb', description: '', exclusive: false, is_archived: false, ...options });
    assert.equal(r.status, 201); assert.ok(Number.isSafeInteger(r.data.id) && r.data.id > 0);
    assert.equal(r.data.name, name); assert.equal(r.data.exclusive, options.exclusive ?? false); assert.equal(r.data.is_archived, options.is_archived ?? false);
    return r.data.id as number;
  };
  const mutate = async (url: string, id: number, method: 'POST' | 'DELETE', actor = owner) => {
    const before = await readIds(url);
    const r = await send(url + (method === 'DELETE' ? '/' + id : ''), actor, method, method === 'POST' ? { labels: [id] } : undefined);
    return inspectLabelMutation(r.status, before, await readIds(url), id);
  };
  try {
    observations.version = (await send('/api/v1/version', owner)).data.version;
    observations.credentialBoundary = { productScopesChanged: false, orgProvisioner: 'fresh owner-only fixture token with write:organization; never used in product routes' };
    const repo = await service.create(owner, { name: 'isolated-label-boundaries', description: 'Disposable independent label boundary investigation', visibility: 'private' }), root = rootOf(repo);
    const anchor = await createLabel(root, 'unrelated');
    const baseIssue = await service.open(owner, repo, 'issues', { title: 'Disposable archive fixture', body: '' });
    const baseLabels = root + `/issues/${baseIssue.number}/labels`;
    const initial = await mutate(baseLabels, anchor, 'POST'); assert.equal(initial.targetPresent, true);
    observations.repoId = repo.id;

    await step('scoped exclusive labels: slash and double-colon investigated separately', async () => {
      const results = [];
      for (const [syntax, names] of [['slash', ['priority/high', 'priority/low']], ['double-colon', ['priority::high', 'priority::low']]] as const) {
        const issue = await service.open(owner, repo, 'issues', { title: 'Disposable scope fixture', body: '' }), url = root + `/issues/${issue.number}/labels`;
        assert.equal((await mutate(url, anchor, 'POST')).targetPresent, true);
        const first = await createLabel(root, names[0], { exclusive: true }), second = await createLabel(root, names[1], { exclusive: true });
        const addFirst = await mutate(url, first, 'POST'), addSecond = await mutate(url, second, 'POST');
        const after = await readIds(url); assert.ok(after.includes(anchor));
        const plain = await createLabel(root, syntax === 'slash' ? 'priority/normal' : 'priority::normal');
        const addNonExclusive = await mutate(url, plain, 'POST'), afterNonExclusive = await readIds(url); assert.ok(afterNonExclusive.includes(anchor));
        results.push({ syntax, labelIds: [first, second], addFirst, addSecond, afterIds: after, firstReplaced: !after.includes(first) && after.includes(second), nonExclusiveId: plain, addNonExclusive, afterNonExclusiveIds: afterNonExclusive });
      }
      observations.scopedExclusive = results;
    });
    await step('archived label flag/list/attachment observed without treating flags as ordinary labels', async () => {
      const archived = await createLabel(root, 'archived-marker', { is_archived: true });
      const detail = await send(root + '/labels/' + archived, owner); assert.equal(detail.status, 200); assert.equal(detail.data.is_archived, true);
      const list = await readIds(root + '/labels?limit=100&page=1');
      const add = await mutate(baseLabels, archived, 'POST');
      const remove = await mutate(baseLabels, archived, 'DELETE');
      observations.archivedLabel = { labelId: archived, listedByDefault: list.includes(archived), detailArchived: detail.data.is_archived, add, remove };
    });
    await step('organization shared label provenance and unchanged portal-scope limitations', async () => {
      const org = 'isolated-label-org', orgRoot = `/api/v1/orgs/${org}`;
      const created = await send('/api/v1/orgs', provisioner, 'POST', { username: org, visibility: 'private' }); assert.equal(created.status, 201);
      const normalRepoCreate = await send(orgRoot + '/repos', owner, 'POST', { name: 'normal-scope-repo-probe', private: true, auto_init: true });
      const repoResult = await send(orgRoot + '/repos', provisioner, 'POST', { name: 'shared-label-target', private: true, auto_init: true, default_branch: 'main' }); assert.equal(repoResult.status, 201);
      const orgRepo = await adapter.repo(owner, repoResult.data.id), target = rootOf(orgRepo);
      const shared = await createLabel(orgRoot, 'org-shared', {}, provisioner);
      const normalWrite = await send(orgRoot + '/labels', owner, 'POST', { name: 'normal-scope-org-label', color: '00aabb' });
      const listOrg = await send(orgRoot + '/labels?limit=100&page=1', owner);
      const listRepo = await readIds(target + '/labels?limit=100&page=1');
      const lookup = await send(target + '/labels/' + shared, owner);
      const issue = await service.open(owner, orgRepo, 'issues', { title: 'Disposable shared label fixture', body: '' });
      const add = await mutate(target + `/issues/${issue.number}/labels`, shared, 'POST');
      const outsideLookup = await send(root + '/labels/' + shared, owner), outsideAdd = await mutate(baseLabels, shared, 'POST');
      const outsiderRead = await send(target + '/labels', member);
      observations.organization = { orgId: created.data.id, repoId: orgRepo.id, sharedLabelId: shared, normalScopeOrgRepoCreateStatus: normalRepoCreate.status, normalScopeOrgLabelCreateStatus: normalWrite.status, normalScopeOrgLabelListStatus: listOrg.status, repositoryLabelIds: listRepo, sharedInRepositoryList: listRepo.includes(shared), sharedLookupStatus: lookup.status, attachment: add, outsideLookupStatus: outsideLookup.status, outsideAttachment: outsideAdd, nonMemberReadStatus: outsiderRead.status };
    });
    await step('native issue label routes also address PRs; existing ordinary-Issue service rejects them', async () => {
      assert.equal((await send(root + '/branches', owner, 'POST', { new_branch_name: 'label-pr', old_branch_name: 'main' })).status, 201);
      assert.equal((await send(root + '/contents/label-probe.txt', owner, 'POST', { branch: 'label-pr', message: 'Disposable PR fixture', content: Buffer.from('fixture\n').toString('base64') })).status, 201);
      const pr = await service.open(owner, repo, 'pulls', { title: 'Disposable label PR', body: '', base: 'main', head: 'label-pr' }) as PullRequest;
      const native = await send(root + `/issues/${pr.number}`, owner); assert.equal(native.status, 200); assert.ok(native.data.pull_request);
      await assert.rejects(service.detail(owner, repo, 'issues', pr.number), (e: unknown) => e instanceof PortalError && e.status === 404);
      const attachment = await mutate(root + `/issues/${pr.number}/labels`, anchor, 'POST');
      observations.pullNumber = { number: pr.number, nativeIssueContainsPullMetadata: true, ordinaryIssueServiceStatus: 404, nativeLabelAttachment: attachment };
    });
    await step('name/description UTF-8 byte boundaries, color formats and duplicate names observed', async () => {
      const inputCases = [
        { key: 'ascii-approved-boundary', name: 'n'.repeat(50), description: 'd'.repeat(200), color: '00aabb' },
        { key: 'unicode-approved-boundary', name: '界'.repeat(16) + 'ab', description: '界'.repeat(66) + 'ab', color: 'AABBCC' },
        { key: 'beyond-portal-name-boundary', name: 'n'.repeat(51), description: '', color: '00aabb' },
        { key: 'beyond-portal-description-boundary', name: 'description-201', description: 'd'.repeat(201), color: '00aabb' },
        { key: 'blank-name', name: '', description: '', color: '00aabb' },
        { key: 'whitespace-name', name: '   ', description: '', color: '00aabb' },
        { key: 'padded-name', name: ' padded-name ', description: '', color: '00aabb' },
        { key: 'control-in-name', name: 'control\nname', description: '', color: '00aabb' },
        { key: 'control-in-description', name: 'control-description', description: 'a\u0000b', color: '00aabb' },
        { key: 'hash-color', name: 'hash-color', description: '', color: '#00aabb' },
        { key: 'invalid-color', name: 'invalid-color', description: '', color: 'zzzzzz' },
        { key: 'short-color', name: 'short-color', description: '', color: 'abc' },
        { key: 'duplicate-initial', name: 'duplicate-name', description: '', color: '00aabb' },
        { key: 'duplicate-repeated', name: 'duplicate-name', description: '', color: '00aabb' }
      ];
      const results = [];
      for (const c of inputCases) {
        const before = await readIds(root + '/labels?limit=100&page=1');
        const r = await send(root + '/labels', owner, 'POST', { name: c.name, description: c.description, color: c.color });
        const after = await readIds(root + '/labels?limit=100&page=1');
        const accepted = r.status === 201;
        if (accepted) { assert.ok(Number.isSafeInteger(r.data.id) && r.data.id > 0); assert.ok(after.includes(r.data.id)); }
        if (c.key.endsWith('approved-boundary')) assert.equal(r.status, 201);
        results.push({ case: c.key, status: r.status, submittedNameBytes: Buffer.byteLength(c.name), submittedDescriptionBytes: Buffer.byteLength(c.description), addedIds: after.filter(id => !before.includes(id)), removedIds: before.filter(id => !after.includes(id)), ...(accepted ? { returnedNameBytes: Buffer.byteLength(r.data.name), returnedDescriptionBytes: Buffer.byteLength(r.data.description), namePreserved: r.data.name === c.name, descriptionPreserved: r.data.description === c.description, normalizedColor: r.data.color } : {}) });
      }
      observations.inputCases = results;
    });
    await step('archived repository label writes checked against actual post-operation state', async () => {
      const spare = await createLabel(root, 'archive-spare');
      const archived = await send(root, owner, 'PATCH', { archived: true }); assert.equal(archived.status, 200);
      assert.equal((await adapter.repo(owner, repo.id)).archived, true);
      const before = await readIds(root + '/labels?limit=100&page=1');
      const create = await send(root + '/labels', owner, 'POST', { name: 'after-archive', color: '00aabb' });
      const after = await readIds(root + '/labels?limit=100&page=1');
      const add = await mutate(baseLabels, spare, 'POST'), remove = await mutate(baseLabels, anchor, 'DELETE');
      observations.archivedRepository = { archived: true, createStatus: create.status, createdIds: after.filter(id => !before.includes(id)), add, remove, finalIssueLabelIds: await readIds(baseLabels) };
    });
    probeCompleted = true;
    return 'issue label independent boundary investigation completed; product remains NO_GO';
  } catch (error) {
    observations.failure = { phase, type: error instanceof Error ? error.name : 'UnknownError' };
    throw error;
  } finally {
    writeFileSync(path.join(work, 'issue-label-boundaries.json'), JSON.stringify({ scope: 'ISSUE_LABEL_BOUNDARIES_ONLY', probeCompleted, productDecision: 'NO_GO_FROM_APPROVED_PAGINATION_GATE', productImplemented: false, productionEnabled: false, checks, observations, traffic, notRun: ['product routes/service tests', 'new OAuth acceptance', 'full integration', 'browser suite'] }, null, 2));
  }
}
