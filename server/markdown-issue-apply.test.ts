import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import type { Identity } from './domain';

const enabled = { WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'true' }, route = '/issue-markdown-templates';
const markdown = (): any => ({ file_name: '.gitea/ISSUE_TEMPLATE/bug.md', name: 'Bug report', about: 'Synthetic report', title: '[Bug] ', labels: ['bug'], ref: 'refs/heads/main', assignees: ['PRIVATE-ASSIGNEE'], body: null, content: '## Reproduction\r\nPRIVATE-TEMPLATE 测试.\r\n' });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env); f.repo.default_branch = 'main'; f.repo.permissions.push = false;
  const state = { rows: [markdown(), { ...markdown(), file_name: '.gitea/ISSUE_TEMPLATE/form.yaml', body: [{ type: 'future-rule' }], content: '' }], sources: new Map<string, string>(), created: [] as any[], hook: undefined as undefined | ((p: string, m: string) => Response | void | Promise<Response | void>), after: undefined as undefined | (() => void | Promise<void>) };
  f.state.hook = async (p, m) => {
    const override = await state.hook?.(p, m); if (override) return override;
    if (p.endsWith('/issue_templates')) return Response.json(state.rows);
    const sourceRow = Array.isArray(state.rows) ? state.rows.find(r => r && p.endsWith('/contents/' + r.file_name)) : undefined;
    if (sourceRow && m === 'GET') { const source = state.sources.get(sourceRow.file_name) ?? sourceRow.content, bytes = Buffer.from(source); return Response.json({ type: 'file', path: sourceRow.file_name, encoding: 'base64', content: bytes.toString('base64'), size: bytes.length, sha: createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') }); }

    if (p.endsWith('/issues') && m === 'POST') {
      const issue = { id: 50 + state.created.length, number: 30 + state.created.length, ...f.calls.at(-1)!.body, state: 'open', user: { id: 2, login: 'member' }, repository: { id: 10, owner: 'owner', name: 'target' }, labels: [], assignee: null, assignees: null, milestone: null, ref: '', assets: [], projects: null, pull_request: null, is_locked: false };
      state.created.push(issue); const result = structuredClone(issue); await state.after?.(); return Response.json(result, { status: 201 });
    }
    const n = p.match(/\/issues\/(\d+)$/); if (n) { const issue = state.created.find(i => i.number === Number(n[1])); if (issue) return Response.json(issue); }
  };
  const catalog = async () => { const r = await f.send('GET', route); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const input = async () => ({ fileName: state.rows[0].file_name, expectedRevision: (await catalog()).revision, title: ' Edited report ', body: 'Explicit edited 测试\r\n**Markdown**\r\n' });
  return { ...f, templates: state, catalog, input, submission: async () => ({ ...await input(), confirm: true, nonAtomic: true }), preview: (v: any) => f.send('POST', route + '/preview', v), submit: (v: any) => f.send('POST', route + '/submit', v), reads: () => f.calls.filter(c => c.path.endsWith('/issue_templates')) };
}

test('Markdown application is independently default off and strictly depends only on templates, not form flags', async t => {
  const f = await fixture(t, { WEB_ISSUE_TEMPLATES_ENABLED: 'true' });
  for (const [m, p] of [['GET', route], ['POST', route + '/preview'], ['POST', route + '/submit']] as const) assert.equal((await f.send(m, p, m === 'POST' ? {} : undefined)).statusCode, 503);
  assert.equal((await f.send('GET', '/issue-templates')).statusCode, 200); assert.equal(f.writes().length, 0);
  for (const env of [{ WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'true' }, { ...enabled, WEB_ISSUE_TEMPLATES_ENABLED: 'false' }, { ...enabled, WEB_ISSUE_MARKDOWN_APPLY_ENABLED: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_ISSUE_MARKDOWN_APPLY_ENABLED/);
});

test('catalog exposes only complete Markdown projection and actor-bound revision, never native private metadata or forms rules', async t => {
  const f = await fixture(t), s = await f.catalog(); assert.equal(s.templates.length, 1); assert.match(s.revision, /^[a-f0-9]{64}$/); assert.equal(s.templates[0].content, markdown().content); assert.equal(s.complete, true); assert.equal(s.nonAtomic, true);
  assert.doesNotMatch(JSON.stringify(s), /PRIVATE-ASSIGNEE|future-rule|assignees|attributes|html_url/); assert.equal(f.reads().length, 2);
  const old = await f.send('GET', '/issue-templates'); assert.deepEqual(Object.keys(old.json()).sort(), ['complete', 'nonAtomic', 'templates']); assert.equal(old.json().templates.length, 2);
  assert.equal((await f.send('GET', '/issue-forms')).statusCode, 503); assert.equal(f.writes().length, 0);
});

test('explicit edited title/body preview does not interpolate defaults, merge template content, execute HTML or create an Issue', async t => {
  const f = await fixture(t), v = await f.input(), before = f.reads().length; v.body += '<script>not executed</script> {{variable}}';
  const r = await f.preview(v); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { fileName: v.fileName, title: 'Edited report', body: v.body, revision: v.expectedRevision, nonAtomic: true }); assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.equal(f.reads().length - before, 4); assert.equal(f.writes().length, 0); assert.doesNotMatch(r.body, /PRIVATE-TEMPLATE|PRIVATE-ASSIGNEE/);
});

test('read member submits only explicit title/body and gets a minimal ordinary open Issue, without template hints', async t => {
  const f = await fixture(t), v = await f.submission(), before = f.reads().length, r = await f.submit(v);
  assert.equal(r.statusCode, 201, r.body); assert.deepEqual(r.json(), { issue: { id: 50, number: 30, title: 'Edited report', body: v.body, state: 'open' }, nonAtomic: true }); assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.equal(f.reads().length - before, 6); assert.equal(f.writes().length, 1); assert.deepEqual(f.writes()[0].body, { title: 'Edited report', body: v.body }); assert.doesNotMatch(r.body, /PRIVATE|repository|user|labels|assignees|ref|url/);
});

test('explicit empty and whitespace body and 200-byte UTF8 title/32768-byte body boundaries preserve bytes', async t => {
  const f = await fixture(t), v = await f.submission();
  for (const body of ['', ' \r\n\t ', '测'.repeat(10922) + 'aa']) { const r = await f.submit({ ...v, title: '测'.repeat(66) + 'ab', body }); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().issue.body, body); }
  for (const extra of [{ title: '测'.repeat(67) }, { body: 'x'.repeat(32769) }]) { assert.equal((await f.preview({ ...await f.input(), ...extra })).statusCode, 413); assert.equal((await f.submit({ ...v, ...extra })).statusCode, 413); }
  assert.equal(f.writes().length, 3);
});

test('missing explicit content bad encoding controls answers extra metadata or confirmation reject before writes', async t => {
  const f = await fixture(t), v = await f.submission();
  for (const extra of [{ title: undefined }, { body: undefined }, { title: '' }, { title: '\nReport' }, { title: '\ud800' }, { body: '\0' }, { body: '\ud800' }, { body: '\u0085' }, { expectedRevision: 'BAD' }, { fileName: 1 }, { labels: [1] }, { assignees: ['owner'] }, { ref: 'main' }, { answers: {} }, { confirm: false }, { nonAtomic: 'true' }]) assert.equal((await f.submit({ ...v, ...extra })).statusCode, 400, JSON.stringify(extra));
  for (const extra of [{ confirm: true }, { nonAtomic: true }, { answers: {} }]) assert.equal((await f.preview({ ...await f.input(), ...extra })).statusCode, 400);
  assert.equal((await f.submit({ ...v, body: 'x'.repeat(140000) })).statusCode, 413); assert.equal(f.writes().length, 0);
});

test('only exact current Markdown filename is usable; empty catalog available, forms are not silently applied', async t => {
  const f = await fixture(t), v = await f.submission();
  for (const fileName of ['missing.md', '../bug.md', f.templates.rows[1].file_name]) assert.equal((await f.submit({ ...v, fileName })).statusCode, 404);
  f.templates.rows = []; const s = await f.catalog(); assert.deepEqual(s.templates, []); assert.match(s.revision, /^[a-f0-9]{64}$/); assert.equal((await f.preview({ title: 'Report', body: '', expectedRevision: s.revision, fileName: 'missing.md' })).statusCode, 404);
  assert.equal(f.writes().length, 0);
});

test('revision binds full raw catalog including hidden forms metadata and array order, but ignores map key order', async t => {
  for (const kind of ['content', 'title', 'assignees', 'hiddenForm', 'order', 'branch']) { const f = await fixture(t), v = await f.submission(); if (kind === 'content') f.templates.rows[0].content = 'PRIVATE-CHANGED'; if (kind === 'title') f.templates.rows[0].title = 'Changed'; if (kind === 'assignees') f.templates.rows[0].assignees = ['other']; if (kind === 'hiddenForm') f.templates.rows[1].body = [{ type: 'another-rule' }]; if (kind === 'order') f.templates.rows.reverse(); if (kind === 'branch') f.repo.default_branch = 'other'; const r = await f.submit(v); assert.equal(r.statusCode, 409, kind + r.body); assert.equal(f.writes().length, 0); assert.doesNotMatch(r.body, /PRIVATE/); }
  const f = await fixture(t), v = await f.submission(); f.templates.rows = f.templates.rows.map(row => Object.fromEntries(Object.entries(row).reverse())) as any; assert.equal((await f.submit(v)).statusCode, 201);
});

test('catalog native malformed shapes UTF8 statuses and limits fail without private or truncated results', async t => {
  for (const kind of ['null', 'duplicate', '51', 'content', 'unknown', 'empty', 'utf8', '404', '403', '429', '500']) { const f = await fixture(t); if (kind === 'null') f.templates.rows = null as any; if (kind === 'duplicate') f.templates.rows.push(markdown()); if (kind === '51') f.templates.rows = Array.from({ length: 51 }, (_, n) => ({ ...markdown(), file_name: n + '.md' })); if (kind === 'content') f.templates.rows[0].content = 'x'.repeat(32769); if (kind === 'unknown') f.templates.rows[0].file_name = 'bad.txt'; if (kind === 'empty' || kind === 'utf8' || /^\d/.test(kind) && kind !== '51') f.templates.hook = p => p.endsWith('/issue_templates') ? new Response(kind === 'empty' ? null : kind === 'utf8' ? new Uint8Array([255]) : null, { status: /^\d/.test(kind) ? Number(kind) : 200 }) : undefined; const r = await f.send('GET', route); assert.equal(r.statusCode, kind === 'null' ? 200 : kind === '51' || kind === 'content' ? 413 : kind === 'unknown' ? 422 : ['403', '404'].includes(kind) ? 404 : kind === '429' ? 503 : 502, kind + r.body); if (kind === 'null') assert.deepEqual(r.json().templates, []); else assert.doesNotMatch(r.body, /PRIVATE/); }
});

test('archive permits catalog preview but not submit; unavailable read/unit unknown archive or transfer denies', async t => {
  const f = await fixture(t); f.repo.archived = true; const v = await f.input(); assert.equal((await f.preview(v)).statusCode, 200); assert.equal((await f.submit({ ...v, confirm: true, nonAtomic: true })).statusCode, 409);
  for (const kind of ['revoked', 'unit', 'unknown', 'archive', 'owner']) { const g = await fixture(t), v = await g.submission(); if (kind === 'revoked') g.state.denied = true; if (kind === 'unit') g.repo.has_issues = false; if (kind === 'unknown') delete g.repo.has_issues; if (kind === 'archive') delete g.repo.archived; if (kind === 'owner') g.repo.owner.id = 99; assert.equal((await g.submit(v)).statusCode, kind === 'revoked' ? 404 : kind === 'unit' ? 422 : kind === 'owner' ? 409 : 502); assert.equal(g.writes().length, 0); }
  assert.equal(f.writes().length, 0);
});

test('pre-dispatch complete observations detect template or actor changes without any creation', async t => {
  for (const kind of ['template', 'actor', 'logout']) { const f = await fixture(t), v = await f.submission(); let n = 0; f.templates.hook = async p => { if (p.endsWith('/issue_templates') && ++n === 3) { if (kind === 'template') f.templates.rows[0].content = 'PRIVATE-CHANGED'; if (kind === 'actor') f.state.actor = 3; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } }; const r = await f.submit(v); assert.equal(r.statusCode, kind === 'template' ? 409 : 401); assert.equal(f.writes().length, 0); assert.doesNotMatch(r.body, /PRIVATE/); }
});

test('after dispatch any non201 malformed response or transport error is dedicated uncertain503 and never retries or deletes', async t => {
  for (const kind of ['200', '204', '403', '404', '409', '422', '429', '500', 'network', 'json', 'utf8']) { const f = await fixture(t), v = await f.submission(); f.templates.hook = p => { if (!p.endsWith('/issues')) return; if (kind === 'network') throw Error('PRIVATE'); return new Response(kind === 'json' ? '{bad' : kind === 'utf8' ? new Uint8Array([255]) : null, { status: /^\d/.test(kind) ? Number(kind) : 201 }); }; const r = await f.submit(v); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(r.json().error.code, 'ISSUE_MARKDOWN_SUBMIT_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /PRIVATE/); }
});

test('wrong native or readback identity content ordinary state metadata or second readback never becomes success', async t => {
  for (const kind of ['id', 'number', 'repo', 'owner', 'creator', 'pull', 'closed', 'body', 'title', 'labels', 'assignees', 'assignee', 'milestone', 'ref', 'locked', 'assets', 'projects', 'second']) { const f = await fixture(t), v = await f.submission(); f.templates.after = () => { const r = f.templates.created[0]; if (kind === 'id') r.id = 0; if (kind === 'number') r.number = 0; if (kind === 'repo') r.repository.id = 99; if (kind === 'owner') r.repository.owner = 'other'; if (kind === 'creator') r.user.login = 'other'; if (kind === 'pull') r.pull_request = {}; if (kind === 'closed') r.state = 'closed'; if (kind === 'body') r.body = 'PRIVATE'; if (kind === 'title') r.title = 'PRIVATE'; if (kind === 'labels') r.labels = [1]; if (kind === 'assignees') r.assignees = [{}]; if (kind === 'assignee') r.assignee = {}; if (kind === 'milestone') r.milestone = {}; if (kind === 'ref') r.ref = 'main'; if (kind === 'locked') r.is_locked = true; if (kind === 'assets') r.assets = [{}]; if (kind === 'projects') r.projects = [{}]; }; let n = 0; if (kind === 'second') f.templates.hook = p => { if (p.endsWith('/issues/30') && ++n === 2) f.templates.created[0].body = 'PRIVATE'; }; const r = await f.submit(v); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /PRIVATE/); }
});

test('realistic successful prefix with final template/archive/unit/revocation/branch/actor/logout change remains applied and uncertain', async t => {
  for (const kind of ['template', 'archive', 'unit', 'revoked', 'branch', 'actor', 'logout']) { const f = await fixture(t), v = await f.submission(); let n = 0; f.templates.hook = async p => { if (p.endsWith('/issue_templates') && ++n === 6) { if (kind === 'template') f.templates.rows[0].content = 'PRIVATE-LATE'; if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_issues = false; if (kind === 'revoked') f.state.denied = true; if (kind === 'branch') f.repo.default_branch = 'other'; if (kind === 'actor') f.state.actor = 3; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } }; const r = await f.submit(v); assert.equal(r.statusCode, 503, kind + r.body); assert.equal(f.templates.created.length, 1); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /PRIVATE/); }
});

test('same explicitly repeated submission creates twice; revision is not a one-use idempotency token', async t => {
  const f = await fixture(t), v = await f.submission(), a = await f.submit(v), b = await f.submit(v); assert.equal(a.statusCode, 201, a.body); assert.equal(b.statusCode, 201, b.body); assert.notEqual(a.json().issue.id, b.json().issue.id); assert.equal(f.writes().length, 2);
});

test('exact actor token supported grant and ID-only audit are bound, audit failure stays uncertain without retry', async t => {
  const mod = await import('./markdown-issue-apply');
  for (const kind of ['tokenBefore', 'grantBefore', 'tokenAfter', 'grantAfter', 'audit', 'success']) { const f = await fixture(t), i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, f.fetcher), events: any[] = [], c = await MetadataContext.open(adapter, 10, async id => ({ identity: i, repo: await adapter.repo(i, id) }), (...e: any[]) => { events.push(e); if (kind === 'audit') throw Error('PRIVATE'); }, false);
    const s = await mod.markdownIssueTemplates(c), v = { fileName: f.templates.rows[0].file_name, expectedRevision: s.revision, title: 'Explicit', body: '', confirm: true, nonAtomic: true }; let n = 0;
    f.templates.hook = p => { if (p.endsWith('/issue_templates') && ++n === (kind.endsWith('Before') ? 4 : 6)) { if (kind.startsWith('token')) i.accessToken = 'replacement'; if (kind.startsWith('grant')) i.oauthScopes = ['write:user', 'write:repository', 'write:issue', 'write:organization']; } };
    if (kind === 'success') { await mod.submitMarkdownIssueTemplate(c, v); assert.deepEqual(events, [['issue_markdown.submitted', 10, 2, '50:30:non-atomic']]); } else { await assert.rejects(mod.submitMarkdownIssueTemplate(c, v), (e: any) => e.status === (kind.endsWith('Before') ? 401 : 503)); assert.equal(f.writes().length, kind.endsWith('Before') ? 0 : 1); }
  }
});

test('strict query GET/HEAD body CSRF and maintenance preserve no-store catalog and block writes', async t => {
  const f = await fixture(t), v = await f.submission();
  for (const suffix of [route, route + '/preview', route + '/submit']) { const m = suffix === route ? 'GET' : 'POST'; assert.equal((await f.send(m, suffix + '?ref=main', m === 'POST' ? v : undefined)).statusCode, 400); }
  for (const m of ['GET', 'HEAD'] as const) assert.equal((await f.send(m, route, {})).statusCode, 400);
  const h = await f.send('HEAD', route); assert.equal(h.statusCode, 200); assert.equal(h.body, ''); assert.equal(h.headers['cache-control'], 'no-store, private');
  assert.equal((await f.app.inject('/api/portal/v1/repos/10' + route)).statusCode, 401); assert.equal((await f.send('POST', route + '/submit', v, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.send('GET', route + '/submit')).statusCode, 404);
  const m = await fixture(t, { ...enabled, MAINTENANCE_MODE: 'true' }); const mv = await m.input(); assert.equal((await m.preview(mv)).statusCode, 503); assert.equal((await m.submit({ ...mv, confirm: true, nonAtomic: true })).statusCode, 503); assert.equal(f.writes().length + m.writes().length, 0);
});

test('new revision envelope is included in the 256KiB catalog budget, not just the legacy projection', async t => {
  const f = await fixture(t); f.templates.rows = Array.from({ length: 9 }, (_, n) => ({ ...markdown(), file_name: n + '.md', content: 'x'.repeat(29000) }));
  const projection = () => ({ templates: f.templates.rows.map(r => ({ fileName: r.file_name, name: r.name, about: r.about, title: r.title, labels: r.labels, ref: r.ref, format: 'markdown', content: r.content })), complete: true, nonAtomic: true });
  const excess = Buffer.byteLength(JSON.stringify(projection())) - 262100; assert.ok(excess > 0); f.templates.rows[8].content = f.templates.rows[8].content.slice(0, -excess);
  assert.equal((await f.send('GET', '/issue-templates')).statusCode, 200); const r = await f.send('GET', route); assert.equal(r.statusCode, 413, r.body.slice(0, 100)); assert.doesNotMatch(r.body, /PRIVATE/);
});


test('CRLF frontmatter is projected but explicit title-body-only creation never implicitly applies its hints', async t => {
  const f = await fixture(t), row = f.templates.rows[0], source = '---\r\nname: Bug\r\nabout: Plain description\r\nlabels: private-label\r\nassignees: hidden\r\n---\r\nPlain body\r\n';
  row.name = 'bug'; row.about = source; row.content = source; row.labels = null as any; row.assignees = null as any; row.title = ''; row.ref = 'refs/heads/';
  const s = await f.catalog(); assert.equal(s.templates[0].content, 'Plain body\r\n'); assert.equal(s.templates[0].about, 'Plain description'); assert.deepEqual(s.templates[0].labels, ['private-label']);
  const v = { fileName: row.file_name, expectedRevision: s.revision, title: 'Explicit report', body: source };
  const p = await f.preview(v); assert.equal(p.statusCode, 200, p.body); assert.equal(p.json().body, source);
  const r = await f.submit({ ...v, confirm: true, nonAtomic: true }); assert.equal(r.statusCode, 201, r.body); assert.equal(r.json().issue.body, source);
  assert.deepEqual(f.writes().map(c => c.body), [{ title: 'Explicit report', body: source }]);
});
test('multiline description participates in existing Markdown preview and submission revisions', async t => {
  const f = await fixture(t); f.templates.rows[0].about = 'First\nSecond'; const v = await f.submission();
  f.templates.rows[0].about = 'First\r\nSecond'; assert.equal((await f.preview({ fileName: v.fileName, expectedRevision: v.expectedRevision, title: v.title, body: v.body })).statusCode, 409);
  assert.equal((await f.submit(v)).statusCode, 409); assert.equal(f.writes().length, 0);
});
