import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export const sourceDirectories = ['ISSUE_TEMPLATE', 'issue_template', '.gitea/ISSUE_TEMPLATE', '.gitea/issue_template', '.github/ISSUE_TEMPLATE', '.github/issue_template', '.gitlab/ISSUE_TEMPLATE', '.gitlab/issue_template'];
export const sourceLegacyPaths = ['', '.gitea/', '.github/'].flatMap(prefix => ['ISSUE_TEMPLATE', 'issue_template'].flatMap(name => ['md', 'yaml', 'yml'].map(ext => prefix + name + '.' + ext)));
export async function prepareIssueTemplateSourcesFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const repo = await service.create(owner, { name: 'template-source-proof', description: '', visibility: 'private' });
  await service.setMember(owner, repo, member.user.login, 'read');
  const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const send = async (suffix: string, method = 'GET', body?: unknown, actor = owner) => (await adapter.request<any>(root + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const sources = new Map<string, string>();
  const edit = async (file: string, source: string | null, branch = 'main') => {
    let old: any;
    try { old = await send('/contents/' + file + '?ref=' + branch); } catch (e: any) { if (e.status !== 404) throw e; }
    const body = { branch, message: 'Synthetic template source fixture', ...(old ? { sha: old.sha } : {}), ...(source === null ? {} : { content: Buffer.from(source).toString('base64') }) };
    const result = await send('/contents/' + file, source === null ? 'DELETE' : old ? 'PUT' : 'POST', body);
    if (branch === 'main') { if (source === null) sources.delete(file); else sources.set(file, source); } return result;
  };
  for (const [n, dir] of sourceDirectories.entries()) await edit(dir + '/report.md', `---\nname: Source ${n}\nabout: Synthetic template source\n---\nSynthetic body ${n}.\n`);
  for (const [n, file] of sourceLegacyPaths.entries()) await edit(file, file.endsWith('.md') ? `---\nname: Legacy ${n}\nabout: Legacy native fallback\ntitle: Legacy selected ${n}\n---\nLegacy body ${n}\n` : JSON.stringify({ name: 'Legacy ' + n, description: 'Legacy native fallback', title: 'Legacy selected ' + n, body: [{ type: 'input', attributes: { label: 'Legacy input', value: 'Legacy body ' + n } }] }));
  await edit('.gitea/ISSUE_TEMPLATE/broken.yaml', 'name: [\n');
  await edit('.gitea/ISSUE_TEMPLATE/notes.txt', 'Synthetic unrecognized source, not a template.\r\n');
  await edit('.gitea/ISSUE_TEMPLATE/nested/hidden.md', '---\nname: Nested\nabout: Not a direct template\n---\nNested body.\n');
  const configPaths = ['.gitea/ISSUE_TEMPLATE', '.gitea/issue_template', '.github/ISSUE_TEMPLATE', '.github/issue_template'].flatMap(dir => [dir + '/config.yaml', dir + '/config.yml']);
  return { repo, root, send, edit, sources, configPaths };
}

export async function verifyIssueTemplateSourcesGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const observations: Record<string, any> = {}, checks: string[] = []; let completed = false;
  try {
    observations.version = (await adapter.request('/api/v1/version', owner)).data;
    const spec = (await adapter.request<any>('/swagger.v1.json', owner)).data;
    observations.writeSchema = Object.fromEntries(Object.entries(spec.definitions).filter(([key]) => /^(ChangeFilesOptions|UpdateFileOptions|CreateFileOptions|DeleteFileOptions)$/.test(key)));
    const f = await prepareIssueTemplateSourcesFixture(adapter, service, owner, member);
    const catalog = await f.send('/issue_templates', 'GET', undefined, member);
    observations.catalog = catalog;
    assert.deepEqual(catalog.map((v: any) => v.file_name).sort(), sourceDirectories.map(d => d + '/report.md').sort());
    checks.push('all eight directories contribute; broken YAML unknown extension and nested source are absent from native catalog');
    for (const [n, file] of f.configPaths.entries()) await f.edit(file, JSON.stringify({ blank_issues_enabled: false, contact_links: [{ name: 'Candidate ' + n, url: 'https://example.invalid/' + n, about: 'Synthetic config precedence' }] }));
    observations.configPrecedence = [];
    for (const [n, file] of f.configPaths.entries()) {
      const config = await f.send('/issue_config', 'GET', undefined, member);
      assert.equal(config.contact_links[0].name, 'Candidate ' + n);
      observations.configPrecedence.push({ file, config }); await f.edit(file, null);
    }
    assert.deepEqual(await f.send('/issue_config'), { blank_issues_enabled: true, contact_links: [] });
    await f.edit(f.configPaths[1], '{"blank_issues_enabled":false,"contact_links":[]}');
    await f.edit(f.configPaths[0], 'blank_issues_enabled: [\n');
    observations.invalidFirst = { config: await f.send('/issue_config'), validation: await f.send('/issue_config/validate') };
    assert.equal(observations.invalidFirst.validation.valid, false); assert.equal(observations.invalidFirst.config.blank_issues_enabled, true);
    checks.push('eight config priority candidates and deletion fallback verified; invalid first config does not select valid second source');
    const head = await f.send('/branches/main');
    const commit = await f.send('/git/commits/' + head.commit.id + '?stat=false&verification=false&files=false');
    const tree = await f.send('/git/trees/' + commit.commit.tree.sha + '?recursive=true&per_page=1000&page=1');
    observations.fixedTree = { commitSha: head.commit.id, treeSha: commit.commit.tree.sha, truncated: tree.truncated, total_count: tree.total_count, count: tree.tree.length };
    assert.equal(tree.truncated, false); assert.equal(tree.total_count, tree.tree.length);
    for (const [file, source] of f.sources) {
      const entry = tree.tree.find((v: any) => v.path === file); assert.equal(entry.type, 'blob');
      const blob = await f.send('/git/blobs/' + entry.sha, 'GET', undefined, member);
      assert.equal(blob.encoding, 'base64'); assert.equal(Buffer.from(blob.content, 'base64').toString(), source);
    }
    checks.push('fixed commit recursive tree includes ignored and nested sources; exact source bytes readable by current read member');
    await f.send('/branches', 'POST', { new_branch_name: 'source-cas-probe', old_ref_name: head.commit.id });
    const target = '.gitea/ISSUE_TEMPLATE/report.md', before = await f.send('/contents/' + target + '?ref=source-cas-probe');
    await f.edit('unrelated.txt', 'Synthetic intervening commit\n', 'source-cas-probe');
    const advanced = (await f.send('/branches/source-cas-probe')).commit.id;
    const response = await adapter.request<any>(f.root + '/contents/' + target, owner, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': '"synthetic-wrong-etag"' }, body: JSON.stringify({ branch: 'source-cas-probe', sha: before.sha, last_commit_id: head.commit.id, message: 'Synthetic stale branch precondition probe', content: Buffer.from('---\nname: Changed\nabout: Synthetic\n---\nChanged.\n').toString('base64') }) });
    observations.staleBranchPrecondition = { status: response.status, baseSha: head.commit.id, interveningSha: advanced, resultSha: response.data.commit.sha, parentSha: (await f.send('/git/commits/' + response.data.commit.sha + '?stat=false&verification=false&files=false')).parents[0].sha, unrelatedPreserved: (await f.send('/contents/unrelated.txt?ref=source-cas-probe')).size > 0 };
    assert.equal(response.status, 200); assert.equal(observations.staleBranchPrecondition.parentSha, advanced); assert.equal(observations.staleBranchPrecondition.unrelatedPreserved, true);
    checks.push('file SHA is not branch CAS: stale last_commit_id and wrong If-Match accept update after unrelated branch advance');
    const refs = await f.send('/git/refs'); await f.send('/issue_templates', 'GET', undefined, member); assert.deepEqual(await f.send('/git/refs'), refs);
    await service.setMember(owner, f.repo, member.user.login, null);
    await assert.rejects(f.send('/git/blobs/' + before.sha, 'GET', undefined, member), (e: any) => e.status === 404);
    observations.actualRevocationDenied = true; checks.push('read-only observations preserve refs and actual private membership revocation denies source blob');
    completed = true; return `Issue template sources native: ${checks.length} groups`;
  } finally { writeFileSync(path.join(work, 'issue-template-sources-native.json'), JSON.stringify({ completed, checks, observations, scope: 'NATIVE_GATE_ONLY_NOT_MANAGEMENT', realOAuth: false, productWrites: [], productionEnabled: false }, null, 2)); }
}
