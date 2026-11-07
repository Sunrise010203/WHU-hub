// Fresh disposable fixture only. No product endpoint is enabled by this investigation.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Repository } from '../shared/contracts';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { inspectLabelSet, inspectLabelPagination } from './issue-label-probe';

export async function verifyIssueLabelCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, unknown> = {}, reasons: string[] = [];
  const deferred = ['organization/shared and scoped/exclusive/archive label semantics', 'archived repository rejection', 'PR number separation', 'native length/duplicate-name boundaries', 'product routes/service tests', 'new portal OAuth acceptance'];
  const traffic: Array<{ method: string; path: string; status: number }> = [];
  let phase = 'setup', decision = 'NOT_COMPLETED', probeCompleted = false;
  const rootOf = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const send = async (url: string, actor: Identity, method = 'GET', body?: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + url, { method, headers: { Authorization: `Bearer ${actor.accessToken}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    traffic.push({ method, path: url, status: r.status });
    let size = 0; const chunks: Uint8Array[] = [], reader = r.body?.getReader();
    if (reader) for (;;) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('Probe response exceeds 4MiB'); } chunks.push(chunk.value); }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    const data = text ? JSON.parse(text) : undefined;
    return { status: r.status, data, headers: r.headers };
  };
  const step = async (label: string, run: () => Promise<void>) => { phase = label; await run(); checks.push(label); console.log(`PASS B label observation: ${label}`); };
  try {
    observations.version = (await send('/api/v1/version', owner)).data.version;
    const schema = await send('/swagger.v1.json', owner); assert.equal(schema.status, 200);
    const declaredParams: Record<string, string[]> = {};
    for (const p of ['/repos/{owner}/{repo}/labels', '/repos/{owner}/{repo}/issues/{index}/labels']) declaredParams[p] = schema.data.paths[p].get.parameters.map((v: { name: string }) => v.name);
    observations.schemaGetParameters = declaredParams;
    const repo = await service.create(owner, { name: 'isolated-labels', description: 'Disposable label gate', visibility: 'private' });
    const foreign = await service.create(owner, { name: 'isolated-labels-other', description: 'Disposable foreign label', visibility: 'private' });
    const root = rootOf(repo), otherRoot = rootOf(foreign);
    observations.repoIds = { target: repo.id, other: foreign.id };
    const labels = async (actor: Identity, suffix = '/labels') => send(root + suffix, actor);
    const labelIds = (r: Awaited<ReturnType<typeof send>>) => { assert.equal(r.status, 200); assert.ok(Array.isArray(r.data)); return r.data.map((v: { id: number }) => v.id).sort((a: number, b: number) => a - b); };
    const checkSet = async (actor: Identity, suffix: string, expected: number[]) => { const r = await labels(actor, suffix); return inspectLabelSet(r.status, r.data, expected); };
    await step('empty repository label list and private permission boundary', async () => {
      await checkSet(owner, '/labels', []);
      assert.equal((await labels(member)).status, 404);
      await service.setMember(owner, repo, member.user.login, 'read');
      assert.equal((await adapter.repo(member, repo.id)).permissions.write, false);
      await checkSet(member, '/labels', []);
    });
    const issue = await service.open(member, repo, 'issues', { title: 'Disposable author permission fixture', body: '' });
    const second = await service.open(owner, repo, 'issues', { title: 'Disposable unchanged issue', body: '' });
    const suffix = `/issues/${issue.number}/labels`;
    const snapshot = async () => { const r = await send(root + `/issues/${issue.number}`, owner); assert.equal(r.status, 200); return { title: r.data.title, body: r.data.body, state: r.data.state }; };
    const issueBefore = await snapshot();
    await step('read-only issue author cannot create labels', async () => {
      const denied = await send(root + '/labels', member, 'POST', { name: 'denied', color: '00aabb' });
      assert.ok([403, 404].includes(denied.status));
      observations.readOnlyCreateStatus = denied.status;
      await checkSet(member, suffix, []);
    });
    await service.setMember(owner, repo, member.user.login, 'write');
    assert.equal((await adapter.repo(member, repo.id)).permissions.write, true);
    const create = async (base: string, name: string, actor: Identity) => { const r = await send(base + '/labels', actor, 'POST', { name, color: '00aabb', description: '', exclusive: false, is_archived: false }); assert.equal(r.status, 201); return inspectLabelSet(200, [r.data], [r.data.id])[0]; };
    const one = await create(root, 'bug', member), two = await create(root, 'area / 中文 & test', owner), three = await create(root, 'triage', owner), alien = await create(otherRoot, 'foreign', owner);
    const ids = [one.id, two.id, three.id]; observations.labelIds = { local: ids, foreign: alien.id };
    await step('writer creates labels and single-label operations preserve other state', async () => {
      await checkSet(member, '/labels', ids);
      for (const id of ids) { const r = await send(root + suffix, member, 'POST', { labels: [id] }); inspectLabelSet(r.status, r.data, ids.slice(0, ids.indexOf(id) + 1)); }
      const duplicate = await send(root + suffix, member, 'POST', { labels: [one.id] }); inspectLabelSet(duplicate.status, duplicate.data, ids);
      assert.equal((await send(root + suffix + '/' + three.id, member, 'DELETE')).status, 204);
      await checkSet(member, suffix, [one.id, two.id]);
      const absentRemoval = await send(root + suffix + '/' + three.id, member, 'DELETE');
      observations.removeAbsentStatus = absentRemoval.status; assert.ok([204, 404].includes(absentRemoval.status));
      await checkSet(member, suffix, [one.id, two.id]);
      assert.deepEqual(await snapshot(), issueBefore); await checkSet(owner, `/issues/${second.number}/labels`, []);
    });
    await step('cross-repository label ID does not change the target binding', async () => {
      const lookup = await send(root + '/labels/' + alien.id, owner);
      const attach = await send(root + suffix, member, 'POST', { labels: [alien.id] });
      observations.foreignLabel = { lookupStatus: lookup.status, attachStatus: attach.status, afterIds: labelIds(await labels(owner, suffix)) };
      assert.ok([403, 404].includes(lookup.status));
      await checkSet(owner, suffix, [one.id, two.id]);
      const missing = await send(root + '/labels/99999999', owner); assert.equal(missing.status, 404);
      const missingIssue = await send(root + '/issues/99999999/labels', owner); assert.equal(missingIssue.status, 404);
    });
    await service.setMember(owner, repo, member.user.login, 'read');
    await step('read-only author add/remove denied and revoke removes read access', async () => {
      const add = await send(root + suffix, member, 'POST', { labels: [three.id] });
      const remove = await send(root + suffix + '/' + one.id, member, 'DELETE');
      assert.ok([403, 404].includes(add.status)); assert.ok([403, 404].includes(remove.status));
      await checkSet(owner, suffix, [one.id, two.id]);
      observations.readOnlyAuthorWriteStatuses = { add: add.status, remove: remove.status };
      await service.setMember(owner, repo, member.user.login, null);
      const repoDenied = await labels(member), issueDenied = await labels(member, suffix);
      assert.equal(repoDenied.status, 404); assert.equal(issueDenied.status, 404);
      observations.revokedReadStatuses = { repositoryLabels: repoDenied.status, issueLabels: issueDenied.status };
    });
    await step('repository and issue label pagination observed independently', async () => {
      const pages: Record<string, unknown> = {};
      for (const [kind, endpoint, expected] of [['repository', '/labels', ids], ['issue', suffix, [one.id, two.id]]] as const) {
        const responses = [];
        for (let page = 1; page <= expected.length + 1; page++) responses.push(await labels(owner, endpoint + `?page=${page}&limit=1`));
        const result = inspectLabelPagination(responses, [...expected]);
        pages[kind] = { ...result, pageSize: 1, linkHeaderPresent: responses[0].headers.has('link') };
        if (!result.supported) reasons.push(`${kind} label GET does not provide the approved native pagination boundary`);
      }
      observations.pagination = pages;
    });
    // A different native version passing this necessary gate must not accidentally become GO.
    if (!reasons.length) throw new Error('Pagination gate passed; implement the deferred gates before making a capability decision');
    decision = 'NO_GO'; probeCompleted = true;
    return 'issue label native gate completed: NO_GO (not product acceptance)';
  } catch (error) {
    observations.failure = { phase, type: error instanceof Error ? error.name : 'UnknownError' };
    throw error;
  } finally {
    writeFileSync(path.join(work, 'issue-label-capabilities.json'), JSON.stringify({ scope: 'ISSUE_LABEL_NATIVE_GATE_ONLY', probeCompleted, decision, checks, observations, reasons, deferred: deferred.map(name => ({ name, status: 'NOT_RUN' })), productImplemented: false, productionEnabled: false, traffic }, null, 2));
  }
}
