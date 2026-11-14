import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueTemplatesFixture } from './verify-issue-templates-gate';

export async function prepareMarkdownIssueFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, multiline = false) {
  const f = await prepareIssueTemplatesFixture(adapter, service, owner, member), fileName = '.gitea/ISSUE_TEMPLATE/bug.md';
  for (const name of ['bug', 'triage']) await f.send('/labels', 'POST', { name, color: 'ff0000' });
  const crlfSource = ['---', 'name: Bug report', 'about: Fictional Markdown report', 'title: "[Bug] "', 'labels: bug, triage', 'assignees: ' + owner.user.login, 'ref: main', '---', '## Reproduction', 'Describe 测试.', ''].join('\r\n');
  const about = 'Fictional Markdown report\nSecond line\t<em>plain text</em> https://example.invalid/not-fetched';
  const source = crlfSource.slice(0, crlfSource.indexOf('## Reproduction')).replaceAll('\r\n', '\n').replace('about: Fictional Markdown report', multiline ? 'about: |-\n  ' + about.replaceAll('\n', '\n  ') : 'about: Fictional Markdown report') + '## Reproduction\r\nDescribe 测试.\r\n';
  const old = await f.send('/contents/' + fileName + '?ref=main');
  await f.send('/contents/' + fileName, 'PUT', { branch: 'main', sha: old.sha, message: 'Synthetic CRLF frontmatter discovery', content: Buffer.from(crlfSource).toString('base64') });
  const crlfTemplate = (await f.send('/issue_templates')).find((t: any) => t.file_name === fileName), current = await f.send('/contents/' + fileName + '?ref=main');
  await f.send('/contents/' + fileName, 'PUT', { branch: 'main', sha: current.sha, message: 'Synthetic LF frontmatter with CRLF Markdown body', content: Buffer.from(source).toString('base64') });
  if (multiline) {
    const file = '.gitea/ISSUE_TEMPLATE/form.yaml', old = await f.send('/contents/' + file + '?ref=main');
    const content = f.form.replace('description: A structured Issue form', 'description: |-\n  First form line\n  Second form line').replaceAll('\n', '\r\n');
    await f.send('/contents/' + file, 'PUT', { branch: 'main', sha: old.sha, message: 'Synthetic CRLF YAML multiline description', content: Buffer.from(content).toString('base64') });
  }
  const templates = await f.send('/issue_templates'), template = templates.find((t: any) => t.file_name === fileName);
  const preserved = await f.send('/issues', 'POST', { title: 'Preserved Issue', body: 'SYNTHETIC-PRESERVED' });
  return { ...f, source, fileName, template, crlfTemplate, preserved, about, formTemplate: templates.find((t: any) => t.file_name.endsWith('/form.yaml')) };
}

export async function verifyMarkdownIssueApplyGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const f = await prepareMarkdownIssueFixture(adapter, service, owner, member, true);
  const post = async (payload: { title: string; body: string }) => {
    const r = await fetch(adapter.config.giteaUrl + f.root + '/issues', { method: 'POST', redirect: 'manual', headers: { Authorization: 'Bearer ' + member.accessToken, 'Content-Type': 'application/json', 'If-Match': '"wrong"' }, body: JSON.stringify(payload) });
    return { status: r.status, data: await r.json() };
  };
  try {
    const refs = await f.send('/git/refs'); observations.template = f.template; observations.crlfFrontmatter = f.crlfTemplate;
    observations.formTemplate = f.formTemplate;
    assert.equal(f.template.about, f.about); assert.equal(f.formTemplate.about, 'First form line\nSecond form line');
    assert.equal(Buffer.from((await f.send('/contents/' + f.fileName + '?ref=main')).content, 'base64').toString(), f.source);
    checks.push('native LF Markdown block description and CRLF YAML form description are multiline text; source and native metadata are independently checked');
    assert.equal(f.crlfTemplate.labels, null); assert.ok(f.crlfTemplate.content.startsWith('---\r\n'));
    assert.deepEqual(f.template.labels, ['bug', 'triage']); assert.deepEqual(f.template.assignees, [owner.user.login]); assert.equal(f.template.ref, 'refs/heads/main');
    assert.equal(f.template.content, '## Reproduction\r\nDescribe 测试.\r\n'); assert.equal((await adapter.repo(member, f.repo.id)).permissions.write, false);
    checks.push('native Markdown frontmatter is separated from UTF8 CRLF content with actual existing label assignee and ref hints');
    const payload = { title: 'Edited 测试 report', body: f.template.content + '\r\nExplicit edited **Markdown**.\r\n' };
    observations.created = await post(payload); assert.equal(observations.created.status, 201); const issue = observations.created.data;
    assert.equal(issue.title, payload.title); assert.equal(issue.body, payload.body); assert.equal(issue.user.id, member.user.id); assert.equal(issue.state, 'open');
    assert.deepEqual(issue.labels, []); assert.equal(issue.assignees, null); assert.equal(issue.ref, '');
    assert.equal((await f.send('/issues/' + issue.number)).body, payload.body); assert.deepEqual(await f.send('/git/refs'), refs);
    checks.push('read member creates explicitly edited Markdown as ordinary Issue title/body only without applying native hints or changing refs');
    observations.repeated = await post(payload); assert.equal(observations.repeated.status, 201); assert.notEqual(observations.repeated.data.id, issue.id);
    observations.emptyBody = await post({ title: 'Explicit empty body', body: '' }); assert.equal(observations.emptyBody.status, 201); assert.equal(observations.emptyBody.data.body, '');
    checks.push('same explicit request and wrong If-Match duplicate creation; explicit empty body is supported, no native idempotency or CAS');
    await f.send('', 'PATCH', { archived: true }); observations.archived = await post(payload); await f.send('', 'PATCH', { archived: false });
    await f.send('', 'PATCH', { has_issues: false }); observations.disabled = await post(payload); await f.send('', 'PATCH', { has_issues: true });
    await service.setMember(owner, f.repo, member.user.login, null); observations.revoked = await post(payload); assert.equal(observations.revoked.status, 404);
    assert.deepEqual(await f.send('/issues/' + f.preserved.number), f.preserved); assert.deepEqual(await f.send('/git/refs'), refs);
    checks.push('archive and disabled-unit statuses recorded, actual revocation denies creation, original Issue and refs remain intact');
    completed = true; return `Markdown Issue application native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'markdown-issue-apply-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
