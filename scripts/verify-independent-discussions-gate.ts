import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

// This is evidence about the installed binary, not a claim about all Gitea versions.
export async function verifyIndependentDiscussionsGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], evidence: Record<string, any> = {}; let completed = false;
  const repo = await service.create(owner, { name: 'independent-discussions', description: '', visibility: 'private' });
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const call = async (suffix: string, actor = owner, method = 'GET', body?: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + suffix, { method, headers: { Authorization: 'Bearer ' + actor.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000), redirect: 'manual' });
    const text = await r.text(); return { status: r.status, text };
  };
  try {
    const version = await call('/api/v1/version'); assert.equal(version.status, 200); evidence.version = JSON.parse(version.text);
    const schema = await call('/swagger.v1.json'); assert.equal(schema.status, 200); writeFileSync(path.join(work, 'discussions-swagger.json'), schema.text);
    const parsed = JSON.parse(schema.text);
    evidence.discussionPaths = Object.keys(parsed.paths).filter(k => /discussion|answer|categor/i.test(k));
    evidence.discussionDefinitions = Object.keys(parsed.definitions).filter(k => /discussion|answer|categor/i.test(k));
    assert.deepEqual(evidence.discussionPaths, []); assert.deepEqual(evidence.discussionDefinitions, []);
    evidence.repoDiscussionFields = Object.keys(parsed.definitions.Repository.properties).filter(k => /discussion/i.test(k)); assert.deepEqual(evidence.repoDiscussionFields, []);
    checks.push('installed binary version and complete advertised schema have no independent discussion category topic or answer contract');
    evidence.routes = [];
    for (const suffix of ['/discussions', '/discussions/categories', '/discussions/1', '/discussion_categories']) {
      const r = await call(root + suffix); evidence.routes.push({ suffix, status: r.status }); assert.equal(r.status, 404);
    }
    const actual = await call(root); assert.equal(actual.status, 200); evidence.repositoryKeys = Object.keys(JSON.parse(actual.text)).sort(); assert.ok(!evidence.repositoryKeys.includes('has_discussions'));
    checks.push('existing owner-authorized repository has no tested independent discussion routes or repository discussion unit field; ordinary Issue routes are not a substitute');
    const patch = await call(root, owner, 'PATCH', { has_issues: false, has_pull_requests: false }); assert.equal(patch.status, 200);
    await service.setMember(owner, repo, member.user.login, 'read');
    const read = await adapter.repo(member, repo.id); assert.equal(read.permissions.read, true); assert.equal(read.permissions.write, false); assert.equal(read.permissions.admin, false); assert.equal(read.issuesEnabled, false); assert.equal(read.pullsEnabled, false); assert.ok(read.createdAt && Number.isFinite(Date.parse(read.createdAt)));
    evidence.binding = { id: read.id, createdAt: read.createdAt, ownerId: read.ownerId }; checks.push('real read-only collaborator still has repository authorization and creation binding with both Issue and PR units disabled');
    await service.setMember(owner, repo, member.user.login, null); const denied = await call('/api/v1/repositories/' + repo.id, member); assert.equal(denied.status, 404); evidence.revokedStatus = denied.status;
    checks.push('real repository membership revocation removes the authorization authority used by independent local Discussions');
    completed = true;
  } finally { writeFileSync(path.join(work, 'independent-discussions-native.json'), JSON.stringify({ completed, checks, evidence, scope: 'INSTALLED_BINARY_NATIVE_EXPLORATION', productAcceptance: false, realOAuth: false }, null, 2)); }
  return `Independent Discussions native: ${checks.length} groups`;
}
