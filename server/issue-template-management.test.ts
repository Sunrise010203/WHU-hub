import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import { issueTemplateSources } from './issue-template-sources';
import { previewTemplateManagement, submitTemplateManagement } from './issue-template-management';
import { parseTemplateCandidate } from './issue-template-candidate';
import { PortalError, type Identity } from './domain';
import { templateGitConfig, writeTemplateGit, type TemplateGitWriter } from './issue-template-git';

const enabled = { WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_SOURCES_ENABLED: 'true', WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED: 'true' }, base = '/issue-template-management', source = '---\nname: Original\nabout: Synthetic template\n---\nPRIVATE-BODY\n';
const sha = (type: string, bytes: Buffer) => createHash('sha1').update(`${type} ${bytes.length}\0`).update(bytes).digest('hex');
function snapshot(files: Map<string, string>) {
  const rows: any[] = [], blobs = new Map<string, any>(), dirs = new Set(['']);
  for (const [path, source] of files) { const bytes = Buffer.from(source), id = sha('blob', bytes); rows.push({ path, type: 'blob', mode: '100644', sha: id, size: bytes.length }); blobs.set(id, { sha: id, content: bytes.toString('base64'), encoding: 'base64', size: bytes.length }); const parts = path.split('/'); for (let n = 1; n < parts.length; n++) dirs.add(parts.slice(0, n).join('/')); }
  let root = '';
  for (const dir of [...dirs].sort((a, b) => b.length - a.length)) {
    const child = rows.filter(e => e.path.slice(0, e.path.lastIndexOf('/') + 1) === (dir ? dir + '/' : ''));
    child.sort((a, b) => Buffer.compare(Buffer.from(a.path.split('/').pop() + (a.type === 'tree' ? '/' : '')), Buffer.from(b.path.split('/').pop() + (b.type === 'tree' ? '/' : ''))));
    const hash = sha('tree', Buffer.concat(child.map(e => Buffer.concat([Buffer.from(e.mode.replace(/^0/, '') + ' ' + e.path.split('/').pop() + '\0'), Buffer.from(e.sha, 'hex')]))));
    if (dir) rows.push({ path: dir, type: 'tree', mode: '040000', sha: hash }); else root = hash;
  } return { rows, blobs, root };
}
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env); f.repo.default_branch = 'main';
  const files = new Map([['.gitea/ISSUE_TEMPLATE/original.md', source], ['README.md', 'UNRELATED']]), native = { head: 'a'.repeat(40), parent: '9'.repeat(40), calls: 0, before: undefined as undefined | (() => void), after: undefined as undefined | (() => void), auditFailure: '', events: [] as any[] };
  const identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, refreshed = structuredClone(identity);
  f.state.hook = p => {
    const s = snapshot(files);
    if (p.endsWith('/branches/main')) return Response.json({ name: 'main', commit: { id: native.head } });
    if (p.includes('/git/commits/')) return Response.json({ sha: native.head, commit: { tree: { sha: s.root } }, parents: [{ sha: native.parent }] });
    if (p.includes('/git/trees/')) return Response.json({ sha: s.root, tree: s.rows, truncated: false, total_count: s.rows.length });
    if (p.includes('/git/blobs/')) return Response.json(s.blobs.get(p.split('/').pop()!));
    if (p.endsWith('/issue_templates')) return Response.json([...files].flatMap(([file_name, text]) => {
      if (!file_name.includes('ISSUE_TEMPLATE/')) return []; let v; try { v = parseTemplateCandidate(file_name, text); } catch { return []; } if (v.kind !== 'template') return [];
      const row = v.template; return [{ file_name, name: row.name, about: row.about, title: row.title, labels: row.labels.length ? row.labels : null, assignees: row.assignees.length ? row.assignees : null, ref: row.ref, content: row.content, body: null }];
    }));
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, f.fetcher);
  let opening = true;
  const c = await MetadataContext.open(adapter, 10, async id => { const i = opening ? identity : structuredClone(refreshed); opening = false; return { identity: i, repo: await adapter.repo(i, id) }; }, (event, _repo, _actor, detail) => { if (event.endsWith(native.auditFailure) && native.auditFailure) throw Error('Audit fixture failure'); native.events.push({ event, detail: JSON.parse(detail) }); }, true);
  const writer: TemplateGitWriter = async (_a, _i, _r, plan, beforePush) => {
    native.calls++; native.before?.(); const next = 'b'.repeat(40); await beforePush(next);
    if (plan.change.operation === 'delete') files.delete(plan.change.path); else files.set(plan.change.path, plan.change.source);
    native.parent = native.head; native.head = next; native.after?.(); return { commitSha: next, treeSha: snapshot(files).root };
  };
  const payload = async (change: any = { operation: 'create', path: '.gitea/ISSUE_TEMPLATE/new.md', source: source.replace('Original', 'New') }) => ({ baseRevision: (await issueTemplateSources(c)).revision, change });
  const preview = async (raw?: any) => previewTemplateManagement(c, raw ?? await payload());
  const submit = async (raw?: any, use = writer) => { const value = raw ?? await payload(), p = await preview(value); return submitTemplateManagement(c, { ...value, expectedRevision: p.revision, confirm: true, nonAtomic: true }, { executable: 'git' }, use); };
  return { ...f, identity, refreshed, c, files, native, payload, preview, submit, writer };
}
test('management routes default off strict flags independent dependencies and absolute Git path', async t => {
  const f = await fixture(t, {}); assert.equal((await f.send('POST', base + '/preview', {})).statusCode, 503); assert.equal((await f.send('POST', base + '/submit', {})).statusCode, 503);
  for (const env of [{ WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED: 'true' }, { ...enabled, WEB_ISSUE_TEMPLATE_MANAGEMENT_ENABLED: 'yes' }, { ...enabled, WEB_ISSUE_TEMPLATE_GIT_PATH: 'relative.exe' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_ISSUE_TEMPLATE/);
  assert.equal(templateGitConfig({}).executable, 'git'); assert.throws(() => templateGitConfig({ WEB_ISSUE_TEMPLATE_GIT_PATH: 'git\r\n' }));
});
test('preview binds exact change and source version, exposes real derived semantics but launches no writer', async t => {
  const f = await fixture(t), raw = await f.payload(), a = await f.preview(raw), b = await f.preview({ ...raw, change: { ...raw.change, source: raw.change.source + 'extra\n' } }); assert.notEqual(a.revision, b.revision); assert.equal(a.baseSha, f.native.head); assert.equal(a.historyRetained, true); assert.equal(a.nonAtomic, true); assert.equal(a.result.kind, 'template'); assert.equal(f.native.calls, 0); assert.equal(f.native.events.length, 0);
});

test('form management preview isolates regexp compilation and refuses invalid declared rules before any Git writer or audit', async t => {
  const f = await fixture(t), source = (regex: string) => JSON.stringify({ name: 'Rules', description: 'Full rule candidate', body: [{ type: 'input', attributes: { label: 'Number', hide_label: true }, validations: { is_number: true, regex } }, { type: 'dropdown', attributes: { label: 'List', options: ['One', 'Two'], list: true } }] });
  const change = { operation: 'create', path: '.gitea/ISSUE_TEMPLATE/rules.yaml', source: source('[0-9]+') }, p = await f.preview(await f.payload(change)); assert.equal(p.result.kind, 'template');
  if (p.result.kind === 'template') { assert.equal(p.result.template!.fields![0].type, 'input'); assert.equal((p.result.template!.fields![0] as any).regex, '[0-9]+'); }
  await assert.rejects(f.preview(await f.payload({ ...change, source: source('PRIVATE[') })), (error: any) => error.status === 422 && !error.message.includes('PRIVATE'));
  assert.equal(f.native.calls, 0); assert.equal(f.native.events.length, 0);
});
test('one source create update or history-preserving delete has exact bytes and ID/hash-only audit', async t => {
  for (const operation of ['create', 'update', 'delete']) { const f = await fixture(t); const raw = await f.payload(operation === 'create' ? undefined : { operation, path: '.gitea/ISSUE_TEMPLATE/original.md', ...(operation === 'update' ? { source: source.replace('Original', 'Updated') } : {}) }); const r = await f.submit(raw); assert.equal(r.commitSha, f.native.head); assert.equal(r.change.operation, operation); assert.equal(f.native.calls, 1); assert.equal(f.native.events.length, 2); assert.doesNotMatch(JSON.stringify(f.native.events), /PRIVATE-BODY|ISSUE_TEMPLATE|original-token/); assert.equal(f.files.get('README.md'), 'UNRELATED'); }
});
test('config delete preview shows effective fallback or defaults and blocks revealing invalid fallback', async t => {
  const f = await fixture(t); const a = '.gitea/ISSUE_TEMPLATE/config.yaml', b = '.github/ISSUE_TEMPLATE/config.yml'; f.files.set(a, '{"blank_issues_enabled":false,"contact_links":[]}'); f.files.set(b, '{"blank_issues_enabled":true,"contact_links":[]}');
  const change = { operation: 'delete', path: a }, p = await f.preview(await f.payload(change)); assert.equal(p.result.kind, 'config'); if (p.result.kind === 'config') { assert.equal(p.result.selectedPath, b); assert.equal(p.result.config.blankIssuesEnabled, true); }
  f.files.set(b, 'broken: [\n'); await assert.rejects(f.preview(await f.payload(change)), (e: any) => e.status === 422); f.files.delete(b); const d = await f.preview(await f.payload(change)); if (d.result.kind === 'config') assert.equal(d.result.selectedPath, null); assert.equal(f.native.calls, 0);
});
test('operation shape no-op existence unknown paths and cross-intent confirmation reject without a writer', async t => {
  const f = await fixture(t);
  for (const change of [{ operation: 'create', path: '.gitea/ISSUE_TEMPLATE/original.md', source }, { operation: 'update', path: '.gitea/ISSUE_TEMPLATE/missing.md', source }, { operation: 'delete', path: '.gitea/ISSUE_TEMPLATE/missing.md' }, { operation: 'update', path: '.gitea/ISSUE_TEMPLATE/original.md', source }, { operation: 'delete', path: '.gitea/ISSUE_TEMPLATE/original.md', source }, { operation: 'create', path: 'README.md', source }]) await assert.rejects(f.preview(await f.payload(change)));
  const raw = await f.payload(), p = await f.preview(raw); for (const patch of [{ confirm: false }, { nonAtomic: false }, { expectedRevision: raw.baseRevision }, { expectedRevision: '0'.repeat(64) }]) await assert.rejects(submitTemplateManagement(f.c, { ...raw, expectedRevision: p.revision, confirm: true, nonAtomic: true, ...patch }, { executable: 'git' }, f.writer)); assert.equal(f.native.calls, 0);
});
test('late head movement or authority/session/grant change before dispatch refuses mutation', async t => {
  for (const kind of ['head', 'write', 'archive', 'unit', 'default', 'fixed-token', 'fresh-token', 'grant']) {
    const f = await fixture(t); f.native.before = () => { if (kind === 'head') f.native.head = 'c'.repeat(40); if (kind === 'write') f.repo.permissions.push = false; if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'default') f.repo.default_branch = 'other'; if (kind === 'fixed-token') f.identity.accessToken = 'changed'; if (kind === 'fresh-token') f.refreshed.accessToken = 'changed'; if (kind === 'grant') f.identity.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; };
    await assert.rejects(f.submit()); assert.ok(!f.files.has('.gitea/ISSUE_TEMPLATE/new.md'), kind); assert.equal(f.native.events.length, 0);
  }
});
test('post-dispatch failures authority uncertainty and audit failure never retry or roll back', async t => {
  for (const kind of ['write', 'archive', 'unit', 'head', 'audit']) {
    const f = await fixture(t); f.native.after = () => { if (kind === 'write') f.repo.permissions.push = false; if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'head') f.native.head = 'c'.repeat(40); if (kind === 'audit') f.native.auditFailure = 'completed'; };
    await assert.rejects(f.submit(), (e: any) => e.status === 503 && e.code === 'TEMPLATE_MANAGEMENT_UNCERTAIN'); assert.ok(f.files.has('.gitea/ISSUE_TEMPLATE/new.md')); assert.equal(f.native.calls, 1);
  }
});
test('pre-dispatch audit failure and positive native rejection are not claimed successful or applied', async t => {
  const f = await fixture(t); f.native.auditFailure = 'started'; await assert.rejects(f.submit()); assert.ok(!f.files.has('.gitea/ISSUE_TEMPLATE/new.md'));
  const g = await fixture(t); await assert.rejects(g.submit(undefined, async () => { throw new PortalError(409, 'TEMPLATE_GIT_REJECTED', 'Synthetic rejection'); }), (e: any) => e.status === 409); assert.ok(!g.files.has('.gitea/ISSUE_TEMPLATE/new.md'));
});

