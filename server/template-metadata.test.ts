import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import type { Identity } from './domain';
import { previewTemplateMetadata, submitTemplateMetadata } from './template-metadata';

const flags = { WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'true', WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true' }, route = '/issue-template-metadata';
const label = (id = 7, name = 'bug'): any => ({ id, name, color: 'ff0000', description: '', exclusive: false, is_archived: false });
const markdown = (): any => ({ file_name: '.gitea/ISSUE_TEMPLATE/bug.md', name: 'Bug', about: '', title: '', labels: ['bug'], assignees: ['owner'], ref: 'refs/heads/main', body: null, content: 'PRIVATE-TEMPLATE' });
const crlfSource = (sequence = false) => ['---', 'name: Bug', 'about: |-', '  First line', '  Second line', 'title: "[Bug] "', 'labels: ' + (sequence ? '[bug]' : 'bug'), 'assignees: ' + (sequence ? '[owner]' : 'owner'), 'ref: main', 'ignored: no authority', '---', '## Report', 'Keep 测试.', ''].join('\r\n');
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env); f.repo.default_branch = 'main';
  const state = { rows: [markdown(), { ...markdown(), file_name: '.gitea/ISSUE_TEMPLATE/report.yaml', content: '', body: [{ type: 'input', id: 'summary', visible: ['form', 'content'], attributes: { label: 'Summary' }, validations: { required: true } }] }], sources: new Map<string, string>(), organizationLabels: [] as any[], labels: [label()], users: [{ id: 1, login: 'owner', full_name: 'Owner', email: 'PRIVATE-EMAIL' }], sha: 'a'.repeat(40), created: [] as any[], hook: undefined as undefined | ((p: string, m: string, q: string) => Response | void | Promise<Response | void>), after: undefined as undefined | (() => void | Promise<void>) };
  f.state.hook = async (p, m, q) => {
    const override = await state.hook?.(p, m, q); if (override) return override; if (f.state.denied) return;
    if (p.endsWith('/issue_templates')) return Response.json(state.rows);
    const sourceRow = Array.isArray(state.rows) ? state.rows.find(r => r && p.endsWith('/contents/' + r.file_name)) : undefined;
    if (sourceRow && m === 'GET') { const source = state.sources.get(sourceRow.file_name) ?? sourceRow.content, bytes = Buffer.from(source); return Response.json({ type: 'file', path: sourceRow.file_name, encoding: 'base64', content: bytes.toString('base64'), size: bytes.length, sha: createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') }); }

    if (p.endsWith('/labels/catalog')) { const page = Number(new URLSearchParams(q).get('page')); return Response.json({ repository_id: 10, owner_id: 1, owner_type: f.repo.owner.type || 'User', labels: state.labels.slice((page - 1) * 20, page * 20).map(label => ({ label, repository_id: 10, organization_id: 0 })) }, { headers: { 'x-gitea-label-catalog': 'repo-owner-v1', 'x-total-count': String(state.labels.length) } }); }
    if (p.endsWith('/assignees')) return Response.json(state.users);
    if (p.endsWith('/branches/main')) return Response.json({ name: 'main', commit: { id: state.sha, author: { email: 'PRIVATE-EMAIL' } } });
    if (p.endsWith('/issues') && m === 'POST') {
      const input = f.calls.at(-1)!.body, labels = (input.labels || []).map((id: number) => [...state.labels, ...state.organizationLabels].find(l => l.id === id)), assignees = (input.assignees || []).map((login: string) => state.users.find(u => u.login === login));
      const issue = { id: 50 + state.created.length, number: 30 + state.created.length, title: input.title, body: input.body, ref: input.ref || '', labels, assignees: assignees.length ? assignees : null, assignee: assignees[0] || null, state: 'open', user: { id: 2, login: 'member' }, repository: { id: 10, owner: 'owner', name: 'target' }, milestone: null, assets: [], projects: null, pull_request: null, is_locked: false };
      state.created.push(issue); const result = structuredClone(issue); await state.after?.(); return Response.json(result, { status: 201 });
    }
    const number = p.match(/\/issues\/(\d+)$/); if (number) { const issue = state.created.find(i => i.number === Number(number[1])); if (issue) return Response.json(issue); }
  };
  const input = async (format: 'markdown' | 'form' = 'markdown') => {
    const c = await f.send('GET', format === 'form' ? '/issue-forms' : '/issue-markdown-templates'); assert.equal(c.statusCode, 200, c.body);
    return { format, fileName: state.rows[format === 'form' ? 1 : 0].file_name, templateRevision: c.json().revision, title: ' Edited 测试 ', ...(format === 'form' ? { answers: { summary: 'Explicit form answer' } } : { body: 'Explicit **Markdown**\r\n' }) };
  };
  const preview = (v: any) => f.send('POST', route + '/preview', v), submit = (v: any) => f.send('POST', route + '/submit', v);
  const confirmed = async (v: any) => { const p = await preview(v); assert.equal(p.statusCode, 200, p.body); return { ...v, expectedRevision: p.json().revision, confirm: true, nonAtomic: true }; };
  return { ...f, metadata: state, input, preview, submit, confirmed };
}

test('metadata application defaults off, has strict dependencies and never changes existing title/body-only contracts', async t => {
  const f = await fixture(t, { ...flags, WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'false' }), v = await f.input();
  for (const action of ['preview', 'submit']) assert.equal((await f.send('POST', route + '/' + action, v)).statusCode, 503);
  const old = await f.send('POST', '/issue-markdown-templates/submit', { fileName: v.fileName, expectedRevision: v.templateRevision, title: v.title, body: 'Legacy body', confirm: true, nonAtomic: true }); assert.equal(old.statusCode, 201, old.body); assert.deepEqual(f.metadata.created[0].labels, []); assert.equal(f.metadata.created[0].assignees, null); assert.equal(f.metadata.created[0].ref, '');
  for (const env of [{ WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'true' }, { ...flags, WEB_ISSUE_TEMPLATE_METADATA_ENABLED: 'yes' }, { ...flags, WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'false', WEB_ISSUE_FORM_SUBMIT_ENABLED: 'false' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_ISSUE_TEMPLATE_METADATA_ENABLED/);
});

test('explicit Markdown and form previews include complete resolved metadata without native identities or any creation', async t => {
  const f = await fixture(t);
  for (const format of ['markdown', 'form'] as const) {
    const v = await f.input(format), r = await f.preview(v); assert.equal(r.statusCode, 200, r.body); const p = r.json();
    assert.equal(p.title, 'Edited 测试'); assert.equal(p.body, format === 'form' ? '### Summary\n\nExplicit form answer' : 'body' in v ? v.body : undefined); assert.equal(p.fileName, v.fileName); assert.equal(p.format, format); assert.equal(p.templateRevision, v.templateRevision); assert.match(p.revision, /^[a-f0-9]{64}$/);
    assert.deepEqual(p.metadata, { labels: [{ id: 7, name: 'bug' }], assignees: [{ id: 1, login: 'owner' }], ref: { name: 'refs/heads/main', commitSha: 'a'.repeat(40) } }); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.doesNotMatch(r.body, /PRIVATE|email|html_url|author|avatar/);
  }
  assert.equal(f.writes().length, 0);
});

test('both formats create metadata in exactly one native POST and return matching fixed-ID readback', async t => {
  const f = await fixture(t);
  for (const format of ['markdown', 'form'] as const) { const v = await f.input(format), r = await f.submit(await f.confirmed(v)); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().issue.title, 'Edited 测试'); assert.deepEqual(r.json().issue.labels, [{ id: 7, name: 'bug' }]); assert.deepEqual(r.json().issue.assignees, [{ id: 1, login: 'owner' }]); assert.equal(r.json().issue.ref, 'refs/heads/main'); assert.doesNotMatch(r.body, /PRIVATE|email/); }
  assert.equal(f.writes().length, 2); for (const w of f.writes()) { assert.equal(w.method, 'POST'); assert.ok(w.path.endsWith('/issues')); assert.deepEqual(Object.keys(w.body).sort(), ['assignees', 'body', 'labels', 'ref', 'title']); assert.deepEqual(w.body.labels, [7]); assert.deepEqual(w.body.assignees, ['owner']); }
});

test('both template formats explicitly apply scoped literal-colon and nonconflicting exclusive labels without dropping any', async t => {
  for (const format of ['markdown', 'form'] as const) for (const selected of [
    [{ ...label(7, 'type/bug'), exclusive: true }, label(8, 'type/triage')],
    [{ ...label(7, 'type/bug'), exclusive: true }, { ...label(8, 'Type/triage'), exclusive: true }],
    [{ ...label(7, 'type/sub/bug'), exclusive: true }, { ...label(8, 'type/triage'), exclusive: true }],
    [{ ...label(7, 'type::bug'), exclusive: true }, { ...label(8, 'type::triage'), exclusive: true }],
    [{ ...label(7, 'bug'), exclusive: true }, { ...label(8, 'triage'), exclusive: true }],
    [label(7, 'type/bug'), label(8, 'type/triage')]
  ]) {
    const f = await fixture(t), row = f.metadata.rows[format === 'form' ? 1 : 0]; f.metadata.labels = selected; row.labels = selected.map(l => l.name);
    const v = await f.input(format), p = await f.preview(v); assert.equal(p.statusCode, 200, p.body); const expected = selected.map(({ id, name }) => ({ id, name })); assert.deepEqual(p.json().metadata.labels, expected); assert.equal(f.writes().length, 0);
    const r = await f.submit({ ...v, expectedRevision: p.json().revision, confirm: true, nonAtomic: true }); assert.equal(r.statusCode, 201, r.body); assert.deepEqual(r.json().issue.labels, expected); assert.equal(f.writes().length, 1); assert.deepEqual(f.writes()[0].body.labels, selected.map(l => l.id)); assert.deepEqual(f.writes()[0].body.assignees, ['owner']); assert.equal(f.writes()[0].body.ref, 'refs/heads/main');
  }
});

test('both formats reject conflicting exclusive scopes in either order before any partial Issue creation', async t => {
  for (const format of ['markdown', 'form'] as const) for (const names of [['type/bug', 'type/triage'], ['type/triage', 'type/bug'], ['type/sub/bug', 'type/sub/triage']]) {
    const f = await fixture(t); f.metadata.labels = names.map((name, n) => ({ ...label(n + 7, name), exclusive: true })); f.metadata.rows[format === 'form' ? 1 : 0].labels = names;
    const v = await f.input(format), r = await f.preview(v); assert.equal(r.statusCode, 422, r.body); assert.equal(r.json().error.code, 'UNSUPPORTED_TEMPLATE_METADATA'); assert.equal(f.writes().length, 0); assert.equal(f.metadata.created.length, 0);
  }
});

test('exclusive and archived definition changes invalidate confirmed templates and applied creation is never corrected', async t => {
  for (const kind of ['exclusive', 'archived', 'after-exclusive', 'after-archived']) {
    const f = await fixture(t); f.metadata.labels = [label(7, 'type/bug')]; f.metadata.rows[0].labels = ['type/bug']; const v = await f.input(), s = await f.confirmed(v);
    const change = () => { if (kind.endsWith('exclusive')) f.metadata.labels[0].exclusive = true; else f.metadata.labels[0].is_archived = true; };
    if (kind.startsWith('after-')) f.metadata.after = change; else change();
    const r = await f.submit(s); assert.equal(r.statusCode, kind.startsWith('after-') ? 503 : kind === 'archived' ? 422 : 409, r.body); assert.equal(f.writes().length, kind.startsWith('after-') ? 1 : 0); assert.equal(f.metadata.created.length, kind.startsWith('after-') ? 1 : 0);
  }
});

test('read-only users archive disabled or unknown Issue state cannot preview or dispatch metadata', async t => {
  for (const kind of ['read', 'archive', 'unit', 'unknown']) { const f = await fixture(t), v = await f.input(); if (kind === 'read') f.repo.permissions.push = false; if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'unknown') delete f.repo.has_issues;
    for (const r of [await f.preview(v), await f.submit({ ...v, expectedRevision: 'a'.repeat(64), confirm: true, nonAtomic: true })]) assert.equal(r.statusCode, kind === 'read' ? 403 : kind === 'archive' ? 409 : kind === 'unit' ? 422 : 502, kind + r.body); assert.equal(f.writes().length, 0);
  }
});

test('format flags stay independent and invalid fields confirmations CSRF queries or anonymous access never create', async t => {
  const f = await fixture(t), v = await f.input(), s = await f.confirmed(v);
  for (const patch of [{ format: 'unknown' }, { format: { toString: null } }, { labels: [7] }, { assignees: ['owner'] }, { ref: 'main' }, { title: '' }, { title: 'x'.repeat(201) }, { body: '\ud800' }, { templateRevision: 'bad' }, { answers: {} }]) assert.equal((await f.preview({ ...v, ...patch })).statusCode, typeof patch.title === 'string' && patch.title.length === 201 ? 413 : 400);
  for (const patch of [{ confirm: false }, { nonAtomic: false }, { expectedRevision: 'bad' }]) assert.equal((await f.submit({ ...s, ...patch })).statusCode, 400);
  assert.equal((await f.send('POST', route + '/preview?page=1', v)).statusCode, 400); assert.equal((await f.send('POST', route + '/submit', s, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/10' + route + '/preview', payload: v })).statusCode, 403); assert.equal(f.writes().length, 0);
  const x = await fixture(t, { ...flags, WEB_ISSUE_FORM_SUBMIT_ENABLED: 'false' }), form = await x.input('form'); assert.equal((await x.preview(form)).statusCode, 503); assert.equal((await x.preview(await x.input())).statusCode, 200);
});

test('missing unknown duplicate or unsupported labels assignees or ref reject the entire plan without partial application', async t => {
  for (const kind of ['missingLabel', 'duplicateHint', 'archived', 'ambiguousLabel', 'missingUser', 'duplicateUser', 'invalidUser', 'ambiguousUser', 'tagRef', 'badRef', 'branchMismatch', 'zeroSha']) {
    const f = await fixture(t), row = f.metadata.rows[0]; if (kind === 'missingLabel') row.labels = ['missing']; if (kind === 'duplicateHint') row.labels = ['bug', 'bug']; if (kind === 'archived') f.metadata.labels[0].is_archived = true; if (kind === 'ambiguousLabel') f.metadata.labels.push(label(8)); if (kind === 'missingUser') row.assignees = ['missing']; if (kind === 'duplicateUser') row.assignees = ['owner', 'owner']; if (kind === 'invalidUser') row.assignees = ['../owner']; if (kind === 'ambiguousUser') f.metadata.users.push({ ...f.metadata.users[0], id: 9, login: 'OWNER' }); if (kind === 'tagRef') row.ref = 'refs/tags/main'; if (kind === 'badRef') row.ref = 'refs/heads/../main'; if (kind === 'zeroSha') f.metadata.sha = '0'.repeat(40); if (kind === 'branchMismatch') f.metadata.hook = p => p.endsWith('/branches/main') ? Response.json({ name: 'other', commit: { id: 'a'.repeat(40) } }) : undefined;
    const v = await f.input(), r = await f.preview(v); assert.equal(r.statusCode, ['ambiguousUser', 'branchMismatch', 'zeroSha'].includes(kind) ? 502 : 422, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE|Explicit/); assert.equal(f.writes().length, 0);
  }
});

test('empty template metadata is explicit empty without candidate or branch lookup, not implicit defaults', async t => {
  const f = await fixture(t); Object.assign(f.metadata.rows[0], { labels: null, assignees: null, ref: 'refs/heads/' }); const v = await f.input(), p = await f.preview(v); assert.equal(p.statusCode, 200, p.body); assert.deepEqual(p.json().metadata, { labels: [], assignees: [], ref: null }); const r = await f.submit(await f.confirmed(v)); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().issue.ref, ''); assert.ok(!f.calls.some(c => /\/(labels|assignees|branches\/main)$/.test(c.path)));
});

test('complete labels read to actual EOF and cap100, complete unpaginated assignees cap100 and never truncate', async t => {
  const f = await fixture(t); f.metadata.labels = Array.from({ length: 100 }, (_, i) => label(i + 1, 'label' + i)); f.metadata.rows[0].labels = ['label99']; const v = await f.input(), r = await f.preview(v); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().metadata.labels[0].id, 100); assert.ok(f.calls.some(c => c.path.endsWith('/labels/catalog')));
  for (const kind of ['labels', 'users']) { const x = await fixture(t); if (kind === 'labels') x.metadata.labels = Array.from({ length: 101 }, (_, i) => label(i + 1, i ? 'label' + i : 'bug')); else x.metadata.users = Array.from({ length: 101 }, (_, i) => ({ id: i + 1, login: i ? 'u' + i : 'owner', full_name: '', email: 'PRIVATE' })); const r = await x.preview(await x.input()); assert.equal(r.statusCode, 413, kind + r.body); assert.equal(x.writes().length, 0); }
});

test('bad JSON UTF8 totals pages duplicate IDs or HTTP failures discard the metadata plan', async t => {
  for (const kind of ['utf8', 'total', 'duplicate', 'short', '403', '404', '429', '500']) {
    const f = await fixture(t), v = await f.input();
    f.metadata.hook = p => {
      if (!p.endsWith('/labels/catalog')) return;
      if (/^\d/.test(kind)) return new Response(null, { status: Number(kind) });
      const entry = { label: label(), repository_id: 10, organization_id: 0 }, headers = { 'x-gitea-label-catalog': 'repo-owner-v1', 'x-total-count': kind === 'duplicate' ? '2' : '1' };
      const value = { repository_id: 10, owner_id: 1, owner_type: 'User', labels: kind === 'total' ? [] : kind === 'duplicate' ? [entry, entry] : [entry] };
      if (kind === 'utf8') { const b = Buffer.from(JSON.stringify(value)); b[b.indexOf('bug')] = 255; return new Response(b, { headers }); }
      return Response.json(value, { headers });
    };
    const r = await f.preview(v); assert.equal(r.statusCode, ['403', '404'].includes(kind) ? 404 : kind === '429' ? 503 : 502, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE|Explicit/); assert.equal(f.writes().length, 0);
  }
});

test('entire template proof metadata candidates and branch SHA changes invalidate preview or confirmed revisions', async t => {
  for (const kind of ['template', 'label', 'user', 'branch', 'editedBody']) { const f = await fixture(t), v = await f.input(), s = await f.confirmed(v); if (kind === 'template') f.metadata.rows[1].title = 'Changed unrelated form'; if (kind === 'label') f.metadata.labels[0].description = 'Changed'; if (kind === 'user') f.metadata.users.push({ id: 9, login: 'another', full_name: '', email: '' }); if (kind === 'branch') f.metadata.sha = 'b'.repeat(40); if (kind === 'editedBody') s.body = 'Different explicit body'; const r = await f.submit(s); assert.equal(r.statusCode, 409, kind + r.body); assert.equal(f.writes().length, 0); }
});

test('changes between complete candidate observations and final actor unit logout checks discard private preview', async t => {
  for (const kind of ['label', 'branch', 'user', 'revoked', 'actor', 'unit', 'logout']) { const f = await fixture(t), v = await f.input(); let n = 0; f.metadata.hook = async p => { if (p.endsWith('/assignees') && ++n === (kind === 'label' ? 1 : 2)) { if (kind === 'label') f.metadata.labels[0].description = 'Changed'; if (kind === 'branch') f.metadata.sha = 'b'.repeat(40); if (kind === 'user') f.metadata.users = []; if (kind === 'revoked') f.state.denied = true; if (kind === 'actor') f.state.actor = 3; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } }; const r = await f.preview(v); assert.equal(r.statusCode, kind === 'user' ? 422 : kind === 'revoked' ? 404 : ['actor', 'logout'].includes(kind) ? 401 : kind === 'unit' ? 422 : 409, kind + r.body); assert.doesNotMatch(r.body, /PRIVATE|Explicit/); assert.equal(f.writes().length, 0); }
});

test('changed authenticated actor invalidates the session before confirmed proof can be reused', async t => {
  const f = await fixture(t), v = await f.input(), s = await f.confirmed(v); f.state.actor = 3; const r = await f.submit(s); assert.equal(r.statusCode, 401, r.body); assert.equal(f.writes().length, 0);
});

test('wrong creation or fixed readback metadata is uncertain after one POST, never corrected or deleted', async t => {
  for (const kind of ['label', 'assignee', 'ref', 'repo', 'actor', 'body', 'readback']) { const f = await fixture(t), v = await f.input(), s = await f.confirmed(v); f.metadata.after = () => { const i = f.metadata.created[0]; if (kind === 'label') i.labels = []; if (kind === 'assignee') i.assignees = null; if (kind === 'ref') i.ref = ''; if (kind === 'repo') i.repository.id = 99; if (kind === 'actor') i.user.id = 99; if (kind === 'body') i.body = 'PRIVATE-CHANGED'; if (kind === 'readback') f.metadata.hook = p => p.endsWith('/issues/30') ? new Response(null, { status: 500 }) : undefined; }; const r = await f.submit(s); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(r.json().error.code, 'ISSUE_TEMPLATE_METADATA_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.equal(f.metadata.created.length, 1); assert.doesNotMatch(r.body, /PRIVATE|Explicit/); }
});

test('postdispatch permission unit revocation template changes and logout preserve applied creation with uncertain503', async t => {
  for (const kind of ['write', 'unit', 'revoked', 'template', 'logout']) { const f = await fixture(t), v = await f.input(), s = await f.confirmed(v); f.metadata.after = async () => { if (kind === 'write') f.repo.permissions.push = false; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'revoked') f.state.denied = true; if (kind === 'template') f.metadata.rows[0].title = 'Changed'; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); }; const r = await f.submit(s); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(f.writes().length, 1); assert.equal(f.metadata.created.length, 1); }
});

test('same confirmed payload may create duplicate Issues; no durable idempotency is advertised', async t => {
  const f = await fixture(t), s = await f.confirmed(await f.input()), a = await f.submit(s), b = await f.submit(s); assert.equal(a.statusCode, 201, a.body); assert.equal(b.statusCode, 201, b.body); assert.notEqual(a.json().issue.id, b.json().issue.id); assert.equal(f.writes().length, 2);
});

test('direct contexts bind actor token and exact supported grant, even if refresh returns detached stable objects', async t => {
  for (const kind of ['otherActor', 'token', 'grant', 'unsupported', 'detached', 'scopeOrder']) {
    const f = await fixture(t), v = await f.input(), i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-editing-token', oauthScopes: [...OAUTH_SCOPES] }, fresh = structuredClone(i), adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, f.fetcher);
    if (kind === 'otherActor') i.accessToken = 'other-actor-token'; if (kind === 'scopeOrder') i.oauthScopes = [...i.oauthScopes!].reverse();
    const c = await MetadataContext.open(adapter, 10, async id => { const identity = kind === 'detached' ? structuredClone(fresh) : i; return { identity, repo: await adapter.repo(identity, id) }; }, () => {}, true);
    let n = 0; f.metadata.hook = p => { if (p.endsWith('/assignees') && ++n === 2) { if (kind === 'token') i.accessToken = 'replaced'; if (kind === 'detached') c.identity.accessToken = 'replaced'; if (kind === 'grant') i.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; if (kind === 'unsupported') i.oauthScopes = ['read:user']; } };
    if (kind === 'scopeOrder') assert.equal((await previewTemplateMetadata(c, v)).metadata.assignees[0].login, 'owner');
    else await assert.rejects(previewTemplateMetadata(c, v), (e: any) => e.status === (kind === 'otherActor' ? 409 : kind === 'unsupported' ? 403 : 401));
    assert.equal(f.writes().length, 0);
  }
});

test('supported grant/token changes after dispatch or audit failure never claim success or undo creation', async t => {
  for (const kind of ['token', 'grant', 'audit']) {
    const f = await fixture(t), v = await f.input(), s = await f.confirmed(v), i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-editing-token', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, f.fetcher), events: any[] = [];
    const c = await MetadataContext.open(adapter, 10, async id => ({ identity: i, repo: await adapter.repo(i, id) }), (...e) => { events.push(e); if (kind === 'audit') throw Error('PRIVATE'); }, true);
    f.metadata.after = () => { if (kind === 'token') i.accessToken = 'replaced'; if (kind === 'grant') i.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; };
    await assert.rejects(submitTemplateMetadata(c, s), (e: any) => e.status === 503 && e.code === 'ISSUE_TEMPLATE_METADATA_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.equal(f.metadata.created.length, 1); assert.equal(events.length, kind === 'audit' ? 1 : 0);
  }
});


test('multiline descriptions in both formats do not change resolved metadata or add implicit create fields', async t => {
  const f = await fixture(t); f.metadata.rows.forEach(r => { r.about = 'First line\r\nSecond line\t<script>plain text</script>'; });
  for (const format of ['markdown', 'form'] as const) {
    const v = await f.input(format), s = await f.confirmed(v), r = await f.submit(s); assert.equal(r.statusCode, 201, r.body);
    assert.deepEqual(r.json().issue.labels, [{ id: 7, name: 'bug' }]); assert.deepEqual(r.json().issue.assignees, [{ id: 1, login: 'owner' }]); assert.equal(r.json().issue.ref, 'refs/heads/main');
  }
  assert.equal(f.writes().length, 2); for (const w of f.writes()) assert.deepEqual(Object.keys(w.body).sort(), ['assignees', 'body', 'labels', 'ref', 'title']);
});

test('label multiline descriptions already work in both template formats without rewriting definitions or extra create fields', async t => {
  for (const format of ['markdown', 'form'] as const) {
    const f = await fixture(t), description = ' \r\n标签\tdescription\n '; f.metadata.labels[0].description = description;
    const v = await f.input(format), confirmed = await f.confirmed(v), result = await f.submit(confirmed); assert.equal(result.statusCode, 201, result.body);
    assert.equal(f.metadata.created[0].labels[0].description, description); assert.equal(f.metadata.labels[0].description, description); assert.equal(f.writes().length, 1); assert.deepEqual(Object.keys(f.writes()[0].body).sort(), ['assignees', 'body', 'labels', 'ref', 'title']);
  }
});

test('template label descriptions reject other control bytes and bind exact newline changes before and after dispatch', async t => {
  for (const format of ['markdown', 'form'] as const) {
    for (const description of ['bad\0', 'bad\v', 'bad\f', 'bad\u0085', 'bad\ud800']) {
      const f = await fixture(t); f.metadata.labels[0].description = description; assert.equal((await f.preview(await f.input(format))).statusCode, 502); assert.equal(f.writes().length, 0);
    }
    const f = await fixture(t); f.metadata.labels[0].description = 'One\nTwo'; const v = await f.input(format), confirmed = await f.confirmed(v); f.metadata.labels[0].description = 'One\r\nTwo'; assert.equal((await f.submit(confirmed)).statusCode, 409); assert.equal(f.writes().length, 0);
    const fresh = await f.confirmed(v); f.metadata.after = () => { f.metadata.labels[0].description = 'Changed\nafter201'; }; const result = await f.submit(fresh); assert.equal(result.statusCode, 503); assert.equal(result.json().error.code, 'ISSUE_TEMPLATE_METADATA_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.equal(f.metadata.created.length, 1);
  }
});

for (const sequence of [false, true]) test('CRLF compatibility metadata ' + (sequence ? 'sequence' : 'scalar') + ' resolves source hints and explicitly creates once without leaking frontmatter', async t => {
  const f = await fixture(t); f.metadata.rows[0] = { ...markdown(), name: 'bug.md', about: 'native fallback', title: '', labels: null, assignees: null, ref: 'refs/heads/', content: crlfSource(sequence) };
  const catalog = await f.send('GET', '/issue-markdown-templates'); assert.equal(catalog.statusCode, 200, catalog.body); const template = catalog.json().templates[0];
  assert.equal(template.name, 'Bug'); assert.equal(template.about, 'First line\nSecond line'); assert.equal(template.title, '[Bug] '); assert.deepEqual(template.labels, ['bug']); assert.equal(template.content, '## Report\r\nKeep 测试.\r\n');
  const v = { ...await f.input(), body: template.content }, p = await f.preview(v); assert.equal(p.statusCode, 200, p.body); assert.deepEqual(p.json().metadata, { labels: [{ id: 7, name: 'bug' }], assignees: [{ id: 1, login: 'owner' }], ref: { name: 'refs/heads/main', commitSha: 'a'.repeat(40) } });
  const r = await f.submit(await f.confirmed(v)); assert.equal(r.statusCode, 201, r.body); assert.equal(f.metadata.created.length, 1); assert.deepEqual(f.metadata.created[0].labels.map((r: any) => r.name), ['bug']); assert.equal(f.metadata.created[0].assignees[0].login, 'owner'); assert.equal(f.metadata.created[0].body, template.content);
  assert.doesNotMatch(JSON.stringify(r.json()), /frontmatter|ignored|native fallback/); assert.equal(f.calls.filter(c => c.path.includes('/contents/')).length, f.calls.filter(c => c.path.endsWith('/issue_templates')).length);
});
test('CRLF compatibility complete raw source still binds revision even when ignored header edit leaves projected metadata unchanged', async t => {
  const f = await fixture(t); f.metadata.rows[0].content = crlfSource(); const v = await f.input(), confirmation = await f.confirmed(v);
  f.metadata.rows[0].content = crlfSource().replace('ignored: no authority', 'ignored: changed');
  const p = await f.preview(v); assert.equal(p.statusCode, 409, p.body); assert.equal((await f.submit(confirmation)).statusCode, 409); assert.equal(f.metadata.created.length, 0);
  assert.notEqual((await f.input()).templateRevision, v.templateRevision);
});
test('CRLF compatibility parser does not grant read member explicit metadata write and legacy creation still ignores all hints', async t => {
  const f = await fixture(t); f.metadata.rows[0].content = crlfSource(); f.repo.permissions.push = false; const v = await f.input(); assert.equal((await f.preview(v)).statusCode, 403);
  const r = await f.send('POST', '/issue-markdown-templates/submit', { fileName: v.fileName, expectedRevision: v.templateRevision, title: v.title, body: 'Explicit legacy body', confirm: true, nonAtomic: true });
  assert.equal(r.statusCode, 201, r.body); assert.deepEqual(f.metadata.created[0].labels, []); assert.equal(f.metadata.created[0].assignees, null); assert.equal(f.metadata.created[0].ref, '');
});
test('CRLF compatibility actual native201 followed by header edit returns uncertain without retry or compensation', async t => {
  const f = await fixture(t); f.metadata.rows[0].content = crlfSource(); const v = await f.input(), confirmation = await f.confirmed(v);
  f.metadata.after = () => { f.metadata.rows[0].content = crlfSource().replace('name: Bug', 'name: Changed'); };
  const r = await f.submit(confirmation); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'ISSUE_TEMPLATE_METADATA_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.equal(f.metadata.created.length, 1); assert.equal(f.metadata.created[0].labels[0].name, 'bug');
});

test('LF outer template with a CRLF frontmatter example in its body must never be parsed twice', async t => {
  const f = await fixture(t), example = crlfSource().replace('name: Bug', 'name: Inner example');
  f.metadata.rows[0].content = example; f.metadata.sources.set(f.metadata.rows[0].file_name, '---\nname: Bug\nabout: Outer description\nlabels: bug\nassignees: owner\nref: main\n---\n' + example);
  const r = await f.send('GET', '/issue-markdown-templates'); assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().templates[0].name, 'Bug'); assert.equal(r.json().templates[0].content, example);
  assert.deepEqual(r.json().templates[0].labels, ['bug']);
});

for (const mode of ['type', 'path', 'encoding', 'base64', 'size', 'sha', 'utf8', 'json', 'status', 'missing', 'budget'] as const) test('CRLF source proof rejects ' + mode + ' without falling back to guessed metadata', async t => {
  const f = await fixture(t); f.metadata.rows[0].content = crlfSource();
  f.metadata.hook = p => {
    if (!p.includes('/contents/')) return;
    if (mode === 'missing') return new Response(null, { status: 404 }); if (mode === 'status') return new Response('{}', { status: 202 }); if (mode === 'json') return new Response('{');
    if (mode === 'utf8') return new Response(new Uint8Array([0xff])); if (mode === 'budget') return Response.json({ oversized: 'x'.repeat(131072) });
    const bytes = Buffer.from(crlfSource()), value: any = { type: 'file', path: f.metadata.rows[0].file_name, encoding: 'base64', content: bytes.toString('base64'), size: bytes.length, sha: createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') };
    if (mode === 'type') value.type = 'symlink'; if (mode === 'path') value.path = '../other.md'; if (mode === 'encoding') value.encoding = 'raw'; if (mode === 'base64') value.content += ' '; if (mode === 'size') value.size++; if (mode === 'sha') value.sha = 'f'.repeat(40); return Response.json(value);
  };
  const r = await f.send('GET', '/issue-markdown-templates'); assert.equal(r.statusCode, mode === 'missing' ? 404 : mode === 'budget' ? 413 : 502, r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.equal(f.metadata.created.length, 0);
});
test('CRLF native body cannot be replaced with different current source even if metadata has not yet changed', async t => {
  const f = await fixture(t); f.metadata.rows[0].content = crlfSource(); f.metadata.sources.set(f.metadata.rows[0].file_name, crlfSource().replace('ignored: no authority', 'ignored: changed'));
  const r = await f.send('GET', '/issue-markdown-templates'); assert.equal(r.statusCode, 409, r.body); assert.deepEqual(Object.keys(r.json()), ['error']);
});
for (const mode of ['revoked', 'unit', 'actor'] as const) test('CRLF source read followed by ' + mode + ' never returns effective hints', async t => {
  const f = await fixture(t); f.metadata.rows[0].content = crlfSource(); f.metadata.hook = p => { if (!p.includes('/contents/')) return; if (mode === 'revoked') f.state.denied = true; if (mode === 'unit') f.repo.has_issues = false; if (mode === 'actor') f.state.actor = 3; };
  const r = await f.send('GET', '/issue-markdown-templates'); assert.equal(r.statusCode, mode === 'revoked' ? 404 : mode === 'unit' ? 422 : 401, r.body); assert.deepEqual(Object.keys(r.json()), ['error']);
});

// Explicit metadata must resolve the full repository + owner-organization catalog.
test('template shared labels apply all IDs and reject same-name cross-source ambiguity', async t => {
  const f = await fixture(t); f.repo.owner.type = 'Organization';
  const shared = label(90, 'org/bug'); f.metadata.organizationLabels.push(shared); f.metadata.rows[0].labels = ['bug', 'org/bug'];
  f.metadata.hook = (p, m, q) => p.endsWith('/labels/catalog') ? Response.json({ repository_id: 10, owner_id: 1, owner_type: 'Organization', labels: new URLSearchParams(q).get('page') === '1' ? [{ label: label(), repository_id: 10, organization_id: 0 }, { label: shared, repository_id: 0, organization_id: 1 }] : [] }, { headers: { 'X-Gitea-Label-Catalog': 'repo-owner-v1', 'X-Total-Count': '2' } }) : undefined;
  const v = await f.input(), p = await f.preview(v); assert.equal(p.statusCode, 200, p.body); assert.deepEqual(p.json().metadata.labels, [{ id: 7, name: 'bug' }, { id: 90, name: 'org/bug' }]);
  assert.equal(f.writes().length, 0); assert.ok(!f.calls.some(c => c.path.startsWith('/api/v1/orgs/')));
  const created = await f.submit(await f.confirmed(v)); assert.equal(created.statusCode, 201, created.body); assert.deepEqual(created.json().issue.labels.map((l: any) => l.id), [7, 90]);
  shared.name = 'bug'; f.metadata.rows[0].labels = ['bug']; assert.equal((await f.preview(await f.input())).statusCode, 422); assert.equal(f.writes().length, 1);
});
