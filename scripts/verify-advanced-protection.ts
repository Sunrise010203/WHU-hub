// Disposable fictional instance only. Review POSTs below are explicit fixtures, never portal writes.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyAdvancedProtection(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, codeowner: Identity, reader: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let complete = false;
  const send = async (suffix: string, actor = owner, body?: unknown, method = body === undefined ? 'GET' : 'POST') => adapter.request<any>('/api/v1' + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const raw = async (suffix: string, actor: Identity, body?: unknown, method = body === undefined ? 'GET' : 'POST') => { const r = await fetch(adapter.config.giteaUrl + '/api/v1' + suffix, { method, headers: { Authorization: 'Bearer ' + actor.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(10000) }); const text = await r.text(); return { status: r.status, body: text ? JSON.parse(text) : null }; };
  const step = async (label: string, fn: () => Promise<void>) => { await fn(); checks.push(label); console.log('PASS advanced protection native: ' + label); };
  try {
    const schema = (await adapter.request<any>('/swagger.v1.json', owner)).data;
    writeFileSync(path.join(work, 'advanced-protection-schema.json'), JSON.stringify({ paths: Object.fromEntries(Object.entries(schema.paths).filter(([p]) => /branch_protections/.test(p))), definitions: Object.fromEntries(Object.entries(schema.definitions).filter(([n]) => /BranchProtection/.test(n))) }, null, 2));
    const repo = await service.create(owner, { name: 'advanced-protection-native', description: 'Disposable native enforcement fixture', visibility: 'private' }), root = `/repos/${repo.owner}/${repo.name}`;
    await service.setMember(owner, repo, codeowner.user.login, 'write'); await service.setMember(owner, repo, reader.user.login, 'read');
    await send(root + '/contents/.gitea/CODEOWNERS', owner, { branch: 'main', message: 'Explicit synthetic codeowners', content: Buffer.from('* @' + codeowner.user.login + '\n').toString('base64') });
    const topic = async (name: string) => {
      await send(root + '/branches', owner, { new_branch_name: name, old_branch_name: 'main' });
      const head = (await send(root + '/contents/' + name + '.txt', owner, { branch: name, message: 'Unsigned synthetic API commit', content: Buffer.from(name + '\n').toString('base64') })).data.commit.sha;
      let pr = (await send(root + '/pulls', owner, { title: name, body: '', base: 'main', head: name })).data;
      // Wait for the new fixture's asynchronous Git mergeability calculation using GET only.
      // Never repeat a failed merge write to make a gate pass.
      for (let i = 0; pr.mergeable !== true; i++) { if (i === 80) throw Error('Fixture mergeability did not become ready'); await new Promise(r => setTimeout(r, 250)); pr = (await send(root + '/pulls/' + pr.number)).data; }
      return { head, pr };
    };
    const merge = (n: number, sha: string) => raw(root + `/pulls/${n}/merge`, owner, { do: 'merge', head_commit_id: sha, force_merge: false, merge_when_checks_succeed: false, delete_branch_after_merge: false });
    const rule = (await send(root + '/branch_protections', owner, { rule_name: 'main', enable_push: false, enable_force_push: false, enable_status_check: false, required_approvals: 0, dismiss_stale_approvals: true, block_on_rejected_reviews: true, block_admin_merge_override: true, block_on_codeowner_reviews: true, require_signed_commits: false })).data;
    observations.createdRule = rule; console.log('Native protection fields: ' + Object.keys(rule).join(','));
    await step('CODEOWNERS blocks missing and nonowner approval then accepts exact owner approval', async () => {
      const { head, pr } = await topic('codeowner-topic');
      const missing = await merge(pr.number, head); observations.codeownerMissing = missing; assert.ok([405, 409].includes(missing.status), JSON.stringify(missing));
      await send(root + `/pulls/${pr.number}/reviews`, reader, { event: 'APPROVED', commit_id: head, body: 'Explicit nonowner approval fixture' });
      const nonowner = await merge(pr.number, head); observations.codeownerNonowner = nonowner; assert.ok([405, 409].includes(nonowner.status), JSON.stringify(nonowner));
      await send(root + `/pulls/${pr.number}/reviews`, codeowner, { event: 'APPROVED', commit_id: head, body: 'Explicit codeowner approval fixture' });
      const approved = await merge(pr.number, head); observations.codeownerApproved = approved; assert.ok([200, 204].includes(approved.status), JSON.stringify(approved));
    });
    await step('signature rejection observed; positive release receipt remains a separate NO_GO', async () => {
      const before = (await send(root + '/branch_protections/main')).data;
      await send(root + '/branch_protections/main', owner, { block_on_codeowner_reviews: false, require_signed_commits: true }, 'PATCH');
      const signedRule = (await send(root + '/branch_protections/main')).data; observations.signatureRule = signedRule;
      assert.equal(signedRule.require_signed_commits, true); assert.equal(signedRule.enable_push, before.enable_push); assert.equal(signedRule.block_admin_merge_override, true);
      const { head, pr } = await topic('signed-topic');
      observations.unsignedCommit = (await send(root + '/git/commits/' + head)).data.verification;
      const denied = await merge(pr.number, head); observations.unsignedRejected = denied; assert.ok([405, 409].includes(denied.status), JSON.stringify(denied));
      await send(root + '/branch_protections/main', owner, { require_signed_commits: false }, 'PATCH');
      const accepted = await merge(pr.number, head); observations.unsignedAcceptedAfterDisabling = accepted;
      observations.signatureDecision = [200, 204].includes(accepted.status) ? 'UNSIGNED_RELEASE_ONLY_NOT_SIGNATURE_TRUST' : 'NO_GO_RELEASE_RECEIPT_NOT_PROVEN';
      // Signature writes remain outside the product even if this observation later succeeds.
    });
    await step('admin-only mutation and exact-rule pagination/patch preservation are verified', async () => {
      observations.writerPatch = await raw(root + '/branch_protections/main', codeowner, { require_signed_commits: true }, 'PATCH');
      observations.readerPatch = await raw(root + '/branch_protections/main', reader, { require_signed_commits: true }, 'PATCH');
      assert.ok([403, 404].includes(observations.writerPatch.status)); assert.ok([403, 404].includes(observations.readerPatch.status));
      const one = (await send(root + '/branch_protections?page=1&limit=1')).data, two = (await send(root + '/branch_protections?page=2&limit=1')).data; observations.pagination = { one, two };
      assert.equal(one.length, 1); assert.deepEqual(two, one); // Native list is complete, not paginated.
      observations.finalRule = (await send(root + '/branch_protections/main')).data;
    });
    complete = true; return `Advanced protection: CODEOWNERS enforcement and admin gates; signature observations are NOT product GO`;
  } finally { writeFileSync(path.join(work, 'advanced-protection-native-report.json'), JSON.stringify({ isolated: true, checks, observations, decision: complete ? 'GO_CODEOWNER_CONFIGURATION_ONLY' : 'INCOMPLETE', portalOAuth: false, unsupported: ['signature policy mutation', 'Git/SSH enforcement signoff', 'positive signed commit trust chain', 'trusted CI publishers', 'merge queue'] }, null, 2)); }
}