test('unknown Git delivery audits the actual attempted child SHA rather than the old base head', async t => {
  const f = await fixture(t), attempted = 'd'.repeat(40), before = f.native.head;
  await assert.rejects(f.submit(undefined, async (_adapter, _identity, _repo, _plan, beforePush) => {
    await beforePush(attempted);
    throw new PortalError(503, 'TEMPLATE_MANAGEMENT_UNCERTAIN', 'Synthetic lost push acknowledgement');
  }), (e: any) => e.code === 'TEMPLATE_MANAGEMENT_UNCERTAIN');
  assert.deepEqual(f.native.events.map(row => row.event), ['issue.template.manage.started', 'issue.template.manage.uncertain']);
  for (const row of f.native.events) { assert.equal(row.detail.baseSha, before); assert.equal(row.detail.commitSha, attempted); }
});
test('HTTP preview checks current write, strict query/body and CSRF without generic write enablement', async t => {
  const f = await fixture(t), raw = { ...await f.payload(), baseRevision: (await f.send('GET', '/issue-template-sources')).json().revision }; const r = await f.send('POST', base + '/preview', raw); assert.equal(r.statusCode, 200, r.body); assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.equal((await f.send('POST', base + '/preview?ref=main', raw)).statusCode, 400); assert.equal((await f.send('POST', base + '/preview', { ...raw, extra: true })).statusCode, 400);
  assert.equal((await f.send('POST', base + '/submit', { ...raw, expectedRevision: r.json().revision, confirm: false, nonAtomic: true })).statusCode, 400);
  assert.equal((await f.send('POST', base + '/preview', raw, { ...f.headers, 'x-csrf-token': 'wrong' })).statusCode, 403);
  f.repo.permissions.push = false; assert.equal((await f.send('POST', base + '/preview', raw)).statusCode, 403); assert.equal(f.native.calls, 0); assert.equal(f.writes().length, 0);
});
test('native changed-target projection drift is uncertain and never rolled back; unrelated malformed metadata remains untouched', async t => {
  const f = await fixture(t), previous = f.state.hook!;
  f.state.hook = async (...args) => { const r = await previous(...args); if (args[0].endsWith('/issue_templates') && f.native.head !== 'a'.repeat(40) && r) { const rows = await r.json(); rows.find((v: any) => v.file_name.endsWith('/new.md')).name = 'Unexpected native semantics'; return Response.json(rows); } return r; };
  await assert.rejects(f.submit(), (e: any) => e.code === 'TEMPLATE_MANAGEMENT_UNCERTAIN'); assert.ok(f.files.has('.gitea/ISSUE_TEMPLATE/new.md')); assert.equal(f.native.calls, 1);
  const g = await fixture(t), old = g.state.hook!; g.files.set('.gitea/ISSUE_TEMPLATE/old.md', 'Untouched malformed authored source\n');
  g.state.hook = async (...args) => { const r = await old(...args); if (args[0].endsWith('/issue_templates') && r) { const rows = await r.json(); rows.push({ file_name: '.gitea/ISSUE_TEMPLATE/old.md', name: 'Old', about: 'x'.repeat(4096), body: null }); return Response.json(rows); } return r; };
  await g.submit(); assert.equal(g.files.get('.gitea/ISSUE_TEMPLATE/old.md'), 'Untouched malformed authored source\n');
});
test('dedicated worker cannot be called as an arbitrary branch file or scope writer', async t => {
  const f = await fixture(t), { repo } = await f.c.refresh(), proof = await issueTemplateSources(f.c); const calls = f.calls.length;
  for (const patch of [{ branch: 'arbitrary' }, { change: { operation: 'create' as const, path: 'README.md', source } }]) await assert.rejects(writeTemplateGit(f.c.adapter, f.identity, repo, { branch: 'main', baseSha: proof.commitSha, treeSha: proof.treeSha, change: { operation: 'create', path: '.gitea/ISSUE_TEMPLATE/new.md', source }, ...patch }, async () => { throw Error('Never dispatch'); }, { executable: 'git' }));
  assert.equal(f.calls.length, calls);
  await assert.rejects(writeTemplateGit(f.c.adapter, { ...f.identity, oauthScopes: ['read:user'] }, repo, { branch: 'main', baseSha: proof.commitSha, treeSha: proof.treeSha, change: { operation: 'delete', path: '.gitea/ISSUE_TEMPLATE/original.md' } }, async () => {}, { executable: 'git' }), (e: any) => e.status === 403); assert.equal(f.calls.length, calls);
});
