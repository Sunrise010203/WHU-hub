// New fictional native instance only. Reviewer requests are NOT review submissions.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { PortalError } from '../server/domain';

export async function verifyPrReviewerRequests(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, contributor: Identity, reader: Identity, outsider: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, unknown> = {};
  const send = async (suffix: string, actor = owner, body?: unknown, method = body === undefined ? 'GET' : 'POST') => adapter.request<any>('/api/v1' + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const rawStatus = async (suffix: string, actor: Identity, body: unknown, method = 'POST') => {
    const r = await fetch(adapter.config.giteaUrl + '/api/v1' + suffix, { method, headers: { Authorization: `Bearer ${actor.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000) }); await r.body?.cancel(); return r.status;
  };
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS reviewer requests native: ' + label); };
  try {
    const schema = (await adapter.request<any>('/swagger.v1.json', owner)).data;
    const route = schema.paths['/repos/{owner}/{repo}/pulls/{index}/requested_reviewers'];
    observations.schema = { requestedReviewers: route, pull: schema.definitions.PullRequest, editPull: schema.definitions.EditPullRequestOption, reviewerPaths: Object.keys(schema.paths).filter(p => /\/(reviewers|assignees)$/.test(p)), threadPaths: Object.keys(schema.paths).filter(p => /pulls.*(resolve|comments)/.test(p)) };
    writeFileSync(path.join(work, 'pr-reviewer-schema.json'), JSON.stringify(observations.schema, null, 2));
    console.log('Reviewer schema fields: ' + Object.keys(schema.definitions.PullRequest.properties).filter(k => /review|draft|lock/.test(k)).join(','));
    console.log('Edit PR fields: ' + Object.keys(schema.definitions.EditPullRequestOption.properties).join(','));
    assert.ok(route.post && route.delete); assert.ok(schema.definitions.PullRequest.properties.requested_reviewers);
    const repo = await service.create(owner, { name: 'reviewer-native', description: 'Disposable reviewer requests', visibility: 'private' }), root = `/repos/${repo.owner}/${repo.name}`;
    await service.setMember(owner, repo, contributor.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    const base = (await send(root + '/branches/main')).data.commit.id;
    await send(root + '/branches', owner, { new_branch_name: 'topic', old_ref_name: base });
    const changed = (await send(root + '/contents/contribution.txt', owner, { branch: 'topic', content: Buffer.from('fixture\n').toString('base64'), message: 'Fictional reviewer fixture' })).data;
    const pull = (await send(root + '/pulls', owner, { title: 'Native reviewer fixture', body: '', base: 'main', head: 'topic' })).data, pr = root + '/pulls/' + pull.number;
    const read = async () => (await send(pr)).data;
    const initial = await read(); observations.collectionShape = { usersArray: Array.isArray(initial.requested_reviewers), teamsArray: Array.isArray(initial.requested_reviewers_teams), teamsNull: initial.requested_reviewers_teams === null };
    assert.ok(Array.isArray(initial.requested_reviewers_teams) || initial.requested_reviewers_teams === null);
    const list = (p: any) => { assert.ok(Array.isArray(p.requested_reviewers)); return p.requested_reviewers.map((u: any) => ({ id: u.id, login: u.login })); };
    await step('same-repository add/read/remove use PR request collection, not review submission', async () => {
      assert.deepEqual(list(await read()), []);
      observations.addStatus = (await send(pr + '/requested_reviewers', owner, { reviewers: [contributor.user.login] })).status;
      assert.deepEqual(list(await read()), [{ id: contributor.user.id, login: contributor.user.login }]);
      observations.removeStatus = (await send(pr + '/requested_reviewers', owner, { reviewers: [contributor.user.login] }, 'DELETE')).status; assert.deepEqual(list(await read()), []);
    });
    await step('native requester permission and reviewer eligibility observed independently', async () => {
      observations.readOnlyWrite = await rawStatus(pr + '/requested_reviewers', reader, { reviewers: [contributor.user.login] }); assert.equal(observations.readOnlyWrite, 201);
      observations.selfRequest = await rawStatus(pr + '/requested_reviewers', owner, { reviewers: [owner.user.login] });
      observations.readOnlyReviewer = await rawStatus(pr + '/requested_reviewers', owner, { reviewers: [reader.user.login] });
      console.log('Reviewer eligibility: ' + JSON.stringify({ self: observations.selfRequest, readOnlyReviewer: observations.readOnlyReviewer }));
      const current = list(await read()); for (const u of current) await send(pr + '/requested_reviewers', owner, { reviewers: [u.login] }, 'DELETE');
      assert.ok(schema.paths['/repos/{owner}/{repo}/reviewers']?.get);
      const candidates = (await send(root + '/reviewers?page=1&limit=50')).data; assert.ok(Array.isArray(candidates)); observations.candidates = candidates.map((u: any) => ({ id: u.id, login: u.login }));
      assert.ok(!candidates.some((u: any) => u.id === outsider.user.id));
      await assert.rejects(adapter.repo(outsider, repo.id), e => e instanceof PortalError && e.status === 404);
      observations.outsiderRequest = await rawStatus(pr + '/requested_reviewers', owner, { reviewers: [outsider.user.login] });
      await assert.rejects(adapter.repo(outsider, repo.id), e => e instanceof PortalError && e.status === 404);
      const extra = list(await read()); for (const u of extra) await send(pr + '/requested_reviewers', owner, { reviewers: [u.login] }, 'DELETE');
    });
    await step('existing pending line review is not submitted by reviewer requests', async () => {
      const draft = (await send(pr + '/reviews', contributor, { event: 'PENDING', commit_id: changed.commit.sha, body: 'Private native draft fixture', comments: [{ path: 'contribution.txt', new_position: 1, old_position: 0, body: 'UNPUBLISHED-REVIEWER-DRAFT' }] })).data;
      assert.equal(draft.state, 'PENDING'); assert.equal(draft.comments_count, 1);
      await send(pr + '/requested_reviewers', owner, { reviewers: [contributor.user.login] });
      await send(pr + '/requested_reviewers', owner, { reviewers: [contributor.user.login] }, 'DELETE');
      const after = (await send(pr + '/reviews/' + draft.id, contributor)).data; assert.equal(after.state, 'PENDING'); assert.equal(after.comments_count, 1); observations.draftPreserved = { id: draft.id, state: after.state, commentsCount: after.comments_count };
    });
    // Cross-Fork setup is explicit fixture preparation; no product import/compare fallback.
    const accepted = (await send(root + '/forks', contributor, { name: 'reviewer-native-fork' })).data;
    const fork = await adapter.repo(contributor, accepted.id), source = `/repos/${fork.owner}/${fork.name}`;
    for (let i = 0; i < 40; i++) { try { if ((await send(source + '/branches/main', contributor)).data.commit.id) break; } catch { /* Fixture readiness only. */ } if (i === 39) throw Error('Fresh reviewer Fork not ready'); await new Promise(resolve => setTimeout(resolve, 250)); }
    await send(source + '/contents/fork.txt', contributor, { branch: 'main', content: Buffer.from('fixture\n').toString('base64'), message: 'Fork reviewer fixture' });
    await send(source, contributor, { has_pull_requests: false }, 'PATCH');
    const fp = (await send(root + '/pulls', contributor, { title: 'Cross Fork reviewer fixture', body: '', base: 'main', head: `${contributor.user.login}:main` })).data;
    await step('direct Fork request/remove uses target PR, preserves original PR identities', async () => {
      await send(root + '/pulls/' + fp.number + '/requested_reviewers', owner, { reviewers: [reader.user.login] });
      const current = (await send(root + '/pulls/' + fp.number)).data; assert.equal(current.base.repo.id, repo.id); assert.equal(current.head.repo.id, fork.id); assert.deepEqual(list(current), [{ id: reader.user.id, login: reader.user.login }]);
      await send(root + '/pulls/' + fp.number + '/requested_reviewers', owner, { reviewers: [reader.user.login] }, 'DELETE'); assert.deepEqual(list((await send(root + '/pulls/' + fp.number)).data), []);
    });
    observations.draftSupport = { explicitDraftField: !!schema.definitions.PullRequest.properties.draft, explicitDraftEdit: !!schema.definitions.EditPullRequestOption.properties.draft, implemented: false };
    return `PR reviewer requests: ${checks.length} native groups; NOT review submission or draft PR acceptance`;
  } finally { writeFileSync(path.join(work, 'pr-reviewer-native-report.json'), JSON.stringify({ isolated: true, checks, complete: checks.length === 4, observations, portalOAuth: false }, null, 2)); }
}
