import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import { issueTemplateSources } from './issue-template-sources';
import type { Identity } from './domain';

const flag = 'WEB_ISSUE_TEMPLATE_SOURCES_ENABLED', flags = { WEB_ISSUE_TEMPLATES_ENABLED: 'true', [flag]: 'true' }, route = '/issue-template-sources';
const objectSha = (kind: string, bytes: Buffer) => createHash('sha1').update(`${kind} ${bytes.length}\0`).update(bytes).digest('hex');
const sha = 'a'.repeat(40);
function snapshot(files: Record<string, string | Buffer>, modes: Record<string, string> = {}) {
  const entries: any[] = [], blobs = new Map<string, any>(), dirs = new Set(['']);
  for (const [path, source] of Object.entries(files)) {
    const bytes = Buffer.from(source), hash = objectSha('blob', bytes);
    entries.push({ path, type: modes[path] === '160000' ? 'commit' : 'blob', mode: modes[path] || '100644', sha: hash, size: bytes.length });
    blobs.set(hash, { sha: hash, encoding: 'base64', content: bytes.toString('base64'), size: bytes.length });
    const parts = path.split('/'); for (let n = 1; n < parts.length; n++) dirs.add(parts.slice(0, n).join('/'));
  }
  let root = '';
  for (const dir of [...dirs].sort((a, b) => b.split('/').length - a.split('/').length || b.length - a.length)) {
    const children = entries.filter(e => e.path.slice(0, e.path.lastIndexOf('/') + 1) === (dir ? dir + '/' : ''));
    children.sort((a, b) => Buffer.compare(Buffer.from(a.path.split('/').pop() + (a.type === 'tree' ? '/' : '')), Buffer.from(b.path.split('/').pop() + (b.type === 'tree' ? '/' : ''))));
    const hash = objectSha('tree', Buffer.concat(children.map(e => Buffer.concat([Buffer.from(e.mode.replace(/^0/, '') + ' ' + e.path.split('/').pop() + '\0'), Buffer.from(e.sha, 'hex')]))));
    if (dir) entries.push({ path: dir, type: 'tree', mode: '040000', sha: hash, size: 0 }); else root = hash;
  }
  return { entries, blobs, root };
}
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env); f.repo.default_branch = 'main'; f.repo.permissions.push = false;
  const files: Record<string, string | Buffer> = { '.gitea/ISSUE_TEMPLATE/bug.md': '---\r\nname: Bug\r\nabout: Synthetic\r\n---\r\nPRIVATE-SOURCE\r\n', '.gitea/ISSUE_TEMPLATE/broken.yaml': 'name: [\n', '.gitea/ISSUE_TEMPLATE/config.yml': 'blank_issues_enabled: false\n', '.gitea/ISSUE_TEMPLATE/nested/notes.txt': 'Nested\n', 'README.md': 'NOT-A-TEMPLATE' };
  const state = { snapshot: snapshot(files), head: sha, catalog: [{ file_name: '.gitea/ISSUE_TEMPLATE/bug.md' }] as any, reads: 0, hook: undefined as undefined | ((p: string, n: number) => Response | void) };
  f.state.hook = (p, method, search) => {
    if (!/\/(?:branches|git|issue_templates)(?:\/|$)/.test(p)) return;
    assert.equal(method, 'GET'); const override = state.hook?.(p, ++state.reads); if (override) return override;
    if (p.endsWith('/branches/main')) return Response.json({ name: 'main', commit: { id: state.head } });
    if (p.endsWith('/git/commits/' + sha)) { assert.equal(search, '?stat=false&verification=false&files=false'); return Response.json({ sha, commit: { tree: { sha: state.snapshot.root } } }); }
    if (p.endsWith('/git/trees/' + state.snapshot.root)) { assert.equal(search, '?recursive=true&per_page=1000&page=1'); return Response.json({ sha: state.snapshot.root, tree: state.snapshot.entries, truncated: false, total_count: state.snapshot.entries.length }); }
    const blob = state.snapshot.blobs.get(p.split('/git/blobs/')[1]); if (blob) return Response.json(blob);
    if (p.endsWith('/issue_templates')) return Response.json(state.catalog);
  };
  return { ...f, source: state, files, read: () => f.send('GET', route) };
}

