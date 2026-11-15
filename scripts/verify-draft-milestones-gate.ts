// Native evidence only, never a production route or a draft-state substitute.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyDraftMilestonesGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, writer: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const request = async (p: string, method = 'GET', body?: unknown, actor = owner) => {
    const r = await fetch(adapter.config.giteaUrl + p, { method, redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { Authorization: 'Bearer ' + actor.accessToken, 'If-Match': '"wrong"', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const bytes = Buffer.from(await r.arrayBuffer()); return { status: r.status, data: bytes.length ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) : null };
  };
  const ok = async (p: string, method = 'GET', body?: unknown, actor = owner) => { const r = await request(p, method, body, actor); assert.ok(r.status >= 200 && r.status < 300, method + ' ' + p + ': ' + r.status); return r.data; };
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('PASS draft/milestones native: ' + name); };
  try {
    const schema = await ok('/swagger.v1.json'); observations.schema = { createPull: schema.definitions.CreatePullRequestOption, editPull: schema.definitions.EditPullRequestOption, editMilestone: schema.definitions.EditMilestoneOption };
    const repo = await service.create(owner, { name: 'draft-milestones-native', description: '', visibility: 'private' }), root = '/api/v1/repos/' + repo.owner + '/' + repo.name;
    await service.setMember(owner, repo, writer.user.login, 'write'); await ok(root + '/branches', 'POST', { new_branch_name: 'topic', old_branch_name: 'main' }); await ok(root + '/contents/fixture.txt', 'POST', { branch: 'topic', content: Buffer.from('synthetic\n').toString('base64'), message: 'Synthetic fixture' });
    let refs: any[] = [];
    await step('explicit native draft fields and title-derived WIP behavior are observed without fabricating a separate state', async () => {
      const pull = await ok(root + '/pulls', 'POST', { base: 'main', head: 'topic', title: 'Synthetic independent draft request', body: 'PRIVATE-DRAFT', draft: true }, writer), p = root + '/pulls/' + pull.number;
      for (let i = 0; i < 30; i++) { refs = await ok(root + '/git/refs'); if (refs.some(r => r.ref === 'refs/pull/' + pull.number + '/head')) break; await new Promise(resolve => setTimeout(resolve, 100)); }
      assert.ok(refs.some(r => r.ref === 'refs/pull/' + pull.number + '/head')); observations.refsBeforeEdits = refs;
      const project = (r: any) => ({ id: r.id, title: r.title, body: r.body, draft: r.draft, state: r.state, contentVersion: r.content_version, base: r.base.sha, head: r.head.sha });
      observations.draft = { created: project(pull), explicitTrue: project(await ok(p, 'PATCH', { draft: true }, writer)), prefixed: project(await ok(p, 'PATCH', { title: 'WIP: Synthetic independent draft request' }, writer)), explicitFalseOnWip: project(await ok(p, 'PATCH', { draft: false }, writer)), titleOnlyReady: project(await ok(p, 'PATCH', { title: 'Synthetic independent draft request' }, writer)) };
      observations.draft.independentStateEstablished = observations.draft.created.draft === true && observations.draft.explicitTrue.draft === true && observations.draft.explicitFalseOnWip.draft === false;
      observations.draft.decision = observations.draft.independentStateEstablished ? 'REQUIRES_LIFECYCLE_REVIEW' : 'NO_GO_INDEPENDENT_DRAFT_STATE';
    });
    const milestone = await ok(root + '/milestones', 'POST', { title: 'Synthetic milestone', description: 'Initial description', due_on: '2028-01-02T03:04:05Z' }, writer), p = root + '/milestones/' + milestone.id;
    await step('ordinary writer milestone metadata state and UTC deadline round trips are recorded', async () => {
      observations.milestone = { created: milestone, edited: await request(p, 'PATCH', { title: 'Edited milestone', description: 'Edited description', due_on: '2028-06-07T08:09:10Z', state: 'closed' }, writer) };
      observations.milestone.after = await ok(p); assert.equal(observations.milestone.edited.status, 200); assert.equal(observations.milestone.after.title, 'Edited milestone'); assert.equal(observations.milestone.after.state, 'closed');
      observations.milestone.nullClear = await request(p, 'PATCH', { due_on: null }, writer); observations.milestone.afterNull = await ok(p);
      observations.milestone.emptyClear = await request(p, 'PATCH', { due_on: '' }, writer); observations.milestone.afterEmpty = await ok(p);
      observations.milestone.zeroClear = await request(p, 'PATCH', { due_on: '0001-01-01T00:00:00Z' }, writer); observations.milestone.afterZero = await ok(p);
      observations.milestone.reset = await ok(p, 'PATCH', { state: 'open', due_on: '2028-01-02T03:04:05Z' }, writer);
    });
    await step('native cross-repository milestone IDs archive unit and writer revocation are recorded', async () => {
      const foreign = await service.create(owner, { name: 'foreign-milestone', description: '', visibility: 'private' }); observations.crossRepository = await request('/api/v1/repos/' + foreign.owner + '/' + foreign.name + '/milestones/' + milestone.id, 'PATCH', { title: 'Must not alter' });
      await ok(root, 'PATCH', { archived: true }); observations.archived = await request(p, 'PATCH', { description: 'Archived native attempt' }, writer); await ok(root, 'PATCH', { archived: false });
      await ok(root, 'PATCH', { has_issues: false }); observations.disabledUnit = await request(p, 'PATCH', { description: 'Disabled unit native attempt' }, writer); await ok(root, 'PATCH', { has_issues: true });
      await service.setMember(owner, repo, writer.user.login, 'read'); observations.readOnly = await request(p, 'PATCH', { title: 'Read-only denied' }, writer);
      await service.setMember(owner, repo, writer.user.login, null); observations.revoked = await request(p, 'PATCH', { title: 'Revoked denied' }, writer);
      observations.refsAfterEdits = await ok(root + '/git/refs'); assert.deepEqual(observations.refsAfterEdits, refs); observations.refsPreserved = true;
    });
    completed = true; return `Draft PR and milestone native: ${checks.length} groups; inspect independent draft decision, not product acceptance`;
  } finally { writeFileSync(path.join(work, 'draft-milestones-native.json'), JSON.stringify({ completed, checks, observations, nativeOnly: true }, null, 2)); }
}
