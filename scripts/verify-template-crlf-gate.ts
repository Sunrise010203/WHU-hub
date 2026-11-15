import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareMarkdownIssueFixture } from './verify-markdown-issue-apply-gate';

export async function prepareTemplateCrlfFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const f = await prepareMarkdownIssueFixture(adapter, service, owner, member);
  const header = ['---', 'name: CRLF report', 'about: |-', '  First line', '  Second line', 'title: "[CRLF] "', 'labels: bug, triage', 'assignees: ' + owner.user.login, 'ref: main', '---', ''];
  const body = '## Reproduction\r\nDescribe 测试.\r\n---\r\nThis separator belongs to the body.\r\n';
  const source = header.join('\r\n') + body, lfSource = header.join('\n') + body;
  const replace = async (content: string) => {
    const old = await f.send('/contents/' + f.fileName + '?ref=main');
    await f.send('/contents/' + f.fileName, 'PUT', { branch: 'main', sha: old.sha, message: 'Synthetic CRLF template compatibility', content: Buffer.from(content).toString('base64') });
  };
  return { ...f, source, lfSource, body, replace };
}

export async function verifyTemplateCrlfGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  try {
    const f = await prepareTemplateCrlfFixture(adapter, service, owner, member);
    for (const [name, source] of [['scalar', f.lfSource], ['sequence', f.lfSource.replace('labels: bug, triage', 'labels: [bug, triage]').replace('assignees: ' + owner.user.login, 'assignees: [' + owner.user.login + ']')]] as const) {
      await f.replace(source); const lf = (await f.send('/issue_templates')).find((r: any) => r.file_name === f.fileName);
      assert.deepEqual(lf.labels, ['bug', 'triage']); assert.deepEqual(lf.assignees, [owner.user.login]); assert.equal(lf.about, 'First line\nSecond line'); assert.equal(lf.title, '[CRLF] '); assert.equal(lf.ref, 'refs/heads/main'); assert.equal(lf.content, f.body);
      const crlfSource = source.slice(0, source.indexOf('## Reproduction')).replaceAll('\n', '\r\n') + f.body;
      await f.replace(crlfSource); const crlf = (await f.send('/issue_templates')).find((r: any) => r.file_name === f.fileName);
      assert.equal(crlf.content, crlfSource); assert.equal(crlf.labels, null); assert.equal(crlf.assignees, null);
      const stored = await f.send('/contents/' + f.fileName + '?ref=main'); assert.equal(Buffer.from(stored.content, 'base64').toString(), crlfSource);
      observations[name] = { lf, crlf, sourceBytes: Buffer.byteLength(crlfSource), sourcePreserved: true };
      checks.push(name + ' hints and block description parse with LF but complete CRLF remains native fallback; independent source unchanged');
    }
    await f.replace('---\nname: Minimal\nabout: Plain\n---\n' + f.body);
    const minimal = (await f.send('/issue_templates')).find((r: any) => r.file_name === f.fileName);
    assert.equal(minimal.title, ''); assert.equal(minimal.ref, 'refs/heads/'); assert.equal(minimal.labels, null); assert.equal(minimal.assignees, null); observations.minimal = minimal;
    await f.replace('---\n---\n' + f.body); observations.emptyHeader = (await f.send('/issue_templates')).find((r: any) => r.file_name === f.fileName);
    await f.replace(f.source); const refs = await f.send('/git/refs');
    const read = await adapter.request<any>(f.root + '/issue_templates', member); assert.equal(read.status, 200); assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false);
    await service.setMember(owner, f.repo, member.user.login, null);
    await assert.rejects(adapter.request(f.root + '/issue_templates', member), (e: any) => e.status === 404);
    assert.deepEqual(await f.send('/issues/' + f.preserved.number), f.preserved); assert.deepEqual(await f.send('/git/refs'), refs);
    checks.push('real read-only member and membership revocation enforced; existing Issue and refs preserved');
    completed = true; return `CRLF template native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'template-crlf-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY', realOAuth: false }, null, 2)); }
}