test('source proof is independently default off and strict with templates dependency', async t => {
  for (const env of [{}, { ...flags, [flag]: 'false' }]) { const f = await fixture(t, env); assert.equal((await f.read()).statusCode, 503); assert.equal(f.source.reads, 0); }
  for (const env of [{ [flag]: 'true' }, { ...flags, [flag]: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_ISSUE_TEMPLATE_SOURCES_ENABLED/);
});
test('complete fixed source proof preserves malformed ignored nested and CRLF bytes without fetching unrelated blobs', async t => {
  const f = await fixture(t), r = await f.read(); assert.equal(r.statusCode, 200, r.body); const v = r.json();
  assert.equal(v.commitSha, sha); assert.equal(v.treeSha, f.source.snapshot.root); assert.equal(v.defaultBranch, 'main'); assert.equal(v.files.length, 4); assert.equal(v.complete, true); assert.equal(v.nonAtomic, true); assert.equal(v.scope, 'candidate-directories-and-legacy');
  for (const file of v.files) { assert.equal(file.source, f.files[file.path]); assert.equal(file.nativeListed, file.path.endsWith('/bug.md')); }
  assert.deepEqual(v.configCandidates, ['.gitea/ISSUE_TEMPLATE/config.yml']); assert.equal((await f.read()).json().revision, v.revision); assert.match(v.revision, /^[a-f0-9]{64}$/);
  const unrelated = objectSha('blob', Buffer.from('NOT-A-TEMPLATE')); assert.ok(!f.calls.some(c => c.path.includes(unrelated))); assert.equal(f.writes().length, 0); assert.equal(r.headers['cache-control'], 'no-store, private');
});
test('empty proven tree and native null mean empty candidates, not private404 fallback', async t => {
  const f = await fixture(t); f.source.snapshot = snapshot({}); f.source.catalog = null; const r = await f.read(); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json().files, []); assert.deepEqual(r.json().configCandidates, []);
});
test('candidate paths are exact and all case-sensitive native directories are retained', async t => {
  const f = await fixture(t), files: Record<string, string> = {};
  for (const dir of ['ISSUE_TEMPLATE', 'issue_template', '.gitea/ISSUE_TEMPLATE', '.gitea/issue_template', '.github/ISSUE_TEMPLATE', '.github/issue_template', '.gitlab/ISSUE_TEMPLATE', '.gitlab/issue_template']) files[dir + '/x.md'] = 'source ' + dir;
  files['.gitea/ISSUE_TEMPLATE-not/copy.md'] = 'Excluded'; files['ISSUE_TEMPLATE.md'] = 'Included legacy single file';
  f.source.snapshot = snapshot(files); f.source.catalog = Object.keys(files).slice(0, 8).map(file_name => ({ file_name })); const r = await f.read(); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().files.length, 9); assert.deepEqual(r.json().legacyCandidates, ['ISSUE_TEMPLATE.md']); assert.doesNotMatch(r.body, /Excluded/);
});
test('unproven duplicate nested or foreign native catalog file names reject whole proof', async t => {
  for (const catalog of [{}, [{ file_name: 'README.md' }], [{ file_name: '.gitea/ISSUE_TEMPLATE/nested/notes.txt' }], [{ file_name: '../private' }], [{ file_name: '.gitea/ISSUE_TEMPLATE/missing.md' }], [{ file_name: '.gitea/ISSUE_TEMPLATE/bug.md' }, { file_name: '.gitea/ISSUE_TEMPLATE/bug.md' }]]) {
    const f = await fixture(t); f.source.catalog = catalog; const r = await f.read(); assert.equal(r.statusCode, 502, r.body); assert.doesNotMatch(r.body, /PRIVATE-SOURCE/);
  }
});
test('tree must be complete structurally valid and exactly rehash to every directory including root', async t => {
  for (const kind of ['truncated', 'count', 'sha', 'entry-sha', 'duplicate', 'missing-directory', 'missing-file', 'bad-mode', 'bad-path', 'prototype-type', 'unknown-type', 'bad-size']) {
    const f = await fixture(t); f.source.hook = p => {
      if (!p.includes('/git/trees/')) return;
      const tree: any = { sha: f.source.snapshot.root, tree: structuredClone(f.source.snapshot.entries), truncated: false, total_count: f.source.snapshot.entries.length };
      if (kind === 'truncated') tree.truncated = true; if (kind === 'count') tree.total_count++;
      if (kind === 'sha') tree.sha = 'b'.repeat(40); if (kind === 'entry-sha') tree.tree[0].sha = 'c'.repeat(40);
      if (kind === 'duplicate') tree.tree.push(tree.tree[0]); if (kind === 'missing-directory') tree.tree = tree.tree.filter((e: any) => e.path !== '.gitea');
      if (kind === 'missing-file') tree.tree.shift(); if (kind === 'bad-mode') tree.tree[0].mode = '777'; if (kind === 'bad-path') tree.tree[0].path = '../other';
      if (kind === 'prototype-type') tree.tree[0].type = 'constructor'; if (kind === 'unknown-type') tree.tree[0].type = null; if (kind === 'bad-size') tree.tree[0].size = '1';
      if (!['count', 'duplicate'].includes(kind)) tree.total_count = tree.tree.length;
      return Response.json(tree);
    }; const r = await f.read(); assert.ok([413, 502].includes(r.statusCode), kind + r.body); assert.doesNotMatch(r.body, /PRIVATE-SOURCE/);
  }
});
test('candidate symlink or submodule and symlink ancestors are not followed', async t => {
  for (const file of ['.gitea/ISSUE_TEMPLATE/x.md', '.gitea', 'ISSUE_TEMPLATE']) {
    const f = await fixture(t); f.source.snapshot = snapshot({ [file]: 'target' }, { [file]: '120000' }); f.source.catalog = null; const r = await f.read(); assert.equal(r.statusCode, 422, r.body); assert.ok(!f.calls.some(c => c.path.includes('/git/blobs/')));
  }
  const f = await fixture(t); f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE/module': 'synthetic gitlink' }, { 'ISSUE_TEMPLATE/module': '160000' }); f.source.catalog = null; assert.equal((await f.read()).statusCode, 422); assert.ok(!f.calls.some(c => c.path.includes('/git/blobs/')));
});
test('source bytes sha base64 size UTF8 controls and upstream status are fail closed', async t => {
  for (const kind of ['hash', 'size', 'encoding', 'base64', 'blob-sha', 'status', 'json', 'utf8-json', 'utf8-source', 'nul']) {
    const f = await fixture(t);
    if (kind === 'utf8-source' || kind === 'nul') { f.source.snapshot = snapshot({ '.gitea/ISSUE_TEMPLATE/bug.md': Buffer.from(kind === 'nul' ? [0] : [255]) }); }
    f.source.hook = p => {
      if (!p.includes('/git/blobs/')) return;
      const blob = structuredClone(f.source.snapshot.blobs.get(p.split('/').pop()!)!);
      if (kind === 'hash') blob.content = Buffer.from('altered').toString('base64'); if (kind === 'size') blob.size++; if (kind === 'encoding') blob.encoding = 'utf8';
      if (kind === 'base64') blob.content += '\n'; if (kind === 'blob-sha') blob.sha = 'b'.repeat(40);
      if (kind === 'status') return Response.json(blob, { status: 201 }); if (kind === 'json') return new Response('{'); if (kind === 'utf8-json') return new Response(Buffer.from([255])); return Response.json(blob);
    }; const r = await f.read(); assert.ok([422, 502].includes(r.statusCode), kind + r.body); assert.doesNotMatch(r.body, /PRIVATE-SOURCE/);
  }
});
test('file count individual and total source budgets reject without partial output', async t => {
  for (const files of [Object.fromEntries(Array.from({ length: 51 }, (_, n) => ['ISSUE_TEMPLATE/' + n + '.md', 'x'])), { 'ISSUE_TEMPLATE/huge.md': 'x'.repeat(32769) }, Object.fromEntries(Array.from({ length: 9 }, (_, n) => ['ISSUE_TEMPLATE/' + n + '.md', 'x'.repeat(32768)]))]) {
    const f = await fixture(t); f.source.snapshot = snapshot(files); f.source.catalog = null; const r = await f.read(); assert.equal(r.statusCode, 413, r.body); assert.ok(!f.calls.some(c => c.path.includes('/git/blobs/')));
  }
});
test('actual head changes or stable head with native listing change between rounds discard source', async t => {
  for (const kind of ['head', 'catalog']) { const f = await fixture(t); let catalogs = 0; f.source.hook = p => { if (p.endsWith('/issue_templates') && ++catalogs === 2) { if (kind === 'head') f.source.head = 'b'.repeat(40); else f.source.catalog = null; } }; const r = await f.read(); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /PRIVATE-SOURCE/); }
});
test('late authority changes discard private bytes, archived read is allowed and Issue disabled is denied', async t => {
  for (const [change, status] of [[(f: any) => { f.state.denied = true; }, 404], [(f: any) => { f.state.actor = 3; }, 401], [(f: any) => { f.repo.has_issues = false; }, 422], [(f: any) => { f.repo.default_branch = 'other'; }, 409], [(f: any) => { f.repo.private = false; }, 409]] as const) {
    const f = await fixture(t); let catalogs = 0; f.source.hook = p => { if (p.endsWith('/issue_templates') && ++catalogs === 2) change(f); }; const r = await f.read(); assert.equal(r.statusCode, status, r.body); assert.doesNotMatch(r.body, /PRIVATE-SOURCE/);
  }
  const f = await fixture(t); f.repo.archived = true; assert.equal((await f.read()).statusCode, 200); f.repo.has_issues = false; assert.equal((await f.read()).statusCode, 422);
});
test('HEAD strict HTTP unknown query body and logout do not add write routes', async t => {
  const f = await fixture(t); const h = await f.send('HEAD', route); assert.equal(h.statusCode, 200, h.body); assert.equal(h.body, ''); assert.equal(h.headers['cache-control'], 'no-store, private');
  assert.equal((await f.send('GET', route + '?ref=main')).statusCode, 400); assert.equal((await f.send('GET', route, '{}', { ...f.headers, 'content-type': 'application/json' } as any)).statusCode, 400); assert.equal((await f.send('POST', route, {})).statusCode, 404);
  await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.read()).statusCode, 401); assert.equal(f.writes().length, 0);
});
test('strict HEAD body identifiers and Demo environment never simulate native source proof', async t => {
  const f = await fixture(t); assert.equal((await f.send('HEAD', route, '{}', { ...f.headers, 'content-type': 'application/json' } as any)).statusCode, 400);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repos/010' + route, headers: f.headers })).statusCode, 400);
  const app = await createApp({ env: { MODE: 'demo', ...flags }, staticRoot: false }); t.after(() => app.close());
  const anon = await app.inject('/api/portal/v1/me'); const login = await app.inject({ method: 'POST', url: '/auth/demo', payload: { login: 'lin' }, headers: { origin: 'http://127.0.0.1:4180', cookie: String(anon.headers['set-cookie']).split(';')[0], 'x-csrf-token': anon.json().csrfToken } }); assert.equal(login.statusCode, 200);
  assert.equal((await app.inject({ url: '/api/portal/v1/repos/1' + route, headers: { cookie: String(login.headers['set-cookie']).split(';')[0] } })).statusCode, 422);
});

