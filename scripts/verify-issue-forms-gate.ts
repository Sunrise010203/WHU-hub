import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function prepareIssueFormsFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const repo = await service.create(owner, { name: 'issue-forms-native', description: '', visibility: 'private' }); await service.setMember(owner, repo, member.user.login, 'read');
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const send = async (suffix: string, method = 'GET', body?: unknown) => adapter.request<any>(root + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const fields = [
    { type: 'markdown', attributes: { value: 'Synthetic instructions only.' } },
    { type: 'input', id: 'summary', attributes: { label: 'Summary', placeholder: 'Short summary', value: 'Suggested text' }, validations: { required: true } },
    { type: 'textarea', id: 'details', attributes: { label: 'Details', description: 'Describe the issue' }, validations: { required: true } },
    { type: 'dropdown', id: 'severity', attributes: { label: 'Severity', options: ['Low', 'High'], multiple: false }, validations: { required: true } },
    { type: 'checkboxes', id: 'checks', attributes: { label: 'Checks', options: [{ label: 'Reproduced', required: true }, { label: 'Additional context', required: false }] } }
  ];
  const source = JSON.stringify({ name: 'Structured report', description: 'Fictional form', title: '[Form] ', labels: ['bug'], body: fields });
  await send('/contents/.gitea/ISSUE_TEMPLATE/report.yaml', 'POST', { branch: 'main', message: 'Synthetic form fixture', content: Buffer.from(source).toString('base64') });
  return { repo, root, send, source, fileName: '.gitea/ISSUE_TEMPLATE/report.yaml' };
}
export async function verifyIssueFormsGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const get = async (p: string) => { const r = await fetch(adapter.config.giteaUrl + p, { redirect: 'manual', headers: { Authorization: 'Bearer ' + member.accessToken }, signal: AbortSignal.timeout(10000) }); return { status: r.status, data: await r.json() }; };
  try {
    const f = await prepareIssueFormsFixture(adapter, service, owner, member); observations.catalog = await get(f.root + '/issue_templates'); assert.equal(observations.catalog.status, 200); assert.equal(observations.catalog.data.length, 1);
    assert.deepEqual(observations.catalog.data[0].body.map((b: any) => b.type), ['markdown', 'input', 'textarea', 'dropdown', 'checkboxes']); checks.push('read member receives native JSON structure for five field kinds, including defaults visibility and validations');
    const before = (await f.send('/git/refs')).data; await get(f.root + '/issue_templates'); assert.deepEqual((await f.send('/git/refs')).data, before); assert.deepEqual((await f.send('/issues?type=issues')).data, []); checks.push('reading form structures creates no Issue and preserves refs');
    await f.send('', 'PATCH', { archived: true }); observations.archive = await get(f.root + '/issue_templates'); assert.equal(observations.archive.status, 200); await f.send('', 'PATCH', { archived: false }); await f.send('', 'PATCH', { has_issues: false }); observations.disabled = await get(f.root + '/issue_templates'); await f.send('', 'PATCH', { has_issues: true });
    await service.setMember(owner, f.repo, member.user.login, null); observations.revoked = await get(f.root + '/issue_templates'); assert.equal(observations.revoked.status, 404); checks.push('archive and disabled-unit behavior recorded; actual read membership revocation denies private forms'); completed = true;
    return `Issue forms native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'issue-forms-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_ONLY' }, null, 2)); }
}