async function identityFixture(t: { after(fn: () => Promise<void>): void }) {
  const f = await fixture(t), fixed: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, refreshed = structuredClone(fixed), tokens: string[] = [];
  const adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url, init) => { if (!new URL(String(url)).pathname.includes('/repositories/')) tokens.push(new Headers(init?.headers).get('authorization')!); return f.fetcher(url, init); });
  let opening = true;
  const c = await MetadataContext.open(adapter, 10, async id => { const identity = opening ? fixed : structuredClone(refreshed); opening = false; return { identity, repo: await adapter.repo(identity, id) }; }, () => { throw Error('No write expected'); }, false);
  return { ...f, fixed, refreshed, c, tokens, direct: () => issueTemplateSources(c) };
}
for (const kind of ['token', 'grant', 'actor', 'unsupported']) test('source initial fixed/refreshed ' + kind + ' mismatch denies before native source reads', async t => {
  const f = await identityFixture(t);
  if (kind === 'token') f.refreshed.accessToken = 'replacement'; if (kind === 'grant') f.fixed.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; if (kind === 'actor') f.fixed.user.id = 9; if (kind === 'unsupported') f.fixed.oauthScopes = ['read:user'];
  await assert.rejects(f.direct(), (e: any) => e.status === (kind === 'unsupported' ? 403 : 401)); assert.equal(f.source.reads, 0);
});
for (const kind of ['fixed-token', 'fresh-token', 'fixed-grant', 'fresh-grant', 'actor', 'unsupported']) test('final source observation discards bytes after ' + kind + ' mutation', async t => {
  const f = await identityFixture(t); let catalogs = 0;
  f.source.hook = p => { if (!p.endsWith('/issue_templates') || ++catalogs !== 2) return;
    if (kind === 'fixed-token') f.fixed.accessToken = 'replacement'; if (kind === 'fresh-token') f.refreshed.accessToken = 'replacement';
    if (kind === 'fixed-grant') f.fixed.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; if (kind === 'fresh-grant') f.refreshed.oauthScopes = [...OAUTH_SCOPES, 'read:notification'];
    if (kind === 'actor') f.fixed.user.login = 'other'; if (kind === 'unsupported') f.fixed.oauthScopes = ['read:user'];
  };
  await assert.rejects(f.direct(), (e: any) => e.status === (kind === 'unsupported' ? 403 : 401) && !/PRIVATE-SOURCE/.test(e.message)); assert.ok(f.tokens.every(token => token === 'Bearer original')); assert.equal(f.writes().length, 0);
});
test('scope reordering is equivalent; actor token exact grant and source metadata bind revision', async t => {
  const f = await identityFixture(t), a = await f.direct(); f.fixed.oauthScopes = [...OAUTH_SCOPES].reverse(); f.refreshed.oauthScopes = [...OAUTH_SCOPES].reverse(); assert.equal((await f.direct()).revision, a.revision);
  for (const change of [() => { f.fixed.accessToken = f.refreshed.accessToken = 'replacement'; }, () => { f.fixed.oauthScopes = f.refreshed.oauthScopes = [...OAUTH_SCOPES, 'read:notification']; }]) {
    change(); assert.notEqual((await f.direct()).revision, a.revision);
  }
});
test('capacity boundary accepts full 32KiB source but rejects complete repository at1000 entries', async t => {
  const f = await fixture(t); f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE/boundary.txt': 'x'.repeat(32768) }); f.source.catalog = null; assert.equal((await f.read()).statusCode, 200);
  f.source.snapshot = snapshot(Object.fromEntries(Array.from({ length: 1000 }, (_, n) => ['unrelated' + n, 'not fetched']))); assert.equal((await f.read()).statusCode, 413);
});

const legacyPaths = ['', '.gitea/', '.github/'].flatMap(prefix => ['ISSUE_TEMPLATE', 'issue_template'].flatMap(name => ['md', 'yaml', 'yml'].map(ext => prefix + name + '.' + ext)));
test('legacy full source: all eighteen exact paths join directory proof with native fallback order and no unrelated blob reads', async t => {
  const f = await fixture(t), files: Record<string, string | Buffer> = { ...f.files };
  for (const path of legacyPaths) files[path] = 'Legacy raw ' + path;
  files['.gitlab/ISSUE_TEMPLATE.md'] = 'NOT A LEGACY CANDIDATE'; files['Issue_Template.md'] = 'NOT A LEGACY CANDIDATE';
  f.source.snapshot = snapshot(files); const r = await f.read(); assert.equal(r.statusCode, 200, r.body); const v = r.json();
  assert.equal(v.scope, 'candidate-directories-and-legacy'); assert.equal(v.files.length, 22); assert.deepEqual(v.legacyCandidates, legacyPaths);
  for (const path of legacyPaths) { const file = v.files.find((x: any) => x.path === path); assert.equal(file?.source, files[path]); assert.equal(file.nativeListed, false); }
  assert.doesNotMatch(r.body, /NOT A LEGACY CANDIDATE/); assert.equal(f.writes().length, 0);
});
test('legacy full source: symlink gitlink and directory at exact legacy path refuse rather than disappear from proof', async t => {
  for (const mode of ['120000', '160000']) { const f = await fixture(t); f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE.md': 'target' }, { 'ISSUE_TEMPLATE.md': mode }); f.source.catalog = null; const r = await f.read(); assert.equal(r.statusCode, 422, mode + r.body); assert.ok(!f.calls.some(c => c.path.includes('/git/blobs/'))); }
  const f = await fixture(t); f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE.md/not-a-file': 'nested' }); f.source.catalog = null; assert.equal((await f.read()).statusCode, 422);
});
test('legacy full source: malformed source is preserved but nonUTF8 controls and joint file budgets refuse', async t => {
  const f = await fixture(t); f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE.yml': 'body: [\n' }); f.source.catalog = null; const r = await f.read(); assert.equal(r.statusCode, 200); assert.equal(r.json().files[0]?.source, 'body: [\n');
  for (const source of [Buffer.from([255]), Buffer.from([0]), Buffer.from('x'.repeat(32769))]) { f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE.yml': source }); assert.ok([413, 422].includes((await f.read()).statusCode)); }
  f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE.md': 'legacy', ...Object.fromEntries(Array.from({ length: 50 }, (_, n) => ['ISSUE_TEMPLATE/' + n + '.txt', 'x'])) }); assert.equal((await f.read()).statusCode, 413);
});
test('legacy full source: changes to legacy bytes invalidate revision and unstable second observation discards all private sources', async t => {
  const f = await fixture(t); f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE.md': 'Legacy private A' }); f.source.catalog = null; const a = await f.read(); assert.equal(a.statusCode, 200);
  f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE.md': 'Legacy private B' }); const b = await f.read(); assert.notEqual(a.json().revision, b.json().revision);
  let n = 0; f.source.hook = p => { if (p.endsWith('/issue_templates') && ++n === 1) f.source.snapshot = snapshot({ 'ISSUE_TEMPLATE.md': 'Legacy private C' }); };
  const r = await f.read(); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /Legacy private/);
});
